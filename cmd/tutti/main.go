// Command tutti 是刷题助手的单文件可执行程序：网页版刷题服务与账号管理装在同一个 exe 里。
//
// 子命令：serve（默认）/ start / gui / accounts / version / help。
// 题库、网页三件套、图片与出卷模板都编在二进制内（见仓库根 embed.go），拷走这一个文件就能用，
// 磁盘上没有 data/ 与 web/ 也能起服务——这也是它取代 Node SEA 那条链路的原因：
// 同一个功能，产物从 84 MB 降到十几 MB，且不再需要在目标机器上装 Node。
//
// 退出码：0 正常，1 表示参数不对或没能监听（与 Node 单文件版一致）。
package main

import (
	"fmt"
	"os"
	"regexp"
	"runtime"
	"strconv"
	"strings"

	"github.com/HHSTU-IST/tutti/internal/assets"
	"github.com/HHSTU-IST/tutti/internal/auth"
	"github.com/HHSTU-IST/tutti/internal/banks"
	"github.com/HHSTU-IST/tutti/internal/datadir"
	"github.com/HHSTU-IST/tutti/internal/examexport"
	"github.com/HHSTU-IST/tutti/internal/exportformats"
	"github.com/HHSTU-IST/tutti/internal/httpapi"
	"github.com/HHSTU-IST/tutti/internal/openwindow"
	"github.com/HHSTU-IST/tutti/internal/wrongbook"
)

const cliName = "tutti"

func main() {
	os.Exit(dispatch(os.Args[1:]))
}

// dispatch 按子命令分发。命令位空缺时等价于 serve：双击 exe 的人不该先学一条命令。
func dispatch(args []string) int {
	command := "serve"
	rest := []string{}
	if len(args) > 0 {
		command = args[0]
		rest = args[1:]
	}

	switch command {
	case "serve", "start":
		return runServe(rest)
	case "gui":
		// 语义糖：gui = serve --open，走同一个 runServe，避免两份参数解析漂移。
		return runServe(append(append([]string{}, rest...), "--open"))
	case "accounts":
		return runAccounts(rest)
	case "version", "--version", "-v":
		return runVersion()
	case "help", "--help", "-h":
		usage()
		return 0
	default:
		fmt.Fprintf(os.Stderr, "未知命令: %s\n", command)
		usage()
		return 1
	}
}

var serveFlagPattern = regexp.MustCompile(`^--(port|host|open|no-open)(?:=(.*))?$`)

// serveOptions 是 serve/gui 的一次性覆盖项。端口要区分「没写」与「写成 0」（0 表示系统分配）。
type serveOptions struct {
	host    string
	port    int
	portSet bool
	open    *bool
}

// parseServeOptions 同时收 `--port=8080` 与 `--port 8080`：命令行里少写一个等号就静默回到 3000，
// 是分发出去后最常见的现场问题。端口非法直接报错退出，而不是悄悄用默认值继续跑。
func parseServeOptions(args []string) (serveOptions, bool) {
	var opts serveOptions

	for index := 0; index < len(args); index++ {
		match := serveFlagPattern.FindStringSubmatch(args[index])
		if match == nil {
			continue
		}
		name, inline := match[1], match[2]
		hasInline := strings.Contains(args[index], "=")

		if name == "open" || name == "no-open" {
			// 这两个是开关，不吃后面的值：写成 `--open 8080` 时 8080 不能被当成参数吞掉。
			want := name == "open"
			if hasInline && isNegative(inline) {
				want = !want
			}
			value := want
			opts.open = &value
			continue
		}

		value := inline
		if !hasInline {
			if index+1 < len(args) {
				value = args[index+1]
			}
			if value != "" {
				index++
			}
		}
		if value == "" {
			continue
		}

		if name == "port" {
			port, err := strconv.Atoi(strings.TrimSpace(value))
			if err != nil || port < 0 || port > 65535 {
				fmt.Fprintf(os.Stderr, "--port 需要 0–65535 的整数，收到：%s\n", value)
				return opts, false
			}
			opts.port, opts.portSet = port, true
			continue
		}
		opts.host = value
	}

	return opts, true
}

func isNegative(value string) bool {
	switch strings.ToLower(value) {
	case "0", "false", "no", "off":
		return true
	}
	return false
}

func runServe(args []string) int {
	opts, ok := parseServeOptions(args)
	if !ok {
		return 1
	}

	cfg := httpapi.LoadConfig(httpapi.OsLookup())
	if opts.host != "" {
		cfg.Host = opts.host
	}
	if opts.portSet {
		cfg.Port = opts.port
	}

	store, authSvc, server, err := build(cfg)
	if err != nil {
		fmt.Fprintf(os.Stderr, "启动失败: %v\n", err)
		return 1
	}
	_ = store

	// 打包后没有仓库可读，账号表是运行期生成的。仅在校验口令时这才是拦路问题：
	// 一个账号都没有 = 谁都登录不了，现场最容易误判成「程序坏了」，所以直接给出下一步命令。
	// 免登录模式下没有这件事，提示反而会把人支去建一个用不上的账号。
	if !cfg.OpenLogin {
		users, readErr := authSvc.ReadAccounts()
		if readErr != nil || len(users) == 0 {
			fmt.Fprintln(os.Stderr, "未发现任何账号，先执行：tutti accounts init")
			fmt.Fprintln(os.Stderr, "账号表位置:", authSvc.UsersPath())
			fmt.Fprintln(os.Stderr, "")
		}
	}

	serveErr := server.Start(httpapi.BootOptions{
		Host:  cfg.Host,
		Port:  cfg.Port,
		Open:  opts.open,
		IsTTY: httpapi.StdoutIsTTY(),
		OpenDeps: openwindow.Deps{
			Platform: runtime.GOOS,
			Env:      httpapi.OsLookup(),
		},
	})
	if serveErr != nil {
		// 显式退出并带上非 0：容器编排与脚本层一定要拿得到失败信号。
		fmt.Fprintf(os.Stderr, "启动失败: %s\n", httpapi.DescribeListenError(serveErr, cfg.Port, cfg.Host))
		return 1
	}
	return 0
}

// build 装配一次运行用到的服务：数据目录、题库、账号与会话、错题本、出卷。
// 题库来源一律是内嵌快照（assets.Bank），磁盘上没有 data/ 也能跑。
func build(cfg httpapi.Config) (*datadir.Store, *auth.Service, *httpapi.Server, error) {
	store, err := datadir.New()
	if err != nil {
		return nil, nil, nil, err
	}
	bankSvc, err := banks.New(assets.Bank())
	if err != nil {
		return nil, nil, nil, err
	}
	authSvc := auth.New(store.Dir, bankSvc)

	examService := examexport.New(assets.Bank(), bankSvc)
	examService.Formats = exportformats.New(store.Dir)

	server := httpapi.New(httpapi.Deps{
		Banks: bankSvc,
		Auth:  authSvc,
		Exam:  examService,
		Wrong: wrongbook.New(store.Dir),
		Data:  store,
		Cfg:   cfg,
	})
	return store, authSvc, server, nil
}

func runVersion() int {
	fmt.Printf("%s %s\n", cliName, assets.Version)
	fmt.Printf("  构建时间: %s\n", orUnknown(assets.BuildTime))
	fmt.Printf("  构建目标: %s/%s（Go %s）\n", runtime.GOOS, runtime.GOARCH, runtime.Version())
	store, err := datadir.New()
	if err != nil {
		fmt.Printf("  运行数据目录: 取不到：%v\n", err)
		return 1
	}
	fmt.Printf("  运行数据目录: %s\n", store.Dir)
	return 0
}

func usage() {
	dataDir := "取不到（见 TUTTI_DATA_DIR）"
	if store, err := datadir.New(); err == nil {
		dataDir = store.Dir
	}
	openLogin := httpapi.OpenLoginFrom(httpapi.OsLookup())
	openText := "已启用（需要 accounts init 生成的口令）"
	if openLogin {
		openText = "已关闭（打开浏览器即用）"
	}

	fmt.Printf(`刷题助手（%s）单文件版

用法:
  %s serve [--port=3000] [--host=127.0.0.1] [--open|--no-open]
      启动网页版服务。不带参数直接运行 %s 时等价于 serve。
      在终端里双击/运行本程序会自动开一个应用窗口（优先用已装的 Edge/Chrome 起
      无地址栏的独立窗口，没有则退回系统默认浏览器）；不想要窗口就加 --no-open。
      默认只监听 127.0.0.1（本机）。要让同一网络里别人也能访问，显式写 --host=0.0.0.0。

  %s gui
      等价于 %s serve --open，强制开窗口（CI/管道里也开）。

  %s accounts <init|list|add|courses|passwd|remove> [参数]
      管理账号表。免登录模式下可以完全不碰这条命令。

  %s version
      打印版本、构建时间与运行数据目录。

  %s help
      显示本帮助。

运行数据目录: %s
  会话、运行状态与浏览器窗口配置都在这里；换目录用环境变量 TUTTI_DATA_DIR。
  登录校验: %s

环境变量与源码部署一致，常用几项：
  PORT / HOST / TUTTI_DATA_DIR / TUTTI_SESSION_STORE / TUTTI_COOKIE_SECURE /
  TUTTI_TRUST_PROXY / TUTTI_REQUEST_TIMEOUT_SEC
登录开关：
  TUTTI_OPEN_LOGIN=0 恢复账号口令校验（Go 形态默认免登录，对外放开监听前必须显式设 0）；
  TUTTI_OPEN_LOGIN=1 再强制回到免登录。
窗口相关另有四项：
  TUTTI_OPEN=0|1 覆盖自动开窗口的判定；TUTTI_WINDOW_SIZE=1240x860 改窗口尺寸；
  TUTTI_BROWSER_PATH=<可执行文件> 指定宿主浏览器（便携版/绿色版走这条）；
  TUTTI_BROWSER_PROFILE_DIR=<目录> 改浏览器配置落点；写 browser 则复用浏览器自身配置
  （默认是数据目录下的独立配置，不去读写用户浏览器里的账号、扩展与历史）。
完整清单见仓库 README 的「部署与运行」。
`, cliName, cliName, cliName, cliName, cliName, cliName, cliName, cliName, dataDir, openText)
}

func orUnknown(value string) string {
	if value == "" {
		return "未知"
	}
	return value
}
