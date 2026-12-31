package httpapi

import (
	"encoding/json"
	"errors"
	"math"
	"net"
	"net/http"
	"os"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/HHSTU-IST/tutti/internal/assets"
	"github.com/HHSTU-IST/tutti/internal/auth"
	"github.com/HHSTU-IST/tutti/internal/jsjson"
	"github.com/HHSTU-IST/tutti/internal/openwindow"
)

// boot_test 盯的是启动链路：路径解析、环境解析、端口绑定、启动日志。
// 这些不在请求-响应面上，路由套件盖不到，但「起不来 / 起错了」全都出在这一层。

func fakeLookup(values map[string]string) Lookup {
	return func(key string) (string, bool) {
		value, ok := values[key]
		return value, ok
	}
}

func TestIsLoopbackHost(t *testing.T) {
	for _, item := range []struct {
		host string
		want bool
	}{
		{"localhost", true},
		{"LOCALHOST", true},
		{" localhost ", true},
		{"::1", true},
		{"0:0:0:0:0:0:0:1", true},
		{"127.0.0.1", true},
		{"127.5.6.7", true},
		{"127.999.1.1", true}, // 只按 127.x 前缀判形状，不像 netip 那样校验取值范围
		{"0.0.0.0", false},
		{"", false},
		{"192.168.1.2", false},
		{"example.com", false},
	} {
		if got := IsLoopbackHost(item.host); got != item.want {
			t.Errorf("IsLoopbackHost(%q) = %v, 期望 %v", item.host, got, item.want)
		}
	}
}

func TestJsNumber(t *testing.T) {
	for _, item := range []struct {
		value float64
		want  string
	}{
		{3, "3"},
		{0, "0"},
		{60, "60"},
		{1.5, "1.5"},
		{math.Round(90.5), "91"},
		{math.NaN(), "NaN"},
	} {
		if got := jsNumber(item.value); got != item.want {
			t.Errorf("jsNumber(%v) = %q, 期望 %q", item.value, got, item.want)
		}
	}
}

func TestBindInvalidPort(t *testing.T) {
	s := &Server{}
	for _, port := range []int{-1, 70000} {
		_, err := s.Bind("127.0.0.1", port)
		var coded *ListenError
		if !errors.As(err, &coded) {
			t.Fatalf("端口 %d 应给 ListenError, 实际 %v", port, err)
		}
		if coded.Code != "ERR_SOCKET_BAD_PORT" {
			t.Errorf("端口 %d 的 code = %q", port, coded.Code)
		}
		if !strings.Contains(coded.Message, "不是 0–65535 的整数") {
			t.Errorf("端口 %d 的提示不可执行: %q", port, coded.Message)
		}
	}

	// PORT=0 是合法值（让系统挑端口），这里真起一个监听再关掉。
	listener, err := s.Bind("127.0.0.1", 0)
	if err != nil {
		t.Fatalf("绑定 0 端口失败: %v", err)
	}
	defer listener.Close()
	if _, ok := listener.Addr().(*net.TCPAddr); !ok {
		t.Errorf("监听地址类型不对: %v", listener.Addr())
	}
}

func TestDescribeListenError(t *testing.T) {
	if got := DescribeListenError(nil, 3000, "127.0.0.1"); got != "" {
		t.Errorf("nil 应给空串, 实际 %q", got)
	}

	coded := &ListenError{Code: "ERR_SOCKET_BAD_PORT", Message: "端口 -1 不是 0–65535 的整数（0 表示让系统随机分配）"}
	if got := DescribeListenError(coded, 3000, "127.0.0.1"); got != coded.Message {
		t.Errorf("ListenError 应原样回消息, 实际 %q", got)
	}

	inUse := &net.OpError{Op: "listen", Net: "tcp", Err: syscall.EADDRINUSE}
	hint := "（端口 3000 已被占用：换一个 PORT，或先停掉占用它的进程）"
	if got := DescribeListenError(inUse, 3000, "127.0.0.1"); !strings.HasSuffix(got, hint) {
		t.Errorf("EADDRINUSE 应追加占坑提示 %q, 实际 %q", hint, got)
	}

	plain := errors.New("boom")
	if got := DescribeListenError(plain, 3000, "127.0.0.1"); got != "boom" {
		t.Errorf("未知错误只回原文, 实际 %q", got)
	}
}

func TestInfoString(t *testing.T) {
	obj := jsjson.NewObj().
		SetString("store", "file").
		SetString("dir", `D:\tmp\tutti\data\sessions`).
		SetInt("count", 3)

	if got := infoString(obj, "store"); got != "file" {
		t.Errorf("store = %q", got)
	}
	// 关键口径：反斜杠要还原成单个，日志里才是能直接照抄的路径。
	if got := infoString(obj, "dir"); got != `D:\tmp\tutti\data\sessions` {
		t.Errorf("dir = %q, 反斜杠没解码", got)
	}
	if got := infoString(obj, "missing"); got != "" {
		t.Errorf("缺失键应给空串, 实际 %q", got)
	}
	if got := infoString(obj, "count"); got != "" {
		t.Errorf("非字符串应给空串, 实际 %q", got)
	}
	if got := infoString(nil, "store"); got != "" {
		t.Errorf("nil 节点应给空串, 实际 %q", got)
	}
}

func TestRequestPath(t *testing.T) {
	for _, item := range []struct {
		raw  string
		want string
		ok   bool
	}{
		{"/api/health", "/api/health", true},
		{"/api/health?x=1#frag", "/api/health", true},
		{"/a/b/../c", "/a/c", true},
		{"/a/./b", "/a/b", true},
		{"/a/.", "/a/", true}, // WHATWG 口径：点段吃掉但斜杠留下
		{"/a/..", "/", true},
		{"/..", "/", true},
		{"//evil", "/", true}, // 整条是 authority，Node 解成 "/"
		{"//evil/x", "/x", true},
		{`//evil\x`, "/x", true}, // 反斜杠同样截断 host，且按 WHATWG 归一为 /x
		{"//ho st/x", "", false},
		{"//ho\x01st/x", "", false},
		{`/a\b`, "/a/b", true},
		{"*", "*", true},
		{"http://x.com/a/b", "/a/b", true},
		{"http://x.com", "/", true},
		{"foo", "", false},
		{"/%2e%2e/x", "/%2e%2e/x", true}, // 路由不解码，编码的点段原样进静态判定
	} {
		req := &http.Request{Method: http.MethodGet, RequestURI: item.raw}
		got, ok := requestPath(req)
		if ok != item.ok || got != item.want {
			t.Errorf("requestPath(%q) = (%q, %v), 期望 (%q, %v)", item.raw, got, ok, item.want, item.ok)
		}
	}
}

func TestDecodeURIComponent(t *testing.T) {
	for _, item := range []struct {
		raw     string
		want    string
		wantErr bool
	}{
		{"plain", "plain", false},
		{"%41", "A", false},
		{"%zz", "", true},
		{"a%2", "", true},
		{"%", "", true},
		{"%u12", "", true},
		{"%u00ZZ", "", true},
		{"%u00e9", "é", false},
		{"%uD83D%uDE00", "😀", false},
		{"%uD83D", "\uFFFD", false},     // 孤立高代理项在 JS 字符串里就是 U+FFFD
		{"%uDC00", "\uFFFD", false},     // 孤立低代理项同理
		{"%uD83D%41", "\uFFFDA", false}, // 后随不是 %u 低代理，前项替换、后项照常解
	} {
		got, err := decodeURIComponent(item.raw)
		if item.wantErr {
			if err == nil {
				t.Errorf("decodeURIComponent(%q) 应报错, 实际 %q", item.raw, got)
			}
			continue
		}
		if err != nil || got != item.want {
			t.Errorf("decodeURIComponent(%q) = (%q, %v), 期望 %q", item.raw, got, err, item.want)
		}
	}
}

func TestDecodeRequestPathControlChars(t *testing.T) {
	// %00 是合法转义，Node 侧能让 fs.readFile 同步抛错打崩进程，这里一律 400。
	for _, raw := range []string{"/a%00b", "/a%1Fb", "/a%7fb", "/%zzx"} {
		if _, ok := decodeRequestPath(raw); ok {
			t.Errorf("decodeRequestPath(%q) 应判非法", raw)
		}
	}
	for _, raw := range []string{"/index.html", "/a b.png", "/中文.css"} {
		if got, ok := decodeRequestPath(raw); !ok || got != raw {
			t.Errorf("decodeRequestPath(%q) = (%q, %v), 期望原样通过", raw, got, ok)
		}
	}
}

func TestParsePort(t *testing.T) {
	for _, item := range []struct {
		raw  string
		want int
	}{
		{"", defaultPort},
		{"   ", defaultPort},
		{"8080", 8080},
		{"0", 0},
		{"65535", 65535},
		{"1e2", 100},
		{"3000.5", -1},
		{"-5", -1},
		{"65536", -1},
		{"abc", -1},
		{"inf", -1},
	} {
		if got := parsePort(item.raw); got != item.want {
			t.Errorf("parsePort(%q) = %d, 期望 %d", item.raw, got, item.want)
		}
	}
}

func TestLoadConfig(t *testing.T) {
	t.Run("默认值", func(t *testing.T) {
		cfg := LoadConfig(fakeLookup(nil))
		if cfg.Host != "127.0.0.1" || cfg.Port != defaultPort {
			t.Errorf("默认监听 = %s:%d", cfg.Host, cfg.Port)
		}
		if cfg.BodyIdleTimeout != 30*time.Second || cfg.RequestTimeout != 1800*time.Second {
			t.Errorf("默认体时限 = %v / %v", cfg.BodyIdleTimeout, cfg.RequestTimeout)
		}
		if cfg.KeepAliveTimeout != 65*time.Second || cfg.HeadersTimeout != 75*time.Second {
			t.Errorf("默认连接时限 = %v / %v", cfg.KeepAliveTimeout, cfg.HeadersTimeout)
		}
		// Go 版即「单文件形态」，免登录默认开。
		if !cfg.OpenLogin {
			t.Error("免登录默认应跟随 RunningAsExecutable 开启")
		}
		if cfg.TrustProxy {
			t.Error("默认不得采信 x-forwarded-for")
		}
	})

	t.Run("端口与主机", func(t *testing.T) {
		cfg := LoadConfig(fakeLookup(map[string]string{"PORT": "0"}))
		if cfg.Port != 0 {
			t.Errorf("PORT=0 → %d", cfg.Port)
		}
		cfg = LoadConfig(fakeLookup(map[string]string{"PORT": "abc"}))
		if cfg.Port != -1 {
			t.Errorf("非法端口要留 -1 让 Start 报错, 实际 %d", cfg.Port)
		}
		cfg = LoadConfig(fakeLookup(map[string]string{"HOST": ""}))
		if cfg.Host != "127.0.0.1" {
			t.Errorf("空 HOST 按没设处理, 实际 %q", cfg.Host)
		}
		cfg = LoadConfig(fakeLookup(map[string]string{"HOST": " 0.0.0.0 "}))
		if cfg.Host != " 0.0.0.0 " {
			t.Errorf("HOST 原样保留, 实际 %q", cfg.Host)
		}
	})

	t.Run("开关", func(t *testing.T) {
		if LoadConfig(fakeLookup(map[string]string{"TUTTI_OPEN_LOGIN": "0"})).OpenLogin {
			t.Error("TUTTI_OPEN_LOGIN=0 应关免登录")
		}
		if LoadConfig(fakeLookup(map[string]string{"TUTTI_OPEN_LOGIN": "ture"})).OpenLogin {
			t.Error("写错的值必须收口到关闭（登录保留）")
		}
		if !LoadConfig(fakeLookup(map[string]string{"TUTTI_TRUST_PROXY": "1"})).TrustProxy {
			t.Error("TUTTI_TRUST_PROXY=1 应采信转发头")
		}
		if LoadConfig(fakeLookup(map[string]string{"TUTTI_TRUST_PROXY": "maybe"})).TrustProxy {
			t.Error("认不出的开关按关处理")
		}
	})

	t.Run("时限钳制", func(t *testing.T) {
		// headers 必须 ≥ keepAlive+10s，写反了在这里兜住。
		cfg := LoadConfig(fakeLookup(map[string]string{"TUTTI_KEEP_ALIVE_TIMEOUT_MS": "120000"}))
		if cfg.HeadersTimeout != 130*time.Second {
			t.Errorf("headers 应被钳到 keepAlive+10s, 实际 %v", cfg.HeadersTimeout)
		}
		cfg = LoadConfig(fakeLookup(map[string]string{
			"TUTTI_HEADERS_TIMEOUT_MS": "1000", "TUTTI_KEEP_ALIVE_TIMEOUT_MS": "120000",
		}))
		if cfg.HeadersTimeout != 130*time.Second {
			t.Errorf("显式写小的 headers 同样要被钳住, 实际 %v", cfg.HeadersTimeout)
		}
		cfg = LoadConfig(fakeLookup(map[string]string{"TUTTI_REQUEST_TIMEOUT_SEC": "0"}))
		if cfg.RequestTimeout != 0 {
			t.Errorf("requestTimeout 允许显式 0, 实际 %v", cfg.RequestTimeout)
		}
		cfg = LoadConfig(fakeLookup(map[string]string{"TUTTI_BODY_TIMEOUT_MS": "0"}))
		if cfg.BodyIdleTimeout != 30*time.Second {
			t.Errorf("体空闲时限的 0 非法，应退回默认, 实际 %v", cfg.BodyIdleTimeout)
		}
		cfg = LoadConfig(fakeLookup(map[string]string{"TUTTI_BODY_TIMEOUT_MS": "500"}))
		if cfg.BodyIdleTimeout != 500*time.Millisecond {
			t.Errorf("TUTTI_BODY_TIMEOUT_MS=500 → %v", cfg.BodyIdleTimeout)
		}
		cfg = LoadConfig(fakeLookup(map[string]string{"TUTTI_REQUEST_TIMEOUT_SEC": "-3"}))
		if cfg.RequestTimeout != 1800*time.Second {
			t.Errorf("负时限应退回默认, 实际 %v", cfg.RequestTimeout)
		}
	})
}

func TestOpenLoginFrom(t *testing.T) {
	if !OpenLoginFrom(fakeLookup(nil)) {
		t.Error("单文件形态下 OpenLoginFrom 应默认开")
	}
	if OpenLoginFrom(fakeLookup(map[string]string{"TUTTI_OPEN_LOGIN": "0"})) {
		t.Error("TUTTI_OPEN_LOGIN=0 应关")
	}
}

func TestNormalizeAssetKey(t *testing.T) {
	for _, item := range []struct {
		key  string
		want string
	}{
		{"index.html", "index.html"},
		{`a\b.css`, "a/b.css"},
		{"", ""},
		{"/etc/passwd", ""},
		{"../server.ts", ""},
		{"a/../b", ""},
		{"a/..", ""},
		{"images/pic.png", "images/pic.png"},
	} {
		if got := normalizeAssetKey(item.key); got != item.want {
			t.Errorf("normalizeAssetKey(%q) = %q, 期望 %q", item.key, got, item.want)
		}
	}
}

func TestMatchesIfNoneMatch(t *testing.T) {
	etag := `"abc123"`
	for _, item := range []struct {
		header string
		etag   string
		want   bool
	}{
		{"", etag, false},
		{etag, etag, true},
		{"W/" + etag, etag, true},
		{etag, "W/" + etag, true},
		{`"x", ` + etag, etag, true},
		{" " + etag + " ", etag, true},
		{"*", etag, false},
		{`"other"`, etag, false},
	} {
		if got := matchesIfNoneMatch(item.header, item.etag); got != item.want {
			t.Errorf("matchesIfNoneMatch(%q, %q) = %v, 期望 %v", item.header, item.etag, got, item.want)
		}
	}
}

func TestQuizCount(t *testing.T) {
	for _, item := range []struct {
		raw  string
		want int
	}{
		{"25", 25},
		{"0", 20},
		{"", 20},
		{"null", 20},
		{`"3"`, 3},
		{`"2.7"`, 2},
		{"-5", 1},
		{"9999", 100},
		{"1e3", 100},
	} {
		if got := quizCount(json.RawMessage(item.raw)); got != item.want {
			t.Errorf("quizCount(%s) = %d, 期望 %d", item.raw, got, item.want)
		}
	}
}

func TestIsIntegerJS(t *testing.T) {
	for _, item := range []struct {
		value float64
		want  bool
	}{
		{2, true},
		{-7, true},
		{0, true},
		{2.5, false},
		{math.NaN(), false},
		{math.Inf(1), false},
	} {
		if got := isIntegerJS(item.value); got != item.want {
			t.Errorf("isIntegerJS(%v) = %v", item.value, got)
		}
	}
}

func TestStringArray(t *testing.T) {
	if items, ok := stringArray(json.RawMessage(`["a","b"]`)); !ok || len(items) != 2 || items[1] != "b" {
		t.Errorf(`stringArray(["a","b"]) = %v, %v`, items, ok)
	}
	if items, ok := stringArray(json.RawMessage(`[1]`)); !ok || items[0] != "1" {
		t.Errorf(`非字符串元素应按 String() 看待: %v, %v`, items, ok)
	}
	if items, ok := stringArray(json.RawMessage(`[]`)); !ok || len(items) != 0 {
		t.Errorf(`空数组也是数组: %v, %v`, items, ok)
	}
	if _, ok := stringArray(json.RawMessage(`{"a":1}`)); ok {
		t.Error("对象不是数组")
	}
	if _, ok := stringArray(json.RawMessage(``)); ok {
		t.Error("缺字段不是数组")
	}
}

func TestLogStartup(t *testing.T) {
	h := newHarness(t, closedConfig())
	addr := &net.TCPAddr{IP: net.ParseIP("127.0.0.1"), Port: 3999}

	// 不开窗口的最小路径：地址行、课程行、空行。
	h.server.LogStartup("127.0.0.1", addr, BootOptions{Open: ptrBool(false)})
	want := []string{
		"info 刷题助手网页版已启动: http://localhost:3999",
		"info 课程: 408-ac(357)  408-al(323)  408-nw(353)  408-os(480)  ai-cv(442)  ai-ml(486)  py(162)",
		"info ",
	}
	for i, line := range want {
		if i >= len(h.logger.lines) || h.logger.lines[i] != line {
			t.Fatalf("第 %d 行日志 = %q, 期望 %q（全部: %#v）", i+1,
				safeIndex(h.logger.lines, i), line, h.logger.lines)
		}
	}

	// 开窗成功：app 模式 + 隔离配置，且参数按 Chromium 口径拼装。
	var spawnBin string
	var spawnArgs []string
	h.logger.lines = nil
	h.server.LogStartup("127.0.0.1", addr, BootOptions{
		Open: ptrBool(true),
		OpenDeps: openwindow.Deps{
			Platform: "win32",
			Env:      fakeLookupString(map[string]string{"TUTTI_BROWSER_PATH": `C:\fake\msedge.exe`}),
			Exists:   func(path string) bool { return path == `C:\fake\msedge.exe` },
			Spawn: func(bin string, args []string) error {
				spawnBin, spawnArgs = bin, args
				return nil
			},
		},
	})
	if !h.logger.has("已打开应用窗口: msedge.exe（独立窗口，无地址栏，浏览器配置隔离）") {
		t.Fatalf("开窗成功日志不对: %#v", h.logger.lines)
	}
	if spawnBin != `C:\fake\msedge.exe` {
		t.Errorf("宿主 = %q", spawnBin)
	}
	if spawnArgs[0] != "--app=http://127.0.0.1:3999" || spawnArgs[1] != "--window-size=1240,860" {
		t.Errorf("宿主参数 = %#v", spawnArgs)
	}
	if !strings.HasPrefix(spawnArgs[len(spawnArgs)-1], "--user-data-dir=") {
		t.Errorf("应带隔离配置目录: %#v", spawnArgs)
	}

	// 起进程失败：只多一行提示，绝不影响服务启动日志的其余部分。
	h.logger.lines = nil
	h.server.LogStartup("127.0.0.1", addr, BootOptions{
		Open: ptrBool(true),
		OpenDeps: openwindow.Deps{
			Platform: "win32",
			Env:      fakeLookupString(map[string]string{"TUTTI_BROWSER_PATH": `C:\fake\chrome.exe`}),
			Exists:   func(string) bool { return true },
			Spawn:    func(string, []string) error { return errors.New("boom") },
		},
	})
	if !h.logger.has("没打开窗口：启动浏览器失败：boom。请用浏览器访问 http://localhost:3999") {
		t.Fatalf("开窗失败日志不对: %#v", h.logger.lines)
	}
}

func TestLogDeploymentDiagnosticsClosedMode(t *testing.T) {
	h := newHarness(t, closedConfig())
	h.server.LogDeploymentDiagnostics("127.0.0.1")

	lines := h.logger.lines
	// go test 不带 ldflags，Version=dev、BuildTime 空，这行不该出现。
	if h.logger.has("运行形态") {
		t.Errorf("开发构建不该报运行形态行: %#v", lines)
	}
	if !h.logger.has("运行数据目录: " + h.authSvc.DataDir() + "（第 1 次启动，首次 1970-01-01T00:00:00.000Z）") {
		t.Errorf("数据目录行不对: %#v", lines)
	}
	if !h.logger.has("会话存储: 进程内存，重启即全员掉线（TUTTI_SESSION_STORE=file 可改为落盘）") {
		t.Errorf("会话存储行不对: %#v", lines)
	}
	if !h.logger.has("登录校验: 已启用（需要 " + assets.AccountsCLI + " 生成的账号口令）") {
		t.Errorf("登录校验行不对: %#v", lines)
	}
	if !h.logger.has("登录限流: 只认连接来源 IP") {
		t.Errorf("限流行不对: %#v", lines)
	}
	if !h.logger.has("[部署提示:memory-session]") || !h.logger.has("[部署提示:quiz-single-instance]") {
		t.Errorf("内存会话应给两条部署提示: %#v", lines)
	}
	if h.logger.has("[安全告警]") || h.logger.has("[安全阻断]") {
		t.Errorf("空账号表不该有安全行: %#v", lines)
	}
	if strings.Contains(lines[len(lines)-1], "已关闭") {
		t.Error("关闭模式不该出现免登录说明行")
	}
}

func TestLogDeploymentDiagnosticsOpenAndProxy(t *testing.T) {
	t.Run("免登录本机", func(t *testing.T) {
		h := newHarness(t, openConfig())
		h.server.LogDeploymentDiagnostics("127.0.0.1")
		if !h.logger.has("登录校验: 已关闭（本机浏览器打开即用") {
			t.Fatalf("免登录说明缺失: %#v", h.logger.lines)
		}
		if h.logger.has("[安全告警] 当前监听") {
			t.Error("回环地址不该报警")
		}
		// 免登录时账号表检查整段跳过。
		if h.logger.has("[配置错误]") || h.logger.has("[安全阻断]") {
			t.Errorf("免登录模式不该做账号表检查: %#v", h.logger.lines)
		}
	})

	t.Run("免登录绑公网", func(t *testing.T) {
		h := newHarness(t, openConfig())
		h.server.LogDeploymentDiagnostics("0.0.0.0")
		if !h.logger.has("[安全告警] 当前监听 0.0.0.0") {
			t.Fatalf("非回环 + 免登录必须报警: %#v", h.logger.lines)
		}
		if !h.logger.has("只想自己用就设 HOST=127.0.0.1") {
			t.Errorf("报警要给出路: %#v", h.logger.lines)
		}
	})

	t.Run("采信转发头", func(t *testing.T) {
		cfg := closedConfig()
		cfg.TrustProxy = true
		h := newHarness(t, cfg)
		h.server.LogDeploymentDiagnostics("127.0.0.1")
		if !h.logger.has("登录限流: 采信 x-forwarded-for") {
			t.Errorf("trustProxy 开关应在限流行里点名: %#v", h.logger.lines)
		}
	})
}

func TestLogDeploymentDiagnosticsAccountHealth(t *testing.T) {
	t.Run("坏记录与默认口令并存的顺序", func(t *testing.T) {
		h := newHarness(t, closedConfig())
		err := h.authSvc.WriteAccounts([]*auth.User{
			auth.NewUserRecord("ghost", "user"),
			makeUser("legacy", auth.LeakedPasswords()[0], "user", nil),
		})
		if err != nil {
			t.Fatalf("写入账号表失败: %v", err)
		}
		h.server.LogDeploymentDiagnostics("127.0.0.1")

		brokenAt, blockAt := -1, -1
		for i, line := range h.logger.lines {
			if strings.Contains(line, "[配置错误]") && brokenAt < 0 {
				brokenAt = i
			}
			if strings.Contains(line, "[安全阻断]") && blockAt < 0 {
				blockAt = i
			}
		}
		if brokenAt < 0 || blockAt < 0 || brokenAt > blockAt {
			t.Fatalf("应先点名坏记录再报安全阻断: %#v", h.logger.lines)
		}
		if !h.logger.has("无法登录：ghost") || !h.logger.has("已停用：legacy") {
			t.Errorf("两条点名都要带上账号名: %#v", h.logger.lines)
		}
		if !h.logger.has("已吊销它们已有的会话：0 个。") {
			t.Errorf("阻断行要交代吊销数: %#v", h.logger.lines)
		}
	})

	t.Run("放行泄露口令", func(t *testing.T) {
		t.Setenv("TUTTI_ALLOW_LEAKED_PASSWORDS", "1")
		h := newHarness(t, closedConfig())
		err := h.authSvc.WriteAccounts([]*auth.User{
			makeUser("legacy", auth.LeakedPasswords()[1], "user", nil),
		})
		if err != nil {
			t.Fatalf("写入账号表失败: %v", err)
		}
		h.server.LogDeploymentDiagnostics("127.0.0.1")
		if !h.logger.has("[安全告警] 以下账号仍在使用已公开的默认密码：legacy") {
			t.Fatalf("放行也要报警: %#v", h.logger.lines)
		}
		if !h.logger.has("已用 TUTTI_ALLOW_LEAKED_PASSWORDS=1 放行登录") {
			t.Errorf("放行提示缺失: %#v", h.logger.lines)
		}
		if h.logger.has("[安全阻断]") {
			t.Errorf("放行时不该走阻断路径: %#v", h.logger.lines)
		}
	})
}

func TestStdoutIsTTYMatchesMode(t *testing.T) {
	// 只做「不 panic 且与 os.Stdout 属性一致」的冒烟：go test 下 stdout 通常不是字符设备。
	info, err := os.Stdout.Stat()
	want := err == nil && info.Mode()&os.ModeCharDevice != 0
	if got := StdoutIsTTY(); got != want {
		t.Errorf("StdoutIsTTY() = %v, 与 Stat 口径不一致", got)
	}
}

func ptrBool(value bool) *bool { return &value }

func safeIndex(lines []string, i int) string {
	if i < len(lines) {
		return lines[i]
	}
	return "<缺行>"
}

func fakeLookupString(values map[string]string) func(string) (string, bool) {
	return func(key string) (string, bool) {
		value, ok := values[key]
		return value, ok
	}
}
