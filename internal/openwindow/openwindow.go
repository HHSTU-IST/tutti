// Package openwindow 是 web/open-window.ts 的 Go 版：用系统里已有的浏览器当窗口宿主。
//
// 为什么不嵌一个窗口库：桌面版要的是「一个 exe 拷走就能用」。带 webview/Electron 等于把
// 交付物变成一整个目录，还得给三平台 CI 加原生工具链。而 Edge / Chrome 的 `--app=<url>`
// 能开出没有地址栏、没有标签页的独立窗口，视觉上就是原生应用，只用到进程启动。
//
// 一条铁律照抄 Node：这一层的任何失败都不许影响服务启动。用户机器上可能只有 Firefox，
// 也可能干脆没装 Chrome；起不来窗口就多说一行提示，网址照样能自己复制。
package openwindow

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"

	"github.com/HHSTU-IST/tutti/internal/envflag"
	"github.com/HHSTU-IST/tutti/internal/jsstr"
)

// Lookup 是环境变量读取入口，与 httpapi.Lookup 同签名，测试注入一张表即可。
type Lookup = func(key string) (string, bool)

const (
	// DefaultWindowSize 是独立窗口默认尺寸：太小挤压题面里的代码块，太大在 1080p 笔记本上被任务栏切掉。
	DefaultWindowSize = "1240x860"
	// ProfileSubdir 是浏览器配置的默认落点，挂在运行数据目录下（和会话同一处，好找也好清）。
	ProfileSubdir = "browser-profile"
)

// reuseBrowserValues：显式写这几个值才回去用浏览器自己的配置。默认隔离，理由见 ResolveProfileDir。
var reuseBrowserValues = map[string]bool{
	"browser": true, "default": true, "shared": true, "reuse": true, "none": true, "off": true,
}

// Deps 是一次开窗口的全部外部依赖，测试把 Exists 与 Spawn 换成假的即可，不会真起浏览器。
type Deps struct {
	Platform string
	Env      Lookup
	Exists   func(path string) bool
	Spawn    func(bin string, args []string) error
	// DataDir 决定隔离配置落点；空串表示取不到数据目录，退回浏览器自身配置。
	DataDir string
}

// Result 是开窗口的结果：mode 取 "app" / "browser" / "none"。
type Result struct {
	OK     bool
	Mode   string
	Detail string
	// Isolated 只在 app 宿主这条路为真：退回系统默认浏览器（可能是 Firefox）时不认这些参数。
	Isolated bool
}

// envString 读一个环境变量，取不到给空串。
func envString(lookup Lookup, key string) string {
	if lookup == nil {
		return ""
	}
	value, _ := lookup(key)
	return value
}

func envValue(lookup Lookup, key string) (string, bool) {
	if lookup == nil {
		return "", false
	}
	return lookup(key)
}

func or(value, fallback string) string {
	if value == "" {
		return fallback
	}
	return value
}

// platformName 把 Go 的平台名换成 Node 那三个写法，候选表按它分支。
func platformName(platform string) string {
	switch platform {
	case "win32", "darwin":
		return platform
	default:
		return "linux"
	}
}

// winJoin 显式用反斜杠拼 Windows 路径：filepath.Join 的分隔符取决于编译目标，
// 交叉编译出的 Linux 版会把 `C:\Program Files` 拼成两边都不是的串。
// 根目录取不到（例如服务在系统账户下跑，没有 LOCALAPPDATA）时不产出候选，
// 否则拼出相对路径会去当前工作目录找浏览器。
func winJoin(root string, parts ...string) string {
	if root == "" {
		return ""
	}
	return strings.Join(append([]string{root}, parts...), `\`)
}

// baseName 取文件名，两种分隔符都认：POSIX 的 filepath.Base 不认反斜杠，
// 会把整条 `C:\...\msedge.exe` 当文件名打给用户。
func baseName(target string) string {
	parts := strings.Split(strings.ReplaceAll(target, `\`, "/"), "/")
	return or(parts[len(parts)-1], target)
}

// AppHostCandidates 列出各平台「能当 app 宿主」的可执行文件位置。只列绝对路径，不做 PATH 查找：
// 分发给别人用的机器上 `chrome` 通常不在 PATH 里，但一定在这些安装位置。
//
// Windows 一栏特意带上 360 / QQ / 搜狗 / CentBrowser 这些国产壳：它们都是 Chromium 内核、
// 认 `--app`，而学员机器上装它们的概率明显高于原版 Chrome。顺序即优先级——Edge 最先，
// Win10/11 自带，命中率最高。
func AppHostCandidates(platform string, lookup Lookup) []string {
	switch platformName(platform) {
	case "win32":
		localAppData := envString(lookup, "LOCALAPPDATA")
		roaming := envString(lookup, "APPDATA")
		programFilesX86 := or(envString(lookup, "PROGRAMFILES(X86)"), `C:\Program Files (x86)`)
		programFiles := or(envString(lookup, "ProgramFiles"), `C:\Program Files`)

		candidates := []string{
			winJoin(programFiles, "Microsoft", "Edge", "Application", "msedge.exe"),
			winJoin(programFilesX86, "Microsoft", "Edge", "Application", "msedge.exe"),
			winJoin(localAppData, "Microsoft", "Edge", "Application", "msedge.exe"),
			winJoin(programFiles, "Google", "Chrome", "Application", "chrome.exe"),
			winJoin(programFilesX86, "Google", "Chrome", "Application", "chrome.exe"),
			winJoin(localAppData, "Google", "Chrome", "Application", "chrome.exe"),
			winJoin(programFilesX86, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
			winJoin(programFilesX86, "Chrome", "Application", "chrome.exe"),
			winJoin(localAppData, "CentBrowser", "Application", "chrome.exe"),
			winJoin(localAppData, "360ChromeX", "Chrome", "Application", "360ChromeX.exe"),
			winJoin(roaming, "360se6", "Application", "360se.exe"),
			winJoin(programFilesX86, "360", "360se6", "Application", "360se.exe"),
			winJoin(programFilesX86, "Tencent", "QQBrowser", "QQBrowser.exe"),
			winJoin(roaming, "SogouExplorer", "SogouExplorer", "SogouExplorer.exe"),
			winJoin(localAppData, "Programs", "Opera", "opera.exe"),
			winJoin(localAppData, "Vivaldi", "Application", "vivaldi.exe"),
		}
		return keepNonEmpty(candidates)
	case "darwin":
		return []string{
			"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
			"/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
			"/Applications/Chromium.app/Contents/MacOS/Chromium",
			"/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
		}
	default:
		return []string{
			"/usr/bin/google-chrome-stable",
			"/usr/bin/google-chrome",
			"/usr/bin/microsoft-edge",
			"/usr/bin/microsoft-edge-stable",
			"/usr/bin/brave-browser",
			"/usr/bin/chromium",
			"/usr/bin/chromium-browser",
			"/snap/bin/chromium",
		}
	}
}

func keepNonEmpty(items []string) []string {
	kept := make([]string, 0, len(items))
	for _, item := range items {
		if item != "" {
			kept = append(kept, item)
		}
	}
	return kept
}

// FindAppHost 取第一个真实存在的宿主；一个都没有返回空串。
func FindAppHost(deps Deps) string {
	exists := deps.Exists
	if exists == nil {
		exists = fileExists
	}
	for _, candidate := range AppHostCandidates(deps.Platform, deps.Env) {
		if exists(candidate) {
			return candidate
		}
	}
	return ""
}

func fileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

// ResolveProfileDir 默认给这个窗口单开一份浏览器配置，不碰用户自己浏览器里的数据。
//
// 复用现有配置的代价是实的：`--app` 窗口与用户日常那个浏览器实例共用 user-data-dir 时，
// Chromium 把它当成同一个浏览器的又一个标签页进程，已开着浏览器时新窗口经常起不来或退化成
// 在现有窗口里开标签；学员机房里那是别人的电脑，程序不该读写人家的账号、扩展与历史；
// 而隔离目录出问题时删掉即可复位。需要退回旧行为时显式写 TUTTI_BROWSER_PROFILE_DIR=browser。
func ResolveProfileDir(lookup Lookup, dataDir string) string {
	raw := jsstr.Trim(envString(lookup, "TUTTI_BROWSER_PROFILE_DIR"))
	if raw != "" {
		if reuseBrowserValues[jsstr.Lower(raw)] {
			return ""
		}
		return raw
	}
	// 数据目录取不到（异常环境）时不隔离，退回浏览器自身配置，至少窗口能开出来。
	if dataDir == "" {
		return ""
	}
	return filepath.Join(dataDir, ProfileSubdir)
}

// BuildAppArgs 组装宿主参数。`--no-first-run` / `--no-default-browser-check` 是给隔离配置兜底的：
// 新 profile 首次启动时 Edge/Chrome 会插一个「欢迎使用 / 设为默认浏览器」的引导窗口，
// 把 app 窗口盖在后面，现场看起来就像「双击没反应」。这两个参数在已有配置上是空操作。
func BuildAppArgs(url string, lookup Lookup, dataDir string) []string {
	size := replaceFirstX(or(envString(lookup, "TUTTI_WINDOW_SIZE"), DefaultWindowSize))
	args := []string{
		"--app=" + url,
		"--window-size=" + size,
		"--no-first-run",
		"--no-default-browser-check",
	}
	if profileDir := ResolveProfileDir(lookup, dataDir); profileDir != "" {
		args = append(args, "--user-data-dir="+profileDir)
	}
	return args
}

// replaceFirstX 对应 JS 的 `String(size).replace(/x/i, ",")`：只换第一个 x（大小写都算），
// 后面的 `1240x860` 变 `1240,860` 才是 Chromium 认的写法。
func replaceFirstX(size string) string {
	for index := 0; index < len(size); index++ {
		if size[index] == 'x' || size[index] == 'X' {
			return size[:index] + "," + size[index+1:]
		}
	}
	return size
}

// FallbackLauncher 是找不到 Chromium 系内核时的退路。Windows 上不能用 shell 的 start 语法糖——
// `start` 是 cmd 的内建命令，spawn 不出它，必须显式跑 cmd.exe；且第一个引号参数是「窗口标题」
// 占位，漏掉会把 URL 当成标题而什么都不打开。
func FallbackLauncher(platform, url string, lookup Lookup, exists func(string) bool) (string, []string, bool) {
	if exists == nil {
		exists = fileExists
	}
	switch platformName(platform) {
	case "win32":
		return or(envString(lookup, "ComSpec"), `C:\Windows\System32\cmd.exe`),
			[]string{"/c", "start", "", url}, true
	case "darwin":
		return "/usr/bin/open", []string{url}, true
	default:
		if exists("/usr/bin/xdg-open") || exists("/bin/xdg-open") {
			return "xdg-open", []string{url}, true
		}
		return "", nil, false
	}
}

// ResolveOpenChoice 判定到底开不开窗口。优先级：显式 --open / --no-open > TUTTI_OPEN > 默认值。
// 默认值是「单文件二进制 且 stdout 是终端」才开：双击 exe 的人要的就是一个窗口；
// 而 CI、nohup、容器里的 stdout 是管道，不满足条件——否则 Release 冒烟会在 runner 上
// 弹出真浏览器，服务器部署也会莫名多出个进程。
func ResolveOpenChoice(open *bool, lookup Lookup, isExecutable, isTTY bool) bool {
	if open != nil {
		return *open
	}
	if raw, ok := envValue(lookup, "TUTTI_OPEN"); ok {
		if flag, known := envflag.Parse(raw); known {
			return flag
		}
	}
	return isExecutable && isTTY
}

// LoopbackURL 是浏览器里访问的地址：绑 0.0.0.0 时不能用 localhost——现代 Windows 上
// localhost 会先解析成 ::1，而服务只监听 IPv4，窗口会直接白屏；这里统一换成 127.0.0.1。
func LoopbackURL(host string, port int) string {
	target := host
	switch host {
	case "", "0.0.0.0", "::", "0::0", "*", "localhost", "::1":
		target = "127.0.0.1"
	}
	return "http://" + target + ":" + strconv.Itoa(port)
}

// Open 开窗口。url 为空按「没有可用的访问地址」处理——这条铁律的另一面是：调用方拿到
// 任何失败都只多打一行提示，绝不因此停服务。
func Open(url string, deps Deps) Result {
	if url == "" {
		return Result{Mode: "none", Detail: "没有可用的访问地址"}
	}

	platform := or(deps.Platform, runtime.GOOS)
	if platform != "win32" && platform != "darwin" {
		platform = "linux"
	}
	exists := deps.Exists
	if exists == nil {
		exists = fileExists
	}
	spawn := deps.Spawn
	if spawn == nil {
		spawn = detachStart
	}

	// 逃生通道：绿色版/便携版浏览器、或开发机这种根本没注册安装位置的情况，
	// 直接指到可执行文件即可，不必让用户为了一个窗口去装软件。
	override := envString(deps.Env, "TUTTI_BROWSER_PATH")
	appHost := ""
	if override != "" {
		if !exists(override) {
			return Result{Mode: "none", Detail: "TUTTI_BROWSER_PATH 指向的文件不存在：" + override}
		}
		appHost = override
	} else {
		appHost = FindAppHost(Deps{Platform: platform, Env: deps.Env, Exists: exists})
	}

	bin := appHost
	args := BuildAppArgs(url, deps.Env, deps.DataDir)
	mode := "app"
	if bin == "" {
		fallbackBin, fallbackArgs, ok := FallbackLauncher(platform, url, deps.Env, exists)
		if !ok {
			return Result{Mode: "none", Detail: "本机没有可用的浏览器宿主（Chromium 系与 xdg-open 都没找到）"}
		}
		bin, args, mode = fallbackBin, fallbackArgs, "browser"
	}

	if err := spawn(bin, args); err != nil {
		// Node 18.20+ 出于安全修复拒绝直接 spawn .bat/.cmd（EINVAL），所以把 TUTTI_BROWSER_PATH
		// 指到包装脚本只会得到这条错误——提前说清根因，免得现场怀疑是安全软件拦的。
		hint := ""
		if isBatchFile(bin) {
			hint = "（请指向浏览器本体，.bat/.cmd 包装脚本不能直接启动）"
		}
		return Result{Mode: mode, Detail: "启动浏览器失败：" + err.Error() + hint}
	}

	return Result{
		OK:       true,
		Mode:     mode,
		Detail:   baseName(bin),
		Isolated: mode == "app" && ResolveProfileDir(deps.Env, deps.DataDir) != "",
	}
}

func isBatchFile(path string) bool {
	lower := jsstr.Lower(path)
	return strings.HasSuffix(lower, ".bat") || strings.HasSuffix(lower, ".cmd")
}

// detachStart 把浏览器作为独立进程起起来，不接它的 stdio，也不等它退出：
// 窗口关了服务还在，服务退了窗口也不该跟着没。
func detachStart(bin string, args []string) error {
	cmd := exec.Command(bin, args...)
	cmd.SysProcAttr = detachProcAttr()
	cmd.Stdin = nil
	cmd.Stdout = nil
	cmd.Stderr = nil
	if err := cmd.Start(); err != nil {
		return err
	}
	// 回收退出状态，免得留一堆僵尸进程；不接错误，浏览器怎么退的与服务器无关。
	go func() { _ = cmd.Wait() }()
	return nil
}
