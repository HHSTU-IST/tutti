package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"strings"
	"syscall"

	"github.com/HHSTU-IST/tutti/internal/assets"
	"github.com/HHSTU-IST/tutti/internal/bank"
	"github.com/HHSTU-IST/tutti/internal/datadir"
	"github.com/HHSTU-IST/tutti/internal/jsjson"
	"github.com/HHSTU-IST/tutti/internal/jsstr"
	"github.com/HHSTU-IST/tutti/internal/openwindow"
	"github.com/HHSTU-IST/tutti/internal/ratelimit"
)

// BootOptions 是一次启动的输入。Host/Port 为空时用 Config 里那套（env 解析出来的）值。
type BootOptions struct {
	Host string
	Port int
	// Open 决定要不要自动开窗口：nil 时按 TUTTI_OPEN 与运行环境判定（见 openwindow.ResolveOpenChoice）。
	Open *bool
	// IsTTY 是 stdout 是不是终端。CI / nohup / 容器里是管道，不满足条件就不弹窗。
	IsTTY bool
	// OpenDeps 让测试把「找浏览器 / 起进程」换成假的，不会真弹出窗口。
	OpenDeps openwindow.Deps
}

// ListenError 对应 Node 的 listen 失败：带一个 code，好让启动日志给出可执行的下一步。
type ListenError struct {
	Code    string
	Message string
}

func (e *ListenError) Error() string { return e.Message }

// Bind 绑定监听地址。端口非法在这里就拦下，不让 net.Listen 报一句看不懂的地址错误。
func (s *Server) Bind(host string, port int) (net.Listener, error) {
	if port < 0 || port > 65535 {
		return nil, &ListenError{
			Code:    "ERR_SOCKET_BAD_PORT",
			Message: fmt.Sprintf("端口 %d 不是 0–65535 的整数（0 表示让系统随机分配）", port),
		}
	}
	listener, err := net.Listen("tcp", net.JoinHostPort(host, strconv.Itoa(port)))
	if err != nil {
		return nil, err
	}
	return listener, nil
}

// HTTPServer 是这一层的实例。三道时限的取值理由见 config.go：
// Go 的 ReadTimeout 覆盖「读完整个请求」，对应 Node 的 requestTimeout；
// IdleTimeout 对应 keepAliveTimeout，ReadHeaderTimeout 对应 headersTimeout。
// 写时限不设：Node 侧也没有，长导出与慢客户端都不该被写超时掐断。
func (s *Server) HTTPServer() *http.Server {
	return &http.Server{
		Handler:           s,
		ReadTimeout:       s.cfg.RequestTimeout,
		ReadHeaderTimeout: s.cfg.HeadersTimeout,
		IdleTimeout:       s.cfg.KeepAliveTimeout,
	}
}

// Start 绑定端口、打启动日志，然后一直服务到监听结束。
// 端口取实际绑定值：PORT=0 时系统分配的端口只能从 listener 上读。
func (s *Server) Start(opts BootOptions) error {
	host, port := s.cfg.Host, s.cfg.Port
	if opts.Host != "" {
		host = opts.Host
	}
	if opts.Port != 0 {
		port = opts.Port
	}

	listener, err := s.Bind(host, port)
	if err != nil {
		return err
	}
	s.LogStartup(host, listener.Addr(), opts)
	s.LogDeploymentDiagnostics(host)
	return s.HTTPServer().Serve(listener)
}

// Addr 取监听地址上的端口；拿不到时回落到配置值。
func listenPort(addr net.Addr, fallback int) int {
	tcp, ok := addr.(*net.TCPAddr)
	if !ok {
		return fallback
	}
	return tcp.Port
}

// LogStartup 打「起没起来、点开了没、库里有什么」这三行，顺序与 Node 的 boot() 一致：
// 先报地址，再报窗口，再列课程，空一行之后才是部署自检。
func (s *Server) LogStartup(host string, addr net.Addr, opts BootOptions) {
	port := listenPort(addr, s.cfg.Port)
	s.infof("刷题助手网页版已启动: http://localhost:%d", port)

	lookup := OsLookup()
	if openwindow.ResolveOpenChoice(opts.Open, lookup, assets.RunningAsExecutable, opts.IsTTY) {
		deps := opts.OpenDeps
		deps.DataDir = s.data.Dir
		result := openwindow.Open(openwindow.LoopbackURL(host, port), deps)
		if result.OK {
			mode := "系统默认浏览器"
			if result.Mode == "app" {
				mode = "独立窗口，无地址栏"
				if result.Isolated {
					mode += "，浏览器配置隔离"
				}
			}
			s.infof("已打开应用窗口: %s（%s）", result.Detail, mode)
		} else {
			s.infof("没打开窗口：%s。请用浏览器访问 http://localhost:%d", result.Detail, port)
		}
	}

	courses := make([]string, 0, 8)
	for _, course := range s.banks.Courses() {
		_, questionTotal := bank.Summarize(course.Topics)
		courses = append(courses, course.ID+"("+strconv.Itoa(questionTotal)+")")
	}
	s.infof("课程: %s", strings.Join(courses, "  "))
	s.infof("")
}

// LogDeploymentDiagnostics 把「数据放哪、会话怎么存、有没有默认密码」打到日志里，
// 这三项是网页版部署最容易漏且出事后最难查的地方。
//
// 与 Node 的一处差别是运行形态那行：Go 版没有 Node 运行时，因此不报 Node 版本要求，
// 只报内嵌快照的版本与构建时刻——现场排障要答的同样是「跑的是哪个包」。
func (s *Server) LogDeploymentDiagnostics(host string) {
	if assets.Version != "dev" || assets.BuildTime != "" {
		s.infof("运行形态: 单文件二进制（版本 %s，构建于 %s）",
			orDev(assets.Version), orDev(assets.BuildTime))
	}

	boot := s.data.MarkBoot(s.now())
	s.infof("运行数据目录: %s（第 %s 次启动，首次 %s）",
		s.auth.DataDir(), jsNumber(boot.Boots), orDev(boot.FirstBootAt))
	if !s.data.EnsureWritable() {
		s.warnf("  [告警] 目录不可写：登录会话与运行数据都会存不住。请用 TUTTI_DATA_DIR 指向可写目录。")
	}

	store := s.auth.SessionStoreInfo()
	if infoString(store, "store") == "file" {
		s.infof("会话存储: 文件（%s），重启不掉线", infoString(store, "dir"))
	} else {
		s.infof("会话存储: 进程内存，重启即全员掉线（TUTTI_SESSION_STORE=file 可改为落盘）")
	}

	// 免登录与否直接决定「谁能用到这套题库」，所以放在限流之前先说清楚，并给出恢复办法：
	// 现场遇到「怎么还要口令」时，第一个要看的就是这个开关（TUTTI_OPEN_LOGIN=0 会被固化在
	// 进程环境里，改完必须重启才生效）。
	if s.cfg.OpenLogin {
		s.infof("登录校验: 已关闭（本机浏览器打开即用，账号表可以整份不存在；恢复口令校验设 TUTTI_OPEN_LOGIN=0 并重启）")
		if !IsLoopbackHost(host) {
			s.warnf("  [安全告警] 当前监听 %s：免登录 + 非本机地址，同一网络里任何能连上端口的人都是管理员（可读全部题库、导出试卷）。", host)
			s.warnf("  只想自己用就设 HOST=127.0.0.1；要给局域网同学用请保持现状，但把题库当作公开内容看待。")
		}
	} else {
		s.infof("登录校验: 已启用（需要 %s 生成的账号口令）", assets.AccountsCLI)
	}

	limits := ratelimit.Defaults
	if s.cfg.TrustProxy {
		s.warnf("登录限流: 采信 x-forwarded-for（TUTTI_TRUST_PROXY 已开）——仅当确信站在会覆盖该头的可信反代后面才可这样，否则客户端能伪造它绕过限流。")
	} else {
		s.infof("登录限流: 只认连接来源 IP（忽略 x-forwarded-for）；单账号连续失败 %s 次锁 %s 秒，单来源累计失败 %s 次触发兜底。",
			jsNumber(limits.UserLimit), jsNumber(math.Round(limits.UserWindowMs/1000)), jsNumber(limits.IPLimit))
	}

	for _, item := range datadir.DeploymentWarnings(infoString(store, "store"), infoString(store, "quizDir")) {
		s.warnf("  [部署提示:%s] %s", item.Code, item.Message)
	}

	// 免登录时账号表可以一份都没有，这条检查既无从下手也不挡任何人进门；
	// 照常打印反而会让人误以为「必须先建账号才能用」，那是 v1.0 之前的路径。
	if s.cfg.OpenLogin {
		return
	}

	// 手改账号表（config/user.json）时漏掉 salt/hash 是最容易犯的一种写歪：这条记录永远登不进来，
	// 而界面上只表现为「密码明明是对的却提示用户名或密码错误」。开机就点名，别让人去猜服务端坏了。
	if broken := s.auth.FindBrokenAccounts(); len(broken) > 0 {
		s.warnf("[配置错误] 账号表里这些记录缺少 salt/hash，无法登录：%s", strings.Join(broken, "、"))
		s.warnf("  处理：%s passwd <账号> --random 重新生成，或删掉这条记录。", assets.AccountsCLI)
	}

	defaultPasswordUsers := s.auth.FindUsersWithDefaultPassword()
	if len(defaultPasswordUsers) == 0 {
		return
	}
	if s.auth.AllowLeakedPasswords() {
		s.warnf("[安全告警] 以下账号仍在使用已公开的默认密码：%s", strings.Join(defaultPasswordUsers, "、"))
		s.warnf("  已用 TUTTI_ALLOW_LEAKED_PASSWORDS=1 放行登录（只适合本地演示，线上去掉这个变量）。")
		return
	}

	revoked := s.auth.RevokeSessionsForUsernames(defaultPasswordUsers)
	s.warnf("[安全阻断] 以下账号的口令在 git 历史里公开过，已停用：%s", strings.Join(defaultPasswordUsers, "、"))
	s.warnf("  已吊销它们已有的会话：%d 个。", revoked)
	s.warnf("  处理：%s passwd <账号> --random，然后重启服务。", assets.AccountsCLI)
}

// DescribeListenError 把监听失败翻译成能照着做的下一步。
//
// Node 里 listen 失败是 'error' 事件，没人接就当未捕获异常裸栈退出；Go 侧返回 error，
// 但运维要的仍是同一句结论：是端口被占、没权限，还是本机根本没这个地址。
func DescribeListenError(err error, port int, host string) string {
	if err == nil {
		return ""
	}

	var coded *ListenError
	if errors.As(err, &coded) {
		return coded.Message
	}

	hints := map[string]string{
		"EADDRINUSE":    fmt.Sprintf("端口 %d 已被占用：换一个 PORT，或先停掉占用它的进程", port),
		"EACCES":        fmt.Sprintf("没有权限监听 %s:%d：1024 以下端口需要管理员/root 权限", host, port),
		"EADDRNOTAVAIL": fmt.Sprintf("本机没有地址 %s：HOST 要用已存在的网卡地址，或直接用 0.0.0.0", host),
	}

	var opErr *net.OpError
	if errors.As(err, &opErr) {
		var errno syscall.Errno
		if errors.As(opErr, &errno) {
			for _, candidate := range []struct {
				number syscall.Errno
				code   string
			}{
				{syscall.EADDRINUSE, "EADDRINUSE"},
				{syscall.EACCES, "EACCES"},
				{syscall.EADDRNOTAVAIL, "EADDRNOTAVAIL"},
			} {
				if errno == candidate.number {
					return err.Error() + "（" + hints[candidate.code] + "）"
				}
			}
		}
	}
	return err.Error()
}

// isLoopbackHost 判断监听地址是不是只对本机可见。免登录模式的安全边界完全取决于这一条，
// 0.0.0.0 / :: / * 都必须报警，光看 HOST 有没有写是不够的。
func IsLoopbackHost(host string) bool {
	value := jsstr.Lower(jsstr.Trim(host))
	if value == "localhost" || value == "::1" || value == "0:0:0:0:0:0:0:1" {
		return true
	}
	return loopbackV4.MatchString(value)
}

var loopbackV4 = regexp.MustCompile(`^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$`)

// orDev 给「没构建过」的二进制留个可见的占位，免得日志上出现空字符串看着像坏了。
func orDev(value string) string {
	if value == "" {
		return "未知"
	}
	return value
}

// jsNumber 按 JS 的数字写法打印：3 是 "3" 而不是 "3.0"。
func jsNumber(value float64) string {
	if math.IsNaN(value) {
		return "NaN"
	}
	return strconv.FormatFloat(value, 'g', -1, 64)
}

// infoString 从 SessionStoreInfo 这类有序节点里取一个字符串项。
// 走 JSON 解码而不是剥引号：路径里的反斜杠在 JSON 文本里是转义过的，剥引号会把 `D:\tmp` 打成 `D:\\tmp`。
func infoString(node *jsjson.Obj, key string) string {
	if node == nil {
		return ""
	}
	value := node.Get(key)
	if value == nil {
		return ""
	}
	var out string
	if err := json.Unmarshal([]byte(jsjson.Encode(value)), &out); err != nil {
		return ""
	}
	return out
}

// StdoutIsTTY 判定 stdout 是不是终端：CI / nohup / 容器里是管道，就不该弹浏览器窗口。
func StdoutIsTTY() bool {
	info, err := os.Stdout.Stat()
	return err == nil && info.Mode()&os.ModeCharDevice != 0
}
