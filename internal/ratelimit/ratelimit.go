// Package ratelimit 是 web/rate-limit.ts 的对应实现：登录失败限流。
//
// 两条彼此独立的闸门：
//   - 「IP + 用户名」：挡针对单个账号的密码爆破。连续失败 userLimit 次后锁 userWindowMs。
//   - 「IP」全局兜底：拿一大堆账号名、每个只试几次的撞库/凭证喷洒，per-user 桶永远到不了阈值，
//     但同一 IP 的失败总数会累加。ipLimit 明显高于 userLimit，正常用户才会碰到。
//
// 刻意不引入定时器：靠请求驱动的 pruneWindow 收敛内存，多一个后台 goroutine 就多一处生命周期要管。
package ratelimit

import (
	"math"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/HHSTU-IST/tutti/internal/envflag"
	"github.com/HHSTU-IST/tutti/internal/jsjson"
	"github.com/HHSTU-IST/tutti/internal/jsstr"
)

// Limits 是两条闸门的阈值与窗口，单位毫秒与次数都按 JS 的 Number 取值。
type Limits struct {
	UserLimit    float64
	UserWindowMs float64
	IPLimit      float64
	IPWindowMs   float64
}

// Defaults 对应模块级 DEFAULTS：进程启动时读一次环境变量，与 Node 的模块加载时机同构。
var Defaults = readDefaults()

func readDefaults() Limits {
	return Limits{
		UserLimit:    readNumberEnv("TUTTI_LOGIN_FAIL_LIMIT", 5),
		UserWindowMs: readNumberEnv("TUTTI_LOGIN_LOCK_MS", 60*1000),
		IPLimit:      readNumberEnv("TUTTI_LOGIN_IP_FAIL_LIMIT", 30),
		IPWindowMs:   readNumberEnv("TUTTI_LOGIN_IP_LOCK_MS", 60*1000),
	}
}

// readNumberEnv 只在「有限正数」时采信环境变量，其余一律退回默认：
// 把 TUTTI_LOGIN_FAIL_LIMIT=0 当成「不限流」是危险的误读，Node 也是这么办的。
func readNumberEnv(name string, fallback float64) float64 {
	raw := jsstr.Trim(os.Getenv(name))
	if raw == "" {
		return fallback
	}
	value := jsjson.Number(raw)
	if !isFinite(value) || value <= 0 {
		return fallback
	}
	return value
}

// isFinite 对应 JS 的 Number.isFinite：NaN 与 ±Infinity 都不算数。
func isFinite(value float64) bool {
	return !math.IsNaN(value) && !math.IsInf(value, 0)
}

// TrustProxyEnabled 只有确信自己站在可信反向代理后面时才为真。默认关：
// 直连时任何人都能伪造 x-forwarded-for，一旦采信就等于把限流按在攻击者自选的 key 上——形同虚设。
func TrustProxyEnabled() bool {
	value, _ := envflag.Parse(os.Getenv("TUTTI_TRUST_PROXY"))
	return value
}

// FirstForwardedIp 取 x-forwarded-for 最左的源头 IP，形如 "client, proxy1, proxy2"。
func FirstForwardedIp(header string) string {
	return jsstr.Trim(strings.SplitN(header, ",", 2)[0])
}

// ClientIP 解析限流用的 key：只有可信代理才读 x-forwarded-for，否则一律用连接对端地址。
// socketIP 传空串时按 Node 的 "unknown" 兜底。
func ClientIP(forwardedHeader string, socketIP string, trustProxy bool) string {
	if trustProxy {
		if forwarded := FirstForwardedIp(forwardedHeader); forwarded != "" {
			return forwarded
		}
	}
	if socketIP == "" {
		return "unknown"
	}
	return socketIP
}

type record struct {
	count       float64
	lastAttempt float64
}

// Throttle 是一份登录尝试计数表。now 注入是为让单测能推进时间窗，不靠 sleep。
type Throttle struct {
	limits Limits
	now    func() float64

	mu         sync.Mutex
	userBucket map[string]record
	ipBucket   map[string]record
}

// NewThrottle 建一份限流表；limits 里为 0 的字段取默认值（对应 JS 的 `options.x || DEFAULTS.x`）。
func NewThrottle(limits Limits, now func() float64) *Throttle {
	if limits.UserLimit == 0 {
		limits.UserLimit = Defaults.UserLimit
	}
	if limits.UserWindowMs == 0 {
		limits.UserWindowMs = Defaults.UserWindowMs
	}
	if limits.IPLimit == 0 {
		limits.IPLimit = Defaults.IPLimit
	}
	if limits.IPWindowMs == 0 {
		limits.IPWindowMs = Defaults.IPWindowMs
	}
	if now == nil {
		now = func() float64 { return float64(time.Now().UnixMilli()) }
	}

	return &Throttle{
		limits:     limits,
		now:        now,
		userBucket: map[string]record{},
		ipBucket:   map[string]record{},
	}
}

func userKey(ip, username string) string { return ip + ":" + username }

// Check 先判是否已被锁，返回命中的闸门（"user" / "ip"，没锁则空串），措辞交给调用方。
// 两者都是 429，只是提示不同。
func (t *Throttle) Check(ip, username string) string {
	t.mu.Lock()
	defer t.mu.Unlock()

	now := t.now()
	pruneWindow(t.userBucket, now, t.limits.UserWindowMs)
	pruneWindow(t.ipBucket, now, t.limits.IPWindowMs)

	if r, ok := t.userBucket[userKey(ip, username)]; ok && r.count >= t.limits.UserLimit && now-r.lastAttempt < t.limits.UserWindowMs {
		return "user"
	}
	if r, ok := t.ipBucket[ip]; ok && r.count >= t.limits.IPLimit && now-r.lastAttempt < t.limits.IPWindowMs {
		return "ip"
	}
	return ""
}

// RecordAttempt 记一次登录尝试。
//
// 并发安全的关键与 Node 同：验密是异步的，但计数必须同步落在 await 之前，否则 N 个请求会一起
// 通过 Check()，等失败计数写下时它们早已全部放行。
// 只有一个计数入口，不另设 recordFailure 别名：这里记的是「一次尝试」而不是「一次失败」，
// 调用点在验密之前，成功路径随后用 RecordSuccess 撤账。
func (t *Throttle) RecordAttempt(ip, username string) {
	t.mu.Lock()
	defer t.mu.Unlock()

	now := t.now()
	key := userKey(ip, username)
	t.userBucket[key] = record{count: t.userBucket[key].count + 1, lastAttempt: now}
	t.ipBucket[ip] = record{count: t.ipBucket[ip].count + 1, lastAttempt: now}
}

// RecordSuccess 撤回本次尝试：user 桶整条删掉，ip 桶只减一——先前别的失败仍留在窗口里自然过期。
func (t *Throttle) RecordSuccess(ip, username string) {
	t.mu.Lock()
	defer t.mu.Unlock()

	delete(t.userBucket, userKey(ip, username))

	current, ok := t.ipBucket[ip]
	if !ok {
		return
	}
	if current.count <= 1 {
		delete(t.ipBucket, ip)
		return
	}
	t.ipBucket[ip] = record{count: current.count - 1, lastAttempt: current.lastAttempt}
}

// Reset 清空两张表，测试与「管理员手动解封」用。
func (t *Throttle) Reset() {
	t.mu.Lock()
	defer t.mu.Unlock()

	t.userBucket = map[string]record{}
	t.ipBucket = map[string]record{}
}

func pruneWindow(bucket map[string]record, now, windowMs float64) {
	for key, r := range bucket {
		if now-r.lastAttempt >= windowMs {
			delete(bucket, key)
		}
	}
}
