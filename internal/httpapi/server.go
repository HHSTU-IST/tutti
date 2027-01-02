package httpapi

import (
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/HHSTU-IST/tutti/internal/assets"
	"github.com/HHSTU-IST/tutti/internal/auth"
	"github.com/HHSTU-IST/tutti/internal/banks"
	"github.com/HHSTU-IST/tutti/internal/datadir"
	"github.com/HHSTU-IST/tutti/internal/examexport"
	"github.com/HHSTU-IST/tutti/internal/ratelimit"
	"github.com/HHSTU-IST/tutti/internal/wrongbook"
)

// AssetReader 是静态资产与题库图片的读取入口。生产用 internal/assets（内嵌快照），
// 测试注入一张表即可，不必真去磁盘上摆一份 web/。
type AssetReader interface {
	Read(key string) ([]byte, bool)
}

// EmbedAssets 是发布版的资产来源：一切从二进制内嵌快照里取。
type EmbedAssets struct{}

func (EmbedAssets) Read(key string) ([]byte, bool) { return assets.Read(key) }

// Logger 收一条运行日志。level 只用来让测试能分级断言，措辞由调用方给全，
// 因为同一段文案在 Node 侧就是 console.log / console.warn 之分。
type Logger interface {
	Logf(level string, format string, args ...any)
}

// Server 是网页版的服务端：路由 + 权限 + 静态资产，业务判断都在各依赖包里。
type Server struct {
	banks    *banks.Service
	auth     *auth.Service
	exam     *examexport.Service
	wrong    *wrongbook.Store
	data     *datadir.Store
	cfg      Config
	assets   AssetReader
	logger   Logger
	throttle *ratelimit.Throttle
	now      func() time.Time

	// startedAt 是 uptimeSec 的基准，对应 process.uptime()。
	startedAt time.Time

	mu           sync.Mutex
	staticCache  map[string]*staticEntry
	openSessions []string

	// previewMu 保护 previewHTML：每个会话最近一次成功导出的打印 HTML。
	// 导出结果只存在内存里（不落盘），供「预览」以同源独立响应打开——
	// 前端 blob:/srcdoc 文档会继承主应用 CSP，内联 <style> 会被 style-src 'self' 拦掉。
	previewMu   sync.Mutex
	previewHTML map[string]string
}

// Deps 是一次装配要注入的东西。全给显式依赖，测试里才能把时钟、限流阈值与资产都换成假的。
type Deps struct {
	Banks    *banks.Service
	Auth     *auth.Service
	Exam     *examexport.Service
	Wrong    *wrongbook.Store
	Data     *datadir.Store
	Cfg      Config
	Assets   AssetReader
	Logger   Logger
	Throttle *ratelimit.Throttle
	Now      func() time.Time
}

// New 装配路由层。Assets 为空时用内嵌快照，Logger 为空时写标准输出与标准错误。
func New(deps Deps) *Server {
	now := deps.Now
	if now == nil {
		now = time.Now
	}
	assetReader := deps.Assets
	if assetReader == nil {
		assetReader = EmbedAssets{}
	}
	logger := deps.Logger
	if logger == nil {
		logger = StreamLogger{}
	}
	throttle := deps.Throttle
	if throttle == nil {
		throttle = ratelimit.NewThrottle(ratelimit.Defaults, func() float64 {
			return float64(now().UnixNano()) / 1e6
		})
	}

	return &Server{
		banks:    deps.Banks,
		auth:     deps.Auth,
		exam:     deps.Exam,
		wrong:    deps.Wrong,
		data:     deps.Data,
		cfg:      deps.Cfg,
		assets:   assetReader,
		logger:   logger,
		throttle: throttle,
		now:      now,

		startedAt:   now(),
		staticCache: map[string]*staticEntry{},
		previewHTML: map[string]string{},
	}
}

// StreamLogger 把日志写到标准输出（warn/error 走标准错误），与 Node 的 console 分工一致。
type StreamLogger struct{}

func (StreamLogger) Logf(level string, format string, args ...any) {
	out := os.Stdout
	if level != "info" {
		out = os.Stderr
	}
	fprintfLine(out, format, args...)
}

func (s *Server) infof(format string, args ...any)  { s.logger.Logf("info", format, args...) }
func (s *Server) warnf(format string, args ...any)  { s.logger.Logf("warn", format, args...) }
func (s *Server) errorf(format string, args ...any) { s.logger.Logf("error", format, args...) }

// ServeHTTP 是唯一的入口：先挂安全头，再切 API 与静态资源。
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	applySecurityHeaders(w)

	pathname, ok := requestPath(r)
	if !ok {
		sendJSON(w, http.StatusBadRequest, errorPayload("非法请求路径"))
		return
	}

	if !strings.HasPrefix(pathname, "/api/") {
		s.serveStatic(w, r, pathname)
		return
	}

	limit := int64(MaxBodyBytes)
	if pathname == "/api/wrong-book/import" {
		limit = ImportMaxBodyBytes
	}

	body, err := s.readJSONBody(w, r, limit)
	if err != nil {
		s.sendAPIError(w, err)
		return
	}
	s.handleAPI(w, r, pathname, body)
}

// readJSONBody 按字节收请求体，收完再解码。
//
// 不在读的过程中边拼字符串边解析：一个中文字符的 UTF-8 字节可能跨两个 TCP 分片，
// 半截多字节序列会被替换成 U+FFFD，题目文本与文件名就永久坏了。
// 空请求体算 `{}`：登录、判题这些接口的调用方本来就允许不带 body。
func (s *Server) readJSONBody(w http.ResponseWriter, r *http.Request, limit int64) (*requestBody, error) {
	if r.Body == nil {
		return emptyBody(), nil
	}

	var (
		collected []byte
		buffer    = make([]byte, 32*1024)
	)
	controller := http.NewResponseController(w)
	for {
		if s.cfg.BodyIdleTimeout > 0 {
			// 每读一段就把空闲时限往后挪一次，等价于 Node 在 data 事件里重置 socket timeout。
			// 挪的是底层连接：Go 没有「只给这条请求体设读取时限」的口子，ResponseController 是唯一入口。
			_ = controller.SetReadDeadline(s.now().Add(s.cfg.BodyIdleTimeout))
		}

		n, err := r.Body.Read(buffer)
		collected = append(collected, buffer[:n]...)
		if int64(len(collected)) > limit {
			// 不提前拆连接：过早 destroy 会让客户端只看到 ECONNRESET，收不到带根因的响应。
			return nil, errBodyTooLarge
		}
		if err == io.EOF {
			break
		}
		if err != nil {
			if isTimeout(err) {
				return nil, errBodyTimeout
			}
			return nil, errBadJSON
		}
	}

	if len(collected) == 0 {
		return emptyBody(), nil
	}
	parsed, err := parseRequestBody(collected)
	if err != nil {
		return nil, errBadJSON
	}
	return parsed, nil
}

func isTimeout(err error) bool {
	var netErr net.Error
	return errors.As(err, &netErr) && netErr.Timeout()
}

// clientIP 是限流用的来源标识：只有可信代理才读 x-forwarded-for。
func (s *Server) clientIP(r *http.Request) string {
	return ratelimit.ClientIP(r.Header.Get("X-Forwarded-For"), socketIP(r), s.cfg.TrustProxy)
}

// socketIP 取连接对端地址。Node 的 socket.remoteAddress 不带端口，且把 IPv4 映射地址
// 写成 ::ffff:1.2.3.4，这里去掉前缀，让同一台机器在两侧落进同一个限流桶。
func socketIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(strings.TrimSpace(r.RemoteAddr))
	if err != nil {
		host = strings.TrimSpace(r.RemoteAddr)
	}
	host = strings.ToLower(host)
	if rest, ok := strings.CutPrefix(host, "[::ffff:"); ok {
		return strings.TrimSuffix(rest, "]")
	}
	if rest, ok := strings.CutPrefix(host, "::ffff:"); ok {
		return rest
	}
	return host
}

// currentSession 按 Cookie 取会话；会话不存在或已过期一律按未登录。
func (s *Server) currentSession(r *http.Request) *auth.Session {
	cookies := auth.ParseCookies(r.Header.Get("Cookie"))
	return s.auth.GetSession(cookies[auth.SessionCookieName])
}

// issueOpenSession 给免登录请求就地补一个本机会话。
//
// 走的是和登录完全相同的那条路（随机 token、12 小时 TTL、文件/内存存储、过期清理），
// 所以下游按 token 存答题进度、按 username 记答题归属这些逻辑一行都不用改。
// 补出来的会话按 token 总量封顶、先进先出淘汰：不带 Cookie 的请求（curl、健康检查、扫描脚本）
// 每个都会落一个会话文件，不设上限等于任何人拿根网线就能把数据目录填满。
// 刻意不按来源 IP 复用——「不带 Cookie 的请求就是一个全新身份」这条语义要留着。
func (s *Server) issueOpenSession(w http.ResponseWriter) *auth.Session {
	token := s.auth.CreateSession(auth.OpenUser(assets.OpenUsername))
	if token == "" {
		// 会话目录不可写一类的磁盘异常不该把接口打成裸栈；退回 401，日志里另有告警。
		return nil
	}

	s.mu.Lock()
	s.openSessions = append(s.openSessions, token)
	var evicted []string
	for len(s.openSessions) > openSessionsMax {
		evicted = append(evicted, s.openSessions[0])
		s.openSessions = s.openSessions[1:]
	}
	s.mu.Unlock()

	for _, old := range evicted {
		s.auth.DestroySession(old)
	}

	w.Header().Set("Set-Cookie", s.auth.SessionCookieFor(token, auth.SessionTTLMS/1000))
	return s.auth.GetSession(token)
}

// requireSession 是所有 /api 路由的第一道闸：没有会话就地补（免登录）或直接 401。
func (s *Server) requireSession(w http.ResponseWriter, r *http.Request) *auth.Session {
	session := s.currentSession(r)
	if session == nil && s.cfg.OpenLogin {
		session = s.issueOpenSession(w)
	}
	if session == nil {
		sendJSON(w, http.StatusUnauthorized, errorPayload("未登录或登录已过期"))
		return nil
	}
	return session
}

// canAccess 是付费判定，始终在服务端完成：未开通课程直接 403，题目根本不会下发到浏览器。
func canAccess(session *auth.Session, courseID string) bool {
	if session == nil {
		return false
	}
	if session.IsAdmin {
		return true
	}
	for _, unlocked := range session.Unlocked {
		if unlocked == courseID {
			return true
		}
	}
	return false
}
