// Package httpapi 是 web/server.ts 的 Go 版：网页版刷题的 HTTP 入口。
//
// 这一层不做业务判断，课程、题库、会话、错题、出卷都在各自的包里，它只负责三件事：
// 把请求切到路由上、按 Node 的字节口径把结果写回去、把「谁能看到什么」这道权限判断放在最前面。
//
// 口径要逐字节对齐，是因为前端（web/app.js）按响应体的键与文案分支：状态码、
// {"error":"该课程尚未开通"} 这类中文提示、以及登录接口那枚 Set-Cookie 都是接口契约的一部分。
// 有意不一致的地方只有一处，写在 decodePath 的注释里。
package httpapi

import (
	"math"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/HHSTU-IST/tutti/internal/assets"
	"github.com/HHSTU-IST/tutti/internal/envflag"
	"github.com/HHSTU-IST/tutti/internal/jsstr"
)

// 请求体上限：默认 1 MB，只有错题本导入放宽到 4 MB——那份文件要带整份错题（题干+选项+解析）。
const (
	MaxBodyBytes        = int64(1024 * 1024)
	ImportMaxBodyBytes  = int64(4 * 1024 * 1024)
	defaultPort         = 3000
	defaultBodyIdleMS   = 30000
	defaultRequestSec   = 1800
	defaultHeadersMS    = 75000
	defaultKeepAliveMS  = 65000
	openSessionsMax     = 200
	publicAssetPrefix   = "public/"
	imageURLPrefix      = "images/"
	imageAssetPrefix    = "data/images/"
	imageKeyPrefix      = "images/"
	bodyIdleTimeoutEnv  = "TUTTI_BODY_TIMEOUT_MS"
	requestTimeoutEnv   = "TUTTI_REQUEST_TIMEOUT_SEC"
	headersTimeoutEnv   = "TUTTI_HEADERS_TIMEOUT_MS"
	keepAliveTimeoutEnv = "TUTTI_KEEP_ALIVE_TIMEOUT_MS"
	hostEnv             = "HOST"
	portEnv             = "PORT"
)

// Config 是端口、时限与开关，对应 web/server.ts 顶部那组模块级常量。
type Config struct {
	Host string
	Port int
	// TrustProxy 决定是否采信 x-forwarded-for。默认关：直连时它可由客户端伪造，
	// 盲信等于把限流 key 交给攻击者挑。
	TrustProxy bool
	// OpenLogin 是免登录（开放模式）：没有会话就地补一个本机会话，接口全部按管理员放行。
	OpenLogin bool

	BodyIdleTimeout  time.Duration
	RequestTimeout   time.Duration
	HeadersTimeout   time.Duration
	KeepAliveTimeout time.Duration
}

// Lookup 是环境变量读取入口，测试注入一张表即可，不必真改进程环境。
type Lookup func(key string) (string, bool)

// OsLookup 是真实环境变量。
func OsLookup() Lookup {
	return func(key string) (string, bool) {
		value, ok := os.LookupEnv(key)
		return value, ok
	}
}

// LoadConfig 按 Node 侧同样的次序解析环境。
//
// HOST 默认 127.0.0.1：Go 二进制只有成品这一种形态，而它是免登录的，
// 绑 0.0.0.0 等于把整个局域网都变成免登录的管理员。
func LoadConfig(lookup Lookup) Config {
	cfg := Config{
		Host:             defaultHost(lookup),
		Port:             defaultPort,
		TrustProxy:       trustProxyFrom(lookup),
		OpenLogin:        assets.ResolveOpenLogin(lookup, assets.RunningAsExecutable),
		BodyIdleTimeout:  milliseconds(positiveNumber(env(lookup, bodyIdleTimeoutEnv), defaultBodyIdleMS, false)),
		RequestTimeout:   milliseconds(positiveNumber(env(lookup, requestTimeoutEnv), defaultRequestSec, true) * 1000),
		HeadersTimeout:   milliseconds(positiveNumber(env(lookup, headersTimeoutEnv), defaultHeadersMS, false)),
		KeepAliveTimeout: milliseconds(positiveNumber(env(lookup, keepAliveTimeoutEnv), defaultKeepAliveMS, false)),
	}
	if raw, ok := lookup(portEnv); ok {
		cfg.Port = parsePort(raw)
	}
	// headersTimeout 必须大于 keepAliveTimeout，否则连接会在两次请求之间被拆，
	// 客户端只看到随机的 ECONNRESET。两个 env 被写反时在这里兜住。
	if cfg.HeadersTimeout < cfg.KeepAliveTimeout+10*time.Second {
		cfg.HeadersTimeout = cfg.KeepAliveTimeout + 10*time.Second
	}
	return cfg
}

func defaultHost(lookup Lookup) string {
	if raw, ok := lookup(hostEnv); ok && jsstr.Trim(raw) != "" {
		return raw
	}
	return "127.0.0.1"
}

func env(lookup Lookup, key string) string {
	value, _ := lookup(key)
	return value
}

// parsePort 复刻 `Number(process.env.PORT || 3000)`：空串按没设处理，其余要收成整数。
// 非法值留成 -1，由 Start 报「端口不对」，而不是静默回到 3000 让人以为改了没生效。
func parsePort(raw string) int {
	if jsstr.Trim(raw) == "" {
		return defaultPort
	}
	value, err := strconv.ParseFloat(jsstr.Trim(raw), 64)
	if err != nil || math.IsNaN(value) || value != math.Trunc(value) || value < 0 || value > 65535 {
		return -1
	}
	return int(value)
}

// positiveNumber 对应 Node 的同名函数：非法值（NaN、负数）退回默认，
// 空串当「没设」（`Number("")` 是 0，而 keepAliveTimeout=0 在 Node 里是「永不超时」）。
// 只有 requestTimeout 允许显式设 0，那是运维主动关掉整条请求时限。
func positiveNumber(raw string, fallback float64, allowZero bool) float64 {
	if raw == "" || jsstr.Trim(raw) == "" {
		return fallback
	}
	parsed, err := strconv.ParseFloat(jsstr.Trim(raw), 64)
	if err != nil || math.IsNaN(parsed) || math.IsInf(parsed, 0) || parsed < 0 {
		return fallback
	}
	if parsed == 0 {
		if allowZero {
			return 0
		}
		return fallback
	}
	return parsed
}

func milliseconds(value float64) time.Duration {
	return time.Duration(value * float64(time.Millisecond))
}

// OpenLoginFrom 给「尚未装配服务」的调用方复用同一套开关判定，例如 accounts 子命令。
func OpenLoginFrom(lookup Lookup) bool {
	return assets.ResolveOpenLogin(lookup, assets.RunningAsExecutable)
}

// trustProxyFrom 对应 rate-limit.ts 的 trustProxyEnabled：只有显式写 1/true 才采信转发头。
func trustProxyFrom(lookup Lookup) bool {
	value, known := envflag.Parse(env(lookup, "TUTTI_TRUST_PROXY"))
	return known && value
}

// normalizeAssetKey 对应 packaged.normalizeKey：反斜杠换正斜杠，空、绝对路径、含 .. 的段一律给空串。
// 空串就是「越界」，静态路由据此回 403。
func normalizeAssetKey(key string) string {
	clean := strings.ReplaceAll(key, "\\", "/")
	if clean == "" || strings.HasPrefix(clean, "/") {
		return ""
	}
	for _, part := range strings.Split(clean, "/") {
		if part == ".." {
			return ""
		}
	}
	return clean
}
