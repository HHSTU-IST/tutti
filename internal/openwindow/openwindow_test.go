package openwindow

import (
	"errors"
	"path/filepath"
	"strings"
	"testing"
)

// 这一层的铁律是「任何失败都不许影响服务启动」，所以断言重点是判定表与参数拼装，
// 而不是真去起进程：Spawn / Exists / Env 全部注入。

func lookupOf(values map[string]string) Lookup {
	return func(key string) (string, bool) {
		value, ok := values[key]
		return value, ok
	}
}

func TestAppHostCandidates(t *testing.T) {
	env := lookupOf(map[string]string{
		"LOCALAPPDATA":      `C:\Users\u\AppData\Local`,
		"APPDATA":           `C:\Users\u\AppData\Roaming`,
		"PROGRAMFILES(X86)": `D:\PFX86`,
		"ProgramFiles":      `D:\PF`,
	})
	win := AppHostCandidates("win32", env)
	if len(win) != 16 {
		t.Fatalf("四个目录变量齐备时应有 16 个候选, 实际 %d: %#v", len(win), win)
	}
	// Edge 排第一：Win10/11 自带，命中率最高。
	if win[0] != `D:\PF\Microsoft\Edge\Application\msedge.exe` {
		t.Errorf("首选宿主 = %q", win[0])
	}
	for _, want := range []string{
		`C:\Users\u\AppData\Local\Microsoft\Edge\Application\msedge.exe`,
		`D:\PFX86\Tencent\QQBrowser\QQBrowser.exe`,
		`C:\Users\u\AppData\Roaming\360se6\Application\360se.exe`,
	} {
		if !contains(win, want) {
			t.Errorf("候选表缺少 %q", want)
		}
	}

	// 目录变量取不到（系统账户下没有 LOCALAPPDATA/APPDATA）时整条候选消失，绝不产出相对路径。
	bare := AppHostCandidates("win32", lookupOf(map[string]string{"ProgramFiles": `D:\PF`}))
	if len(bare) != 8 {
		t.Fatalf("用户目录缺失时应只剩 ProgramFiles 两列共 8 条, 实际 %d: %#v", len(bare), bare)
	}
	for _, candidate := range bare {
		if !strings.HasPrefix(candidate, `D:\PF\`) && !strings.HasPrefix(candidate, `C:\Program Files (x86)\`) {
			t.Errorf("候选必须是绝对路径且来自已知目录: %q", candidate)
		}
		if strings.Contains(candidate, `AppData`) {
			t.Errorf("用户目录取不到时不该出现 %q", candidate)
		}
	}

	darwin := AppHostCandidates("darwin", nil)
	if len(darwin) != 4 || darwin[0] != "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" {
		t.Errorf("macOS 候选不对: %#v", darwin)
	}

	// 未知平台一律按 linux 处理；显式 linux 与 freebsd 必须同表。
	linux := AppHostCandidates("linux", nil)
	if len(linux) != 8 || linux[0] != "/usr/bin/google-chrome-stable" {
		t.Errorf("Linux 候选不对: %#v", linux)
	}
	if strings.Join(AppHostCandidates("freebsd", nil), "|") != strings.Join(linux, "|") {
		t.Error("未知平台应回落到 Linux 候选表")
	}
}

func TestFindAppHost(t *testing.T) {
	pick := AppHostCandidates("darwin", nil)[1]
	got := FindAppHost(Deps{
		Platform: "darwin",
		Exists:   func(path string) bool { return path == pick },
	})
	if got != pick {
		t.Errorf("应取第一个存在的宿主 %q, 实际 %q", pick, got)
	}

	if got := FindAppHost(Deps{Platform: "darwin", Exists: func(string) bool { return false }}); got != "" {
		t.Errorf("全不存在应给空串, 实际 %q", got)
	}
}

func TestResolveProfileDir(t *testing.T) {
	joined := filepath.Join("/data", ProfileSubdir)
	for _, item := range []struct {
		name    string
		env     map[string]string
		dataDir string
		want    string
	}{
		{"默认隔离到数据目录", nil, "/data", joined},
		{"值两侧空白要裁掉", map[string]string{"TUTTI_BROWSER_PROFILE_DIR": "  /custom  "}, "/data", "/custom"},
		{"写 browser 退回共享配置", map[string]string{"TUTTI_BROWSER_PROFILE_DIR": "browser"}, "/data", ""},
		{"大小写不敏感", map[string]string{"TUTTI_BROWSER_PROFILE_DIR": "OFF"}, "/data", ""},
		{"reuse 也算退回", map[string]string{"TUTTI_BROWSER_PROFILE_DIR": "Reuse"}, "/data", ""},
		{"空值当没设", map[string]string{"TUTTI_BROWSER_PROFILE_DIR": "  "}, "/data", joined},
		{"数据目录取不到不隔离", nil, "", ""},
	} {
		if got := ResolveProfileDir(lookupOf(item.env), item.dataDir); got != item.want {
			t.Errorf("%s: ResolveProfileDir = %q, 期望 %q", item.name, got, item.want)
		}
	}
}

func TestReplaceFirstX(t *testing.T) {
	for _, item := range []struct{ raw, want string }{
		{"1240x860", "1240,860"},
		{"1240X860", "1240,860"},
		{"800", "800"},
		{"1x2x3", "1,2x3"}, // 只换第一个，与 JS replace(/x/i) 一致
		{"", ""},
	} {
		if got := replaceFirstX(item.raw); got != item.want {
			t.Errorf("replaceFirstX(%q) = %q, 期望 %q", item.raw, got, item.want)
		}
	}
}

func TestBuildAppArgs(t *testing.T) {
	const url = "http://127.0.0.1:3000"

	args := BuildAppArgs(url, lookupOf(nil), "")
	want := []string{"--app=" + url, "--window-size=1240,860", "--no-first-run", "--no-default-browser-check"}
	if strings.Join(args, "|") != strings.Join(want, "|") {
		t.Errorf("默认参数 = %#v, 期望 %#v", args, want)
	}

	args = BuildAppArgs(url, lookupOf(map[string]string{"TUTTI_WINDOW_SIZE": "1000X700"}), "/data")
	if args[1] != "--window-size=1000,700" {
		t.Errorf("尺寸覆盖未生效: %#v", args)
	}
	if last := args[len(args)-1]; last != "--user-data-dir="+filepath.Join("/data", ProfileSubdir) {
		t.Errorf("应追加隔离配置目录, 实际 %q", last)
	}

	// 退回共享配置时不带 user-data-dir，长度回到 4。
	args = BuildAppArgs(url, lookupOf(map[string]string{"TUTTI_BROWSER_PROFILE_DIR": "browser"}), "/data")
	if len(args) != 4 {
		t.Errorf("共享配置下不该有第 5 个参数: %#v", args)
	}
}

func TestFallbackLauncher(t *testing.T) {
	const url = "http://127.0.0.1:3000"

	bin, args, ok := FallbackLauncher("win32", url, lookupOf(map[string]string{"ComSpec": `D:\cmd.exe`}), nil)
	if !ok || bin != `D:\cmd.exe` || strings.Join(args, "|") != "/c|start||"+url {
		t.Errorf("Windows 退路 = %q %#v %v", bin, args, ok)
	}
	// ComSpec 取不到时的默认值也必须是 cmd.exe 全路径。
	bin, _, _ = FallbackLauncher("win32", url, lookupOf(nil), nil)
	if bin != `C:\Windows\System32\cmd.exe` {
		t.Errorf("cmd.exe 兜底 = %q", bin)
	}

	bin, args, ok = FallbackLauncher("darwin", url, nil, nil)
	if !ok || bin != "/usr/bin/open" || args[0] != url {
		t.Errorf("macOS 退路 = %q %#v %v", bin, args, ok)
	}

	bin, _, ok = FallbackLauncher("linux", url, nil, func(p string) bool { return p == "/bin/xdg-open" })
	if !ok || bin != "xdg-open" {
		t.Errorf("xdg-open 在 /bin 也应命中: %q %v", bin, ok)
	}
	_, _, ok = FallbackLauncher("linux", url, nil, func(string) bool { return false })
	if ok {
		t.Error("没有 xdg-open 时必须承认没有退路")
	}
}

func TestResolveOpenChoice(t *testing.T) {
	yes, no := true, false
	for _, item := range []struct {
		name     string
		open     *bool
		env      map[string]string
		exec, tt bool
		want     bool
	}{
		{"显式开压过一切", &yes, map[string]string{"TUTTI_OPEN": "0"}, false, false, true},
		{"显式关压过一切", &no, map[string]string{"TUTTI_OPEN": "1"}, true, true, false},
		{"环境变量开", nil, map[string]string{"TUTTI_OPEN": "1"}, false, false, true},
		{"环境变量关", nil, map[string]string{"TUTTI_OPEN": "no"}, true, true, false},
		{"空值也是显式关", nil, map[string]string{"TUTTI_OPEN": ""}, true, true, false},
		{"认不出的值回默认", nil, map[string]string{"TUTTI_OPEN": "maybe"}, true, true, true},
		{"默认要同时是二进制与终端", nil, nil, true, false, false},
		{"默认可开", nil, nil, true, true, true},
	} {
		if got := ResolveOpenChoice(item.open, lookupOf(item.env), item.exec, item.tt); got != item.want {
			t.Errorf("%s: ResolveOpenChoice = %v, 期望 %v", item.name, got, item.want)
		}
	}
}

func TestLoopbackURL(t *testing.T) {
	for _, item := range []struct {
		host string
		want string
	}{
		{"", "http://127.0.0.1:8080"},
		{"0.0.0.0", "http://127.0.0.1:8080"},
		{"::", "http://127.0.0.1:8080"},
		{"*", "http://127.0.0.1:8080"},
		{"localhost", "http://127.0.0.1:8080"},
		{"::1", "http://127.0.0.1:8080"},
		{"192.168.0.9", "http://192.168.0.9:8080"},
	} {
		if got := LoopbackURL(item.host, 8080); got != item.want {
			t.Errorf("LoopbackURL(%q) = %q, 期望 %q", item.host, got, item.want)
		}
	}
}

func TestBaseName(t *testing.T) {
	for _, item := range []struct{ path, want string }{
		{`C:\Program Files\msedge.exe`, "msedge.exe"},
		{"/usr/bin/chromium", "chromium"},
		{"xdg-open", "xdg-open"},
	} {
		if got := baseName(item.path); got != item.want {
			t.Errorf("baseName(%q) = %q, 期望 %q", item.path, got, item.want)
		}
	}
}

func TestOpen(t *testing.T) {
	const url = "http://127.0.0.1:3000"

	if got := Open("", Deps{}); got.OK || got.Mode != "none" || got.Detail != "没有可用的访问地址" {
		t.Errorf("空 URL = %#v", got)
	}

	t.Run("app 宿主走通", func(t *testing.T) {
		var bin string
		var args []string
		got := Open(url, Deps{
			Platform: "win32",
			Env:      lookupOf(map[string]string{"TUTTI_BROWSER_PATH": `C:\fake\chrome.exe`}),
			Exists:   func(p string) bool { return p == `C:\fake\chrome.exe` },
			Spawn:    func(b string, a []string) error { bin, args = b, a; return nil },
			DataDir:  "/data",
		})
		if !got.OK || got.Mode != "app" || got.Detail != "chrome.exe" || !got.Isolated {
			t.Fatalf("结果 = %#v", got)
		}
		if bin != `C:\fake\chrome.exe` || args[0] != "--app="+url {
			t.Errorf("spawn = %q %#v", bin, args)
		}
	})

	t.Run("数据目录取不到则不算隔离", func(t *testing.T) {
		got := Open(url, Deps{
			Platform: "win32",
			Env:      lookupOf(map[string]string{"TUTTI_BROWSER_PATH": `C:\fake\chrome.exe`}),
			Exists:   func(string) bool { return true },
			Spawn:    func(string, []string) error { return nil },
		})
		if !got.OK || got.Isolated {
			t.Errorf("结果 = %#v", got)
		}
	})

	t.Run("退回系统默认浏览器", func(t *testing.T) {
		var bin string
		var args []string
		got := Open(url, Deps{
			Platform: "linux",
			Exists:   func(p string) bool { return p == "/usr/bin/xdg-open" },
			Spawn:    func(b string, a []string) error { bin, args = b, a; return nil },
			DataDir:  "/data",
		})
		if !got.OK || got.Mode != "browser" || got.Isolated {
			t.Fatalf("结果 = %#v", got)
		}
		if bin != "xdg-open" || args[0] != url {
			t.Errorf("spawn = %q %#v", bin, args)
		}
	})

	t.Run("一个宿主都没有", func(t *testing.T) {
		got := Open(url, Deps{Platform: "linux", Exists: func(string) bool { return false }})
		if got.OK || got.Mode != "none" || !strings.Contains(got.Detail, "本机没有可用的浏览器宿主") {
			t.Errorf("结果 = %#v", got)
		}
	})

	t.Run("TUTTI_BROWSER_PATH 指向不存在的文件", func(t *testing.T) {
		got := Open(url, Deps{
			Platform: "win32",
			Env:      lookupOf(map[string]string{"TUTTI_BROWSER_PATH": `C:\no\pe.exe`}),
			Exists:   func(string) bool { return false },
		})
		if got.OK || got.Mode != "none" ||
			got.Detail != `TUTTI_BROWSER_PATH 指向的文件不存在：C:\no\pe.exe` {
			t.Errorf("结果 = %#v", got)
		}
	})

	t.Run("spawn 失败要带上根因", func(t *testing.T) {
		got := Open(url, Deps{
			Platform: "win32",
			Env:      lookupOf(map[string]string{"TUTTI_BROWSER_PATH": `C:\fake\chrome.exe`}),
			Exists:   func(string) bool { return true },
			Spawn:    func(string, []string) error { return errors.New("boom") },
		})
		if got.OK || got.Mode != "app" || got.Detail != "启动浏览器失败：boom" {
			t.Errorf("结果 = %#v", got)
		}
	})

	t.Run("指向 .bat 包装脚本要点名", func(t *testing.T) {
		got := Open(url, Deps{
			Platform: "win32",
			Env:      lookupOf(map[string]string{"TUTTI_BROWSER_PATH": `C:\fake\wrap.BAT`}),
			Exists:   func(string) bool { return true },
			Spawn:    func(string, []string) error { return errors.New(" EINVAL") },
		})
		if !strings.HasSuffix(got.Detail, "（请指向浏览器本体，.bat/.cmd 包装脚本不能直接启动）") {
			t.Errorf("缺少 .bat 提示: %#v", got)
		}
	})
}

func contains(items []string, want string) bool {
	for _, item := range items {
		if item == want {
			return true
		}
	}
	return false
}
