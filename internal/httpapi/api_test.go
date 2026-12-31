package httpapi

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/HHSTU-IST/tutti/internal/assets"
	"github.com/HHSTU-IST/tutti/internal/auth"
	"github.com/HHSTU-IST/tutti/internal/banks"
	"github.com/HHSTU-IST/tutti/internal/datadir"
	"github.com/HHSTU-IST/tutti/internal/examexport"
	"github.com/HHSTU-IST/tutti/internal/jsjson"
	"github.com/HHSTU-IST/tutti/internal/jsrand"
	"github.com/HHSTU-IST/tutti/internal/ratelimit"
	"github.com/HHSTU-IST/tutti/internal/wrongbook"
)

// 路由层测试断的是「状态码 + 响应体字节」这一层契约——前端按这两样分支，Node 侧
// 原本就是这个口径（见 web/server.ts 的 sendJson）。随机源钉成 jsrand.ZeroRand 之后，
// 出题结果对同一份内嵌题库是确定的，所以这些断言不依赖跑 Node。

// fixedAssets 是静态路由的假资产表，键与 EmbedAssets 一致（public/<file>、data/images/<f>）。
type fixedAssets map[string][]byte

func (a fixedAssets) Read(key string) ([]byte, bool) {
	data, ok := a[key]
	return data, ok
}

// collectLogger 收齐日志行，供「这条路由该不该写日志」的断言用。
type collectLogger struct {
	lines []string
}

func (l *collectLogger) Logf(level, format string, args ...any) {
	l.lines = append(l.lines, level+" "+fmt.Sprintf(format, args...))
}

func (l *collectLogger) has(sub string) bool {
	for _, line := range l.lines {
		if strings.Contains(line, sub) {
			return true
		}
	}
	return false
}

type harness struct {
	t       *testing.T
	server  *Server
	authSvc *auth.Service
	bankSvc *banks.Service
	examSvc *examexport.Service
	logger  *collectLogger
	ms      float64
}

func newHarness(t *testing.T, cfg Config) *harness {
	t.Helper()

	dir := t.TempDir()
	t.Setenv("TUTTI_DATA_DIR", dir)
	t.Setenv("TUTTI_USERS_PATH", "")
	t.Setenv("TUTTI_SESSION_DIR", "")
	t.Setenv("TUTTI_SESSION_STORE", "memory")
	// 这两个开关在 auth.New 里读环境变量：测试想控哪边，就先进 harness 前 t.Setenv。
	setDefaultEnv(t, "TUTTI_COOKIE_SECURE", "0")
	setDefaultEnv(t, "TUTTI_ALLOW_LEAKED_PASSWORDS", "")

	bankSvc, err := banks.New(assets.Bank())
	if err != nil {
		t.Fatalf("装载内嵌题库失败: %v", err)
	}
	bankSvc.Rand = jsrand.ZeroRand

	authSvc := auth.New(dir, bankSvc)
	store, err := datadir.New()
	if err != nil {
		t.Fatalf("建立数据目录失败: %v", err)
	}

	h := &harness{t: t, authSvc: authSvc, bankSvc: bankSvc, logger: &collectLogger{}}
	h.examSvc = examexport.New(assets.Bank(), bankSvc)

	clock := func() time.Time { return time.UnixMilli(int64(h.ms)) }
	throttle := ratelimit.NewThrottle(ratelimit.Limits{
		UserLimit: 2, UserWindowMs: 60000, IPLimit: 4, IPWindowMs: 120000,
	}, func() float64 { return h.ms })

	h.server = New(Deps{
		Banks:    bankSvc,
		Auth:     authSvc,
		Exam:     h.examSvc,
		Wrong:    wrongbook.New(dir),
		Data:     store,
		Cfg:      cfg,
		Assets:   fixedAssets(sampleAssets()),
		Logger:   h.logger,
		Throttle: throttle,
		Now:      clock,
	})
	return h
}

func sampleAssets() map[string][]byte {
	return map[string][]byte{
		"public/index.html":   []byte("<html>OK</html>"),
		"public/app.js":       []byte("console.log(1)"),
		"public/style.css":    []byte("body{}"),
		"data/images/pic.png": []byte("\x89PNG fake"),
	}
}

func closedConfig() Config { return Config{Host: "127.0.0.1", OpenLogin: false} }
func openConfig() Config   { return Config{Host: "127.0.0.1", OpenLogin: true} }

// setDefaultEnv 只在环境变量没被测试预先设过时补默认值，保留显式设的那一侧。
func setDefaultEnv(t *testing.T, key, value string) {
	t.Helper()
	if _, ok := os.LookupEnv(key); ok {
		return
	}
	t.Setenv(key, value)
}

func (h *harness) send(method, target, body string, headers map[string]string) *httptest.ResponseRecorder {
	h.t.Helper()
	var reader io.Reader
	if body != "" {
		reader = strings.NewReader(body)
	}
	req := httptest.NewRequest(method, target, reader)
	req.RemoteAddr = "127.0.0.1:54321"
	for key, value := range headers {
		req.Header.Set(key, value)
	}
	rec := httptest.NewRecorder()
	h.server.ServeHTTP(rec, req)
	return rec
}

func withCookie(token string) map[string]string {
	return map[string]string{"Cookie": auth.SessionCookieName + "=" + token}
}

func assertReply(t *testing.T, rec *httptest.ResponseRecorder, status int, body string) {
	t.Helper()
	if rec.Code != status {
		t.Fatalf("状态码 = %d, 期望 %d（响应体 %q）", rec.Code, status, rec.Body.String())
	}
	if rec.Body.String() != body {
		t.Fatalf("响应体 = %q, 期望 %q", rec.Body.String(), body)
	}
}

func assertPrefixSuffix(t *testing.T, rec *httptest.ResponseRecorder, status int, prefix, suffix string) {
	t.Helper()
	if rec.Code != status {
		t.Fatalf("状态码 = %d, 期望 %d（响应体 %q）", rec.Code, status, rec.Body.String())
	}
	body := rec.Body.String()
	if !strings.HasPrefix(body, prefix) || (suffix != "" && !strings.HasSuffix(body, suffix)) {
		t.Fatalf("响应体 %q 不满足前缀 %q / 后缀 %q", body, prefix, suffix)
	}
}

// makeUser 与 cmd/tutti 的 createUser 同一套字段，避免测试反向依赖 main 包。
func makeUser(username, password, role string, courses []string) *auth.User {
	salt := auth.GenerateSalt()
	user := auth.NewUserRecord(username, role)
	if role == "admin" {
		courses = nil
	}
	user.Set("courses", jsjson.ArrOfStrings(courses))
	user.SetString("salt", salt)
	user.SetString("hash", auth.HashPassword(password, salt))
	user.SetString("createdAt", "2026-01-01T00:00:00.000Z")
	return user
}

var sidPattern = regexp.MustCompile(`^sid=([a-f0-9]{32,128}); Path=/; HttpOnly; SameSite=Lax; Max-Age=(\d+)(; Secure)?$`)

func cookieToken(t *testing.T, rec *httptest.ResponseRecorder) string {
	t.Helper()
	match := sidPattern.FindStringSubmatch(rec.Header().Get("Set-Cookie"))
	if match == nil {
		t.Fatalf("Set-Cookie 形态不对: %q", rec.Header().Get("Set-Cookie"))
	}
	return match[1]
}

// login 走真实登录接口拿会话 token，顺带验证 Set-Cookie 的拼装。
func (h *harness) login(username, password string) string {
	h.t.Helper()
	rec := h.send(http.MethodPost, "/api/login",
		`{"username":"`+username+`","password":"`+password+`"}`, nil)
	if rec.Code != http.StatusOK {
		h.t.Fatalf("登录 %s 失败: %d %s", username, rec.Code, rec.Body.String())
	}
	return cookieToken(h.t, rec)
}

// openSession 取免登录模式下就地补出的本机会话。
func (h *harness) openSession() string {
	h.t.Helper()
	rec := h.send(http.MethodGet, "/api/me", "", nil)
	if rec.Code != http.StatusOK {
		h.t.Fatalf("免登录会话补不出来: %d %s", rec.Code, rec.Body.String())
	}
	return cookieToken(h.t, rec)
}

func (h *harness) seedAccounts() {
	h.t.Helper()
	err := h.authSvc.WriteAccounts([]*auth.User{
		makeUser("admin", "Admin#pw", "admin", nil),
		makeUser("demo", "Demo#pw", "user", []string{"py"}),
	})
	if err != nil {
		h.t.Fatalf("写入账号表失败: %v", err)
	}
}

// ---- 路由骨架 ----

func TestUnauthenticatedClosedMode(t *testing.T) {
	h := newHarness(t, closedConfig())

	assertReply(t, h.send(http.MethodGet, "/api/me", "", nil), 401, `{"error":"未登录或登录已过期"}`)
	assertReply(t, h.send(http.MethodGet, "/api/login", "", nil), 401, `{"error":"未登录或登录已过期"}`)
	assertReply(t, h.send(http.MethodGet, "/api/health", "", nil), 200, `{"status":"ok","uptimeSec":0}`)
	assertReply(t, h.send(http.MethodPost, "/api/health", "", nil), 405, `{"error":"健康检查只支持 GET"}`)
	// 注销不校验会话：带着废 Cookie 也要给 200 并作废 Cookie。
	rec := h.send(http.MethodPost, "/api/logout", "", nil)
	assertReply(t, rec, 200, `{"ok":true,"openMode":false}`)
	if rec.Header().Get("Set-Cookie") != h.authSvc.ExpiredCookie() {
		t.Fatalf("logout 应下发作废 Cookie: %q", rec.Header().Get("Set-Cookie"))
	}
}

func TestUnknownRouteAfterSession(t *testing.T) {
	// 判定顺序照 handleApi：先补会话再匹配路由，顺序换了同一句 curl 的状态码就不同。
	h := newHarness(t, openConfig())
	assertReply(t, h.send(http.MethodGet, "/api/nope", "", nil), 404, `{"error":"接口不存在"}`)
	assertReply(t, h.send(http.MethodGet, "/api/quiz", "", nil), 404, `{"error":"接口不存在"}`)
	// /api/me 不限方法（Node 同款）：POST 也照常回身份视图。
	assertPrefixSuffix(t, h.send(http.MethodPost, "/api/me", "", nil), 200, `{"username":"本机"`, "}")
}

func TestDotSegmentsAndQueryStillRoute(t *testing.T) {
	h := newHarness(t, closedConfig())
	assertReply(t, h.send(http.MethodGet, "/./api/health?x=1", "", nil), 200, `{"status":"ok","uptimeSec":0}`)

	rec := h.send(http.MethodGet, "/api/../web/server.ts", "", nil)
	assertReply(t, rec, 403, "Forbidden")
	if rec.Header().Get("Content-Type") != "" {
		t.Fatalf("403 不该带 Content-Type: %q", rec.Header().Get("Content-Type"))
	}
}

// ---- 静态资产 ----

func TestStaticServing(t *testing.T) {
	h := newHarness(t, closedConfig())

	rec := h.send(http.MethodGet, "/", "", nil)
	assertReply(t, rec, 200, "<html>OK</html>")
	if got := rec.Header().Get("Content-Type"); got != "text/html; charset=utf-8" {
		t.Fatalf("index Content-Type = %q", got)
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-cache" {
		t.Fatalf("静态 Cache-Control = %q", got)
	}
	if got := rec.Header().Get("Content-Security-Policy"); !strings.Contains(got, "script-src 'self'") ||
		strings.Contains(got, "unsafe-inline") {
		t.Fatalf("CSP 不对: %q", got)
	}
	if got := rec.Header().Get("X-Frame-Options"); got != "DENY" {
		t.Fatalf("XFO = %q", got)
	}
	etag := rec.Header().Get("ETag")
	if etag != etagOf([]byte("<html>OK</html>")) {
		t.Fatalf("ETag = %q, 期望内容指纹", etag)
	}

	// 弱标签也要命中重新校验；304 不带实体也不带 Content-Length。
	rec = h.send(http.MethodGet, "/", "", map[string]string{"If-None-Match": "W/" + etag})
	if rec.Code != 304 || rec.Body.Len() != 0 {
		t.Fatalf("304 重新校验失败: %d %q", rec.Code, rec.Body.String())
	}
	if rec.Header().Get("Content-Length") != "" {
		t.Fatalf("304 不该写 Content-Length: %q", rec.Header().Get("Content-Length"))
	}

	rec = h.send(http.MethodGet, "/app.js", "", nil)
	assertReply(t, rec, 200, "console.log(1)")
	if got := rec.Header().Get("Content-Type"); got != "text/javascript; charset=utf-8" {
		t.Fatalf("app.js Content-Type = %q", got)
	}

	// 白名单之外一律 403，包括编码绕过与目录穿越。
	for _, target := range []string{"/server.ts", "/..%2fserver.ts", "/../server.ts", "/web/server.ts", "/%2e%2e/etc/passwd"} {
		if rec := h.send(http.MethodGet, target, "", nil); rec.Code != 403 || rec.Body.String() != "Forbidden" {
			t.Fatalf("%s 应 403 Forbidden，实得 %d %q", target, rec.Code, rec.Body.String())
		}
	}

	// 题库图片：文件名白名单 + 资产存在性。
	rec = h.send(http.MethodGet, "/images/pic.png", "", nil)
	assertReply(t, rec, 200, "\x89PNG fake")
	if got := rec.Header().Get("Content-Type"); got != "image/png" {
		t.Fatalf("图片 Content-Type = %q", got)
	}
	if rec := h.send(http.MethodGet, "/images/missing.png", "", nil); rec.Code != 404 {
		t.Fatalf("缺图应 404，实得 %d", rec.Code)
	}
	if rec := h.send(http.MethodGet, "/images/evil%2e%2e.png", "", nil); rec.Code != 404 {
		t.Fatalf("病态图名应 404，实得 %d", rec.Code)
	}

	// 控制字符与坏转义：摸文件系统之前先顶回去。
	assertReply(t, h.send(http.MethodGet, "/%00index.html", "", nil), 400, `{"error":"请求路径编码不合法"}`)

	// 协议相对写法：Node 的 new URL 把 authority 吃掉后落到 `/`。
	assertReply(t, h.send(http.MethodGet, "//evil", "", nil), 200, "<html>OK</html>")
}

// ---- 免登录模式 ----

func TestOpenModeIssuesSessionAndAdminView(t *testing.T) {
	h := newHarness(t, openConfig())

	rec := h.send(http.MethodGet, "/api/me", "", nil)
	assertReply(t, rec, 200,
		`{"username":"本机","role":"admin","isAdmin":true,`+
			`"unlocked":["408-ac","408-al","408-nw","408-os","ai-cv","ai-ml","py"],"openMode":true}`)
	if !strings.Contains(rec.Header().Get("Set-Cookie"), "Max-Age=43200") {
		t.Fatalf("免登录补会话的 Cookie 不对: %q", rec.Header().Get("Set-Cookie"))
	}
	token := cookieToken(t, rec)

	// 带同一枚 Cookie 复用会话，不再下发新 Cookie。
	rec = h.send(http.MethodGet, "/api/me", "", withCookie(token))
	if rec.Header().Get("Set-Cookie") != "" {
		t.Fatal("已有会话时不该再补 Set-Cookie")
	}

	// 健康检查的部署画像字段只在有会话时出现。
	assertPrefixSuffix(t, h.send(http.MethodGet, "/api/health", "", withCookie(token)),
		200, `{"status":"ok","uptimeSec":0,"dataDirBoots":`, `,"courses":7}`)
}

func TestOpenSessionEviction(t *testing.T) {
	h := newHarness(t, openConfig())

	tokens := make([]string, 0, openSessionsMax+2)
	for index := 0; index < openSessionsMax+1; index++ {
		rec := h.send(http.MethodGet, "/api/me", "", nil)
		tokens = append(tokens, cookieToken(t, rec))
	}
	// 先进先出：最早那枚已被逐出（再请求会补发新会话），最新那枚仍在。
	if rec := h.send(http.MethodGet, "/api/me", "", withCookie(tokens[0])); rec.Header().Get("Set-Cookie") == "" {
		t.Fatal("被逐出的会话应触发重新补发")
	}
	if rec := h.send(http.MethodGet, "/api/me", "", withCookie(tokens[len(tokens)-1])); rec.Header().Get("Set-Cookie") != "" {
		t.Fatal("最新会话不该被逐出")
	}
}

// ---- 登录 / 注销 ----

func TestLoginLogoutFlow(t *testing.T) {
	h := newHarness(t, closedConfig())
	h.seedAccounts()

	assertReply(t, h.send(http.MethodPost, "/api/login", `{"username":"demo","password":"bad"}`, nil),
		401, `{"error":"用户名或密码错误"}`)
	// 用户名不存在也要跑满一次 pbkdf2 并回同一句话，堵时序枚举。
	assertReply(t, h.send(http.MethodPost, "/api/login", `{"username":"ghost","password":"whatever"}`, nil),
		401, `{"error":"用户名或密码错误"}`)

	rec := h.send(http.MethodPost, "/api/login", `{"username":"demo","password":"Demo#pw"}`, nil)
	assertReply(t, rec, 200, `{"ok":true,"user":{"username":"demo","role":"user","unlocked":["py"],"isAdmin":false}}`)
	match := sidPattern.FindStringSubmatch(rec.Header().Get("Set-Cookie"))
	if match == nil || match[2] != "43200" {
		t.Fatalf("登录 Set-Cookie = %q", rec.Header().Get("Set-Cookie"))
	}
	token := match[1]

	assertReply(t, h.send(http.MethodGet, "/api/me", "", withCookie(token)), 200,
		`{"username":"demo","role":"user","isAdmin":false,"unlocked":["py"],"openMode":false}`)

	// 课程列表 7 门全列、按已购打 unlocked 旗——目录页的数据源，键序也是契约。
	rec = h.send(http.MethodGet, "/api/courses", "", withCookie(token))
	assertPrefixSuffix(t, rec, 200,
		`{"courses":[{"id":"408-ac","title":"计算机组成原理","topicCount":5,"questionTotal":357,"unlocked":false},`,
		`"questionTotal":162,"unlocked":true}]}`)

	rec = h.send(http.MethodPost, "/api/logout", "", withCookie(token))
	assertReply(t, rec, 200, `{"ok":true,"openMode":false}`)
	if rec.Header().Get("Cache-Control") != "" {
		t.Fatal("logout 响应不带 Cache-Control（Node 用 writeHead 直发）")
	}
	if got := rec.Header().Get("Set-Cookie"); got != h.authSvc.ExpiredCookie() {
		t.Fatalf("logout 该下发作废 Cookie: %q", got)
	}
	assertReply(t, h.send(http.MethodGet, "/api/me", "", withCookie(token)), 401, `{"error":"未登录或登录已过期"}`)
}

func TestCookieSecureFlag(t *testing.T) {
	t.Setenv("TUTTI_COOKIE_SECURE", "1")
	h := newHarness(t, closedConfig())
	h.seedAccounts()
	h.login("demo", "Demo#pw")
	if !strings.HasSuffix(h.authSvc.ExpiredCookie(), "; Secure") {
		t.Fatalf("TUTTI_COOKIE_SECURE=1 时 Cookie 应带 Secure: %q", h.authSvc.ExpiredCookie())
	}
}

func TestLoginThrottleUserAndIP(t *testing.T) {
	h := newHarness(t, closedConfig())
	h.seedAccounts()

	wrong := func(username string) *httptest.ResponseRecorder {
		return h.send(http.MethodPost, "/api/login",
			`{"username":"`+username+`","password":"bad"}`, nil)
	}

	// 单账号 2 次失败后锁住：第 3 次连正确密码都进不去。
	assertReply(t, wrong("demo"), 401, `{"error":"用户名或密码错误"}`)
	assertReply(t, wrong("demo"), 401, `{"error":"用户名或密码错误"}`)
	assertReply(t, h.send(http.MethodPost, "/api/login", `{"username":"demo","password":"Demo#pw"}`, nil),
		429, `{"error":"尝试次数过多，请稍后再试"}`)

	// 翻过账号窗口：账号桶清空，但来源桶（120 秒）还记着前 2 笔。
	h.ms += 60001
	assertReply(t, wrong("demo"), 401, `{"error":"用户名或密码错误"}`)

	// 来源兜底：再来 2 笔满 4，第 5 笔按来源限流。
	assertReply(t, wrong("x1"), 401, `{"error":"用户名或密码错误"}`)
	assertReply(t, wrong("x2"), 429, `{"error":"该来源短时间登录失败过多，请稍后再试"}`)

	// 成功验密清掉账号桶：清窗口后 demo 仍可从 0 计数。
	h.ms += 120001
	h.login("demo", "Demo#pw")
	assertReply(t, wrong("demo"), 401, `{"error":"用户名或密码错误"}`)
	assertReply(t, wrong("demo"), 401, `{"error":"用户名或密码错误"}`)
	assertReply(t, wrong("demo"), 429, `{"error":"尝试次数过多，请稍后再试"}`)
}

func TestTrustProxyControlsForwardedFor(t *testing.T) {
	// 默认不采信：伪造 XFF 换不出新的限流桶（用户名要各不不同，免得先撞单账号闸）。
	h := newHarness(t, closedConfig())
	for index := 0; index < 4; index++ {
		h.send(http.MethodPost, "/api/login", `{"username":"u`+string(rune('0'+index))+`","password":"bad"}`,
			map[string]string{"X-Forwarded-For": "10.0.0." + string(rune('1'+index))})
	}
	assertReply(t, h.send(http.MethodPost, "/api/login", `{"username":"u9","password":"bad"}`,
		map[string]string{"X-Forwarded-For": "10.0.9.9"}),
		429, `{"error":"该来源短时间登录失败过多，请稍后再试"}`)

	// 显式采信后按 XFF 分桶：满桶的来源被限，另一个来源照旧 401。
	cfg := closedConfig()
	cfg.TrustProxy = true
	h = newHarness(t, cfg)
	for index := 0; index < 4; index++ {
		h.send(http.MethodPost, "/api/login", `{"username":"v`+string(rune('0'+index))+`","password":"bad"}`,
			map[string]string{"X-Forwarded-For": "10.1.0.1"})
	}
	assertReply(t, h.send(http.MethodPost, "/api/login", `{"username":"v9","password":"bad"}`,
		map[string]string{"X-Forwarded-For": "10.1.0.1"}),
		429, `{"error":"该来源短时间登录失败过多，请稍后再试"}`)
	assertReply(t, h.send(http.MethodPost, "/api/login", `{"username":"v9","password":"bad"}`,
		map[string]string{"X-Forwarded-For": "10.2.0.2"}),
		401, `{"error":"用户名或密码错误"}`)
}

func TestLeakedPasswordLoginBlocked(t *testing.T) {
	leaked := auth.LeakedPasswords()[0]

	h := newHarness(t, closedConfig())
	if err := h.authSvc.WriteAccounts([]*auth.User{makeUser("legacy", leaked, "user", []string{"py"})}); err != nil {
		t.Fatal(err)
	}
	assertReply(t, h.send(http.MethodPost, "/api/login", `{"username":"legacy","password":"`+leaked+`"}`, nil),
		403, `{"error":"该账号仍在使用已公开的默认密码，已停用。请管理员执行：tutti accounts passwd legacy --random"}`)

	// 放行开关只影响这道策略，不影响密码校验本身。
	t.Setenv("TUTTI_ALLOW_LEAKED_PASSWORDS", "1")
	h = newHarness(t, closedConfig())
	if err := h.authSvc.WriteAccounts([]*auth.User{makeUser("legacy", leaked, "user", []string{"py"})}); err != nil {
		t.Fatal(err)
	}
	assertPrefixSuffix(t, h.send(http.MethodPost, "/api/login", `{"username":"legacy","password":"`+leaked+`"}`, nil),
		200, `{"ok":true,"user":{"username":"legacy","role":"user","unlocked":["py"],"isAdmin":false}}`, "")
}

// ---- 权限 ----

func TestCoursePermissions(t *testing.T) {
	h := newHarness(t, closedConfig())
	h.seedAccounts()
	token := h.login("demo", "Demo#pw")

	// __all__ 合成行在第一，计数与内嵌题库一致（py：74+76+12+0=162）。
	rec := h.send(http.MethodGet, "/api/courses/py/topics", "", withCookie(token))
	assertPrefixSuffix(t, rec, 200,
		`{"id":"py","title":"Python 课程","topics":[{"key":"__all__","name":"全部专题（混合）","single":74,"judge":76,"fill":12,"essay":0},`, "}")
	var topics struct {
		Topics []map[string]any `json:"topics"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &topics); err != nil {
		t.Fatal(err)
	}
	// __all__ 之外逐专题的总和必须等于合成行（夹具级一致性）。
	sums := map[string]int{}
	for _, topic := range topics.Topics[1:] {
		for _, key := range []string{"single", "judge", "fill", "essay"} {
			sums[key] += int(topic[key].(float64))
		}
	}
	if sums["single"] != 74 || sums["judge"] != 76 || sums["fill"] != 12 || sums["essay"] != 0 {
		t.Fatalf("专题计数与 __all__ 行对不上: %v", sums)
	}

	assertReply(t, h.send(http.MethodGet, "/api/courses/408-ac/topics", "", withCookie(token)),
		403, `{"error":"该课程尚未开通"}`)
	// 未开通先于「不存在」判定：不给探测课程存在性的机会。
	assertReply(t, h.send(http.MethodGet, "/api/courses/zz/topics", "", withCookie(token)),
		403, `{"error":"该课程尚未开通"}`)

	adminToken := h.login("admin", "Admin#pw")
	assertReply(t, h.send(http.MethodGet, "/api/courses/zz/topics", "", withCookie(adminToken)),
		404, `{"error":"课程不存在"}`)
	// 课程码匹配 `[\w-]+`，带点的越不到路由（兜底 404 接口不存在）。
	assertReply(t, h.send(http.MethodGet, "/api/courses/py.dot/topics", "", withCookie(adminToken)),
		404, `{"error":"接口不存在"}`)
}

func TestMidQuizEntitlementRevocation(t *testing.T) {
	h := newHarness(t, closedConfig())
	h.seedAccounts()
	token := h.login("demo", "Demo#pw")

	if rec := h.send(http.MethodPost, "/api/quiz", `{"courseId":"py","count":2}`, withCookie(token)); rec.Code != 200 {
		t.Fatalf("出题失败: %d %s", rec.Code, rec.Body.String())
	}

	// 收课：实时重算后练习作废，且服务端把那份答案快照丢掉。
	if err := h.authSvc.WriteAccounts([]*auth.User{
		makeUser("admin", "Admin#pw", "admin", nil),
		makeUser("demo", "Demo#pw", "user", nil),
	}); err != nil {
		t.Fatal(err)
	}

	assertReply(t, h.send(http.MethodPost, "/api/quiz/check", `{"index":0,"value":"Z"}`, withCookie(token)),
		403, `{"error":"该课程尚未开通"}`)
	if quiz := h.authSvc.GetSessionQuiz(token); quiz != nil {
		t.Fatal("越权练习应已被丢弃")
	}
	assertReply(t, h.send(http.MethodPost, "/api/quiz/check", `{"index":0,"value":"Z"}`, withCookie(token)),
		400, `{"error":"当前没有进行中的练习"}`)
}

// ---- 刷题主链路 ----

type quizResponse struct {
	CourseID    string            `json:"courseId"`
	CourseTitle string            `json:"courseTitle"`
	TopicKey    string            `json:"topicKey"`
	Total       int               `json:"total"`
	Questions   []json.RawMessage `json:"questions"`
}

func (h *harness) startQuiz(token, body string) quizResponse {
	h.t.Helper()
	rec := h.send(http.MethodPost, "/api/quiz", body, withCookie(token))
	if rec.Code != 200 {
		h.t.Fatalf("出题失败: %d %s", rec.Code, rec.Body.String())
	}
	var out quizResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		h.t.Fatalf("出题响应解析失败: %v (%s)", err, rec.Body.String())
	}
	return out
}

func TestQuizCheckWrongBookRoundTrip(t *testing.T) {
	h := newHarness(t, closedConfig())
	h.seedAccounts()
	token := h.login("demo", "Demo#pw")

	quiz := h.startQuiz(token, `{"courseId":"py","count":3}`)
	if quiz.Total != 3 || len(quiz.Questions) != 3 {
		t.Fatalf("出题数量不对: %+v", quiz)
	}
	items := h.authSvc.GetSessionQuiz(token).Items

	// 下发体不含答案与解析——判题与解析都只留在服务端。
	for _, raw := range quiz.Questions {
		text := string(raw)
		if strings.Contains(text, "correctAnswer") || strings.Contains(text, "explain") {
			t.Fatalf("下发题目泄露了答案字段: %s", text)
		}
	}
	// 题首键序即契约（qid 是「专题:题型:下标」，课程码在 courseId 字段里）。
	if !strings.HasPrefix(string(quiz.Questions[0]), `{"qid":"`) {
		t.Fatalf("题首键序不对: %s", quiz.Questions[0])
	}

	// 答对：correct=true 且不进错题本。
	rec := h.send(http.MethodPost, "/api/quiz/check",
		`{"index":0,"value":`+jsjson.Encode(jsjson.Str(items[0].CorrectAnswer))+`}`, withCookie(token))
	assertPrefixSuffix(t, rec, 200, `{"index":0,"correct":true,"correctText":`, `,"addedToWrongBook":false}`)

	// 答错：进错题本。
	rec = h.send(http.MethodPost, "/api/quiz/check", `{"index":1,"value":"__nope__"}`, withCookie(token))
	assertPrefixSuffix(t, rec, 200, `{"index":1,"correct":false,"correctText":`, `,"addedToWrongBook":true}`)
	// 非解答题解析为空时兜「暂无解析」。
	if !strings.Contains(rec.Body.String(), `"explain":"`) {
		t.Fatalf("判题响应缺 explain: %s", rec.Body.String())
	}

	rec = h.send(http.MethodGet, "/api/wrong-book", "", withCookie(token))
	// 记录头部逐字节：id 是「课程码:qid」，随后 qid/courseId，与 Entry.JSON 键序一致。
	assertPrefixSuffix(t, rec, 200,
		`{"entries":[{"id":"py:`+items[1].QID+`","qid":"`+items[1].QID+`","courseId":"py"`, "}]}")

	id := entryID(t, rec.Body.Bytes(), 0)
	assertReply(t, h.send(http.MethodPost, "/api/wrong-book/remove",
		`{"id":`+jsjson.Encode(jsjson.Str(id))+`}`, withCookie(token)), 200, `{"removed":true,"entries":[]}`)
	assertReply(t, h.send(http.MethodPost, "/api/wrong-book/remove",
		`{"id":`+jsjson.Encode(jsjson.Str(id))+`}`, withCookie(token)), 200, `{"removed":false,"entries":[]}`)

	// 序号病态输入与解答题门禁。
	assertReply(t, h.send(http.MethodPost, "/api/quiz/check", `{"index":1.5,"value":"Z"}`, withCookie(token)),
		400, `{"error":"题目序号无效"}`)
	assertReply(t, h.send(http.MethodPost, "/api/quiz/check", `{"index":99,"value":"Z"}`, withCookie(token)),
		400, `{"error":"题目序号无效"}`)
	assertReply(t, h.send(http.MethodPost, "/api/quiz/reveal", `{"index":0}`, withCookie(token)),
		400, `{"error":"只有解答题支持查看参考答案"}`)
}

// entryID 从错题本响应里取第 index 条的 id 原文。
func entryID(t *testing.T, body []byte, index int) string {
	t.Helper()
	var parsed struct {
		Entries []struct {
			ID string `json:"id"`
		} `json:"entries"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		t.Fatalf("错题本响应解析失败: %v", err)
	}
	if index >= len(parsed.Entries) {
		t.Fatalf("错题本只有 %d 条", len(parsed.Entries))
	}
	return parsed.Entries[index].ID
}

func TestEssayRevealAndSelfMark(t *testing.T) {
	h := newHarness(t, openConfig())
	token := h.openSession()

	quiz := h.startQuiz(token, `{"courseId":"408-ac","types":["essay"],"count":2}`)
	if quiz.Total < 2 {
		t.Fatalf("408-ac 应有至少两道解答题, 实得 %d", quiz.Total)
	}
	items := h.authSvc.GetSessionQuiz(token).Items

	rec := h.send(http.MethodPost, "/api/quiz/reveal", `{"index":0}`, withCookie(token))
	assertReply(t, rec, 200, jsjson.Encode(jsjson.NewObj().
		SetInt("index", 0).
		SetString("answer", items[0].CorrectAnswer).
		SetString("explain", items[0].Explain)))

	// 自评只认 right / wrong，其余顶回去，免得任意字符串被记成答错。
	assertReply(t, h.send(http.MethodPost, "/api/quiz/check", `{"index":0,"value":"maybe"}`, withCookie(token)),
		400, `{"error":"解答题需先查看参考答案，再提交自评结果（right / wrong）"}`)
	assertReply(t, h.send(http.MethodPost, "/api/quiz/check", `{"index":0,"value":"right"}`, withCookie(token)),
		200, jsjson.Encode(jsjson.NewObj().
			SetInt("index", 0).
			SetBool("correct", true).
			SetString("correctText", items[0].CorrectAnswer).
			SetString("correctValue", "").
			SetString("explain", items[0].Explain).
			SetBool("addedToWrongBook", false)))

	// 自评 wrong 落错题本，错题重练能把它组回来。
	rec = h.send(http.MethodPost, "/api/quiz/check", `{"index":1,"value":"wrong"}`, withCookie(token))
	assertPrefixSuffix(t, rec, 200, `{"index":1,"correct":false,`, `,"addedToWrongBook":true}`)

	rec = h.send(http.MethodPost, "/api/wrong-book/quiz", `{}`, withCookie(token))
	assertPrefixSuffix(t, rec, 200,
		`{"courseId":null,"courseTitle":"错题本","topicKey":"__wrong__","total":1,"questions":[`, "}")
	assertReply(t, h.send(http.MethodPost, "/api/quiz/reveal", `{"index":0}`, withCookie(token)),
		200, jsjson.Encode(jsjson.NewObj().
			SetInt("index", 0).
			SetString("answer", items[1].CorrectAnswer).
			SetString("explain", items[1].Explain)))
}

func TestQuizEdgeCases(t *testing.T) {
	h := newHarness(t, openConfig())
	token := h.openSession()

	if quiz := h.startQuiz(token, `{"courseId":"py","count":0}`); quiz.Total != 20 {
		t.Fatalf("count=0 应兜到 20, 实得 %d", quiz.Total)
	}
	if quiz := h.startQuiz(token, `{"courseId":"py","count":-5}`); quiz.Total != 1 {
		t.Fatalf("count=-5 应夹到 1, 实得 %d", quiz.Total)
	}
	if quiz := h.startQuiz(token, `{"courseId":"py","count":"2.7"}`); quiz.Total != 2 {
		t.Fatalf("count=2.7 应截断为 2, 实得 %d", quiz.Total)
	}
	if quiz := h.startQuiz(token, `{"courseId":"py","count":9999}`); quiz.Total != 100 {
		t.Fatalf("count=9999 应夹到 100, 实得 %d", quiz.Total)
	}

	assertReply(t, h.send(http.MethodPost, "/api/quiz", `{"courseId":"py","topicKey":"nope"}`, withCookie(token)),
		400, `{"error":"该专题暂无可用题目"}`)
	assertReply(t, h.send(http.MethodPost, "/api/quiz", `{"courseId":"py","types":["bogus"]}`, withCookie(token)),
		400, `{"error":"该专题暂无可用题目"}`)
	assertReply(t, h.send(http.MethodPost, "/api/quiz", `{"courseId":"zz"}`, withCookie(token)),
		404, `{"error":"课程不存在"}`)

	// 陌生 token 没有进行中的练习（locateQuizItem 先于序号校验）。
	assertReply(t, h.send(http.MethodPost, "/api/quiz/check", `{"index":0,"value":"Z"}`,
		withCookie("deadbeefdeadbeefdeadbeefdeadbeef")), 400, `{"error":"当前没有进行中的练习"}`)
}

func TestWrongBookImportAndQuiz(t *testing.T) {
	h := newHarness(t, closedConfig())
	h.seedAccounts()
	token := h.login("demo", "Demo#pw")
	h.startQuiz(token, `{"courseId":"py","count":1}`)
	realQid := h.authSvc.GetSessionQuiz(token).Items[0].QID

	// 形态与版本闸。
	assertReply(t, h.send(http.MethodPost, "/api/wrong-book/import",
		`{"kind":"other","entries":[]}`, withCookie(token)), 400, `{"error":"不是错题本导出的文件"}`)
	assertReply(t, h.send(http.MethodPost, "/api/wrong-book/import",
		`{"kind":"wrong-book","version":2,"entries":[]}`, withCookie(token)),
		400, `{"error":"错题本文件版本过新，请升级后再导入"}`)
	assertReply(t, h.send(http.MethodPost, "/api/wrong-book/import", `{}`, withCookie(token)),
		400, `{"error":"导入文件格式不正确：缺少错题列表（entries）"}`)
	assertReply(t, h.send(http.MethodPost, "/api/wrong-book/quiz", `{}`, withCookie(token)),
		400, `{"error":"错题本里暂无可用题目"}`)

	// 真 qid 收下；假 qid 与未开通课程一律跳过（不报错，与小程序导入口径一致）。
	body := `{"kind":"wrong-book","version":1,"entries":[` +
		`{"courseId":"py","qid":"` + realQid + `"},` +
		`{"courseId":"py","qid":"var:single:99999"},` +
		`{"courseId":"408-ac","qid":"1:single:0"}]}`
	rec := h.send(http.MethodPost, "/api/wrong-book/import", body, withCookie(token))
	assertPrefixSuffix(t, rec, 200, `{"added":1,"merged":0,"skipped":2,"total":3,"entries":[{"id":"`, "}")
	if rec := h.send(http.MethodGet, "/api/wrong-book", "", withCookie(token)); !strings.Contains(rec.Body.String(),
		`"qid":"`+realQid+`","courseId":"py"`) {
		t.Fatalf("导入的错题没进列表: %s", rec.Body.String())
	}

	// 再导一次同一条：合并计数而不是重复添加。
	rec = h.send(http.MethodPost, "/api/wrong-book/import", body, withCookie(token))
	assertPrefixSuffix(t, rec, 200, `{"added":0,"merged":1,"skipped":2,"total":3,"entries":[`, "}")

	// 数组形态的导入体（小程序导出的裸列表）。
	rec = h.send(http.MethodPost, "/api/wrong-book/import",
		`[{"courseId":"py","qid":"`+realQid+`"}]`, withCookie(token))
	assertPrefixSuffix(t, rec, 200, `{"added":0,"merged":1,"skipped":0,"total":1,"entries":[`, "}")

	// 错题重练：courseId 为 null 是跨课程练习标记，locateQuizItem 靠它逐题核对权限。
	rec = h.send(http.MethodPost, "/api/wrong-book/quiz", `{"count":5}`, withCookie(token))
	assertPrefixSuffix(t, rec, 200,
		`{"courseId":null,"courseTitle":"错题本","topicKey":"__wrong__","total":1,"questions":[`, "}")
	if quiz := h.authSvc.GetSessionQuiz(token); quiz == nil || string(quiz.Kind) != `"wrong-book"` {
		t.Fatalf("错题重练的会话标记不对: %+v", quiz)
	}
	// 按课程过滤：没权限的过滤条件先被 403 顶回。
	assertReply(t, h.send(http.MethodPost, "/api/wrong-book/quiz", `{"courseId":"408-ac"}`, withCookie(token)),
		403, `{"error":"该课程尚未开通"}`)
	if rec := h.send(http.MethodPost, "/api/wrong-book/quiz", `{"courseId":"py"}`, withCookie(token)); rec.Code != 200 {
		t.Fatalf("已开通的过滤条件应放行: %d %s", rec.Code, rec.Body.String())
	}

	// 清空与移除的病态输入。
	rec = h.send(http.MethodPost, "/api/wrong-book/clear", "", withCookie(token))
	assertReply(t, rec, 200, `{"cleared":1,"entries":[]}`)
	assertReply(t, h.send(http.MethodPost, "/api/wrong-book/remove", `{"id":""}`, withCookie(token)),
		400, `{"error":"缺少错题标识"}`)
	assertReply(t, h.send(http.MethodPost, "/api/wrong-book/remove", `{"id":"408-ac:1:single:0"}`, withCookie(token)),
		403, `{"error":"该课程尚未开通"}`)
}

func TestWrongBookSortOrderStable(t *testing.T) {
	h := newHarness(t, openConfig())
	token := h.openSession()

	// 同一次导入时间戳一致，倒序必须保持导入顺序（V8 的 sort 稳定，Go 用 SliceStable）。
	quiz := h.startQuiz(token, `{"courseId":"py","count":3}`)
	qids := make([]string, 0, len(quiz.Questions))
	for _, raw := range quiz.Questions {
		var parsed struct {
			QID string `json:"qid"`
		}
		if err := json.Unmarshal(raw, &parsed); err != nil {
			t.Fatal(err)
		}
		qids = append(qids, parsed.QID)
	}
	entries := make([]string, 0, len(qids))
	for _, qid := range qids {
		entries = append(entries, `{"courseId":"py","qid":"`+qid+`"}`)
	}
	h.send(http.MethodPost, "/api/wrong-book/import", `{"kind":"wrong-book","entries":[`+strings.Join(entries, ",")+`]}`,
		withCookie(token))

	rec := h.send(http.MethodGet, "/api/wrong-book", "", withCookie(token))
	if strings.Count(rec.Body.String(), `"qid":"`) != len(qids) {
		t.Fatalf("错题条数不对: %s", rec.Body.String())
	}
	// 倒序：列表首条应是导入的最后一题。
	if !strings.Contains(rec.Body.String(), `"qid":"`+qids[len(qids)-1]+`","courseId":"py"`) {
		t.Fatalf("稳定倒序被破坏: %s", rec.Body.String())
	}
}

func TestWrongBookImportSizeLimit(t *testing.T) {
	h := newHarness(t, openConfig())
	token := h.openSession()

	var builder strings.Builder
	builder.WriteString(`{"kind":"wrong-book","entries":[`)
	for index := 0; index < wrongbook.MaxImportEntries+1; index++ {
		if index > 0 {
			builder.WriteString(",")
		}
		builder.WriteString(`{"courseId":"py","qid":"var:single:0"}`)
	}
	builder.WriteString("]}")
	assertReply(t, h.send(http.MethodPost, "/api/wrong-book/import", builder.String(), withCookie(token)),
		400, `{"error":"一次最多导入 5000 道错题"}`)
}

// ---- 组卷 ----

func TestExamRoutes(t *testing.T) {
	h := newHarness(t, closedConfig())
	h.seedAccounts()
	candidates, err := h.examSvc.Candidates(h.server.now())
	if err != nil {
		t.Fatalf("候选清单失败: %v", err)
	}
	wantCourses := len(nodeArray(candidates.Get("courses")))
	if wantCourses == 0 {
		t.Fatal("内嵌模板候选为空，测试前提不成立")
	}

	adminToken := h.login("admin", "Admin#pw")
	rec := h.send(http.MethodGet, "/api/exam/options", "", withCookie(adminToken))
	if rec.Code != 200 {
		t.Fatalf("options 失败: %d %s", rec.Code, rec.Body.String())
	}
	var adminOptions struct {
		Courses   []map[string]any `json:"courses"`
		Templates []map[string]any `json:"templates"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &adminOptions); err != nil {
		t.Fatal(err)
	}
	if len(adminOptions.Courses) != wantCourses {
		t.Fatalf("管理员应看到全部候选课程 %d 门, 实得 %d", wantCourses, len(adminOptions.Courses))
	}

	demoToken := h.login("demo", "Demo#pw")
	rec = h.send(http.MethodGet, "/api/exam/options", "", withCookie(demoToken))
	var demoOptions struct {
		Courses   []map[string]any `json:"courses"`
		Templates []map[string]any `json:"templates"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &demoOptions); err != nil {
		t.Fatal(err)
	}
	for _, course := range demoOptions.Courses {
		if course["id"] != "py" {
			t.Fatalf("demo 的候选课程越权: %v", course["id"])
		}
	}
	for _, template := range demoOptions.Templates {
		if template["courseCode"] != "py" {
			t.Fatalf("demo 的模板越权: %v", template)
		}
	}

	// 出卷：课程码大小写归一，未开通 403，用户输入错误原样回中文。
	rec = h.send(http.MethodPost, "/api/exam/export", `{"courseCode":"PY"}`, withCookie(demoToken))
	assertPrefixSuffix(t, rec, 200, `{"ok":true,"baseName":"py-`, "}")

	assertReply(t, h.send(http.MethodPost, "/api/exam/export", `{"courseCode":"408-ac"}`, withCookie(demoToken)),
		403, `{"error":"该课程尚未开通"}`)
	assertReply(t, h.send(http.MethodPost, "/api/exam/export", `{"courseCode":"py","grade":"abcd"}`, withCookie(demoToken)),
		400, `{"error":"年级无法识别：abcd（形如「2024级」）"}`)
}

// ---- 请求体 ----

func TestBodyGuards(t *testing.T) {
	h := newHarness(t, openConfig())
	token := h.openSession()

	assertReply(t, h.send(http.MethodPost, "/api/quiz", `{"courseId":`, withCookie(token)),
		400, `{"error":"请求体不是合法 JSON"}`)
	// 数字形态的 courseId：Node 的 String(body.courseId || "") 会把它字符串化后查不到课。
	assertReply(t, h.send(http.MethodPost, "/api/quiz", `{"courseId":123}`, withCookie(token)),
		404, `{"error":"课程不存在"}`)

	oversize := `{"courseId":"py","note":"` + strings.Repeat("x", int(MaxBodyBytes)+8) + `"}`
	assertReply(t, h.send(http.MethodPost, "/api/quiz", oversize, withCookie(token)), 400, `{"error":"请求体过大"}`)

	// 导入接口的上限单独放宽：3MB 能过。
	bigNote := `{"kind":"wrong-book","entries":[],"note":"` + strings.Repeat("y", int(MaxBodyBytes)+1024) + `"}`
	if rec := h.send(http.MethodPost, "/api/wrong-book/import", bigNote, withCookie(token)); rec.Code != 200 {
		t.Fatalf("3MB 导入体应在额度内: %d %s", rec.Code, rec.Body.String())
	}
	assertReply(t, h.send(http.MethodPost, "/api/wrong-book/import",
		strings.Repeat("z", int(ImportMaxBodyBytes)+16), withCookie(token)), 400, `{"error":"请求体过大"}`)
}

func TestLoginBodyForms(t *testing.T) {
	h := newHarness(t, closedConfig())
	h.seedAccounts()

	// 空 body 与带空白的 username 都按 Node 的取值语义处理。
	assertReply(t, h.send(http.MethodPost, "/api/login", ``, nil), 401, `{"error":"用户名或密码错误"}`)
	assertReply(t, h.send(http.MethodPost, "/api/login", `{"username":" demo ","password":"Demo#pw"}`, nil),
		200, `{"ok":true,"user":{"username":"demo","role":"user","unlocked":["py"],"isAdmin":false}}`)

	// 非对象形态的合法 JSON：按取不到字段处理。
	assertReply(t, h.send(http.MethodPost, "/api/login", `[1,2]`, nil), 401, `{"error":"用户名或密码错误"}`)
}
