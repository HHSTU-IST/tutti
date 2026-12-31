// Package assets 是发布版运行时的资产层：网页三件套、题库、图片与出卷模板都编在二进制里。
//
// 为什么嵌进二进制：单文件分发时磁盘上没有 data/ 与 templates/，沿仓库根拼出来的读文件会全部
// 落空——课程列表变空、首页 404、图片裂开。嵌进来之后「资产只读、只按构建期写死的 key 取」，
// 不存在按 URL 拼路径读任意文件的空间。
//
// key 命名沿用 Node 单文件版（SEA）的写法，方便两份实现对着读：
// public/<file> 对应仓库里的 web/<file>（网页版的前端目录就是 web/），
// data/... 与 templates/... 与仓库同路径。真正的 embed 指令必须写在仓库根（go:embed 不能向上取文件），
// 所以这里只包一层键名映射。
package assets

import (
	"io/fs"
	"log"
	"runtime"
	"strings"

	tutti "github.com/HHSTU-IST/tutti"
	"github.com/HHSTU-IST/tutti/internal/bank"
	"github.com/HHSTU-IST/tutti/internal/envflag"
	"github.com/HHSTU-IST/tutti/internal/jsjson"
)

// 构建期由 -ldflags -X 覆盖：现场排障要能答「跑的是哪个版本、什么时候打的包」。
var (
	Version   = "dev"
	BuildTime = ""
)

// StaticFiles 是对外可取的前端白名单，与 web/server.ts 的 STATIC_FILES 同一份。
// 白名单而不是列目录：web/ 下还有服务端源码，任何按 key 兜底取文件的写法都可能把它送出去。
var StaticFiles = map[string]bool{
	"index.html": true,
	"app.js":     true,
	"style.css":  true,
}

// Source 是资产来源的标识，写进运行诊断日志。Go 二进制只有一种形态：embedded。
const Source = "embedded"

// RunningAsExecutable 恒为 true：拿到的就是可执行文件本身，没有「源码运行」这条路径。
// 它决定默认落盘目录与免登录默认值（见 web/packaged.ts 里那段为什么必须区分开）。
const RunningAsExecutable = true

// AccountsCLI 是日志与接口报错里让用户照着敲的命令。写成用户真能执行的形态：
// 二进制里既没有 node 也没有 scripts/ 目录。
const AccountsCLI = "tutti accounts"

// OpenUsername 是免登录模式下给本机会话用的用户名。它不进账号表，
// 所以按实时表重算权限时会原样保留会话快照，不会被「账号已删除」那条逻辑打掉。
const OpenUsername = "本机"

// FS 返回按资产 key 取用的只读文件系统。
func FS() fs.FS { return tree{} }

// Bank 是题库来源：内嵌模式下题库指纹取内容长度，见 bank.Source。
func Bank() bank.Source { return bank.FromFS(FS(), "内置资产") }

// resolve 把资产 key 换成嵌入路径。只允许映射到那几个目录，其余一律拒绝：
// 传进来的 key 可能来自请求路径，不能让它摸到 internal/ 或 node_modules/。
func resolve(key string) (string, bool) {
	clean := strings.ReplaceAll(key, "\\", "/")
	clean = strings.TrimPrefix(clean, "/")
	if clean == "" || strings.HasPrefix(clean, "../") || containsDotDot(clean) {
		return "", false
	}

	if rest, ok := strings.CutPrefix(clean, "public/"); ok {
		if !StaticFiles[rest] {
			return "", false
		}
		return "web/" + rest, true
	}

	// 目录本身也要能取：扫题库列课程码时会对 data/ 调 ReadDir。
	for _, prefix := range []string{"data/", "templates/"} {
		if strings.HasPrefix(clean, prefix) {
			return clean, true
		}
	}
	if clean == "data" || clean == "templates" {
		return clean, true
	}
	return "", false
}

func containsDotDot(path string) bool {
	for _, part := range strings.Split(path, "/") {
		if part == ".." {
			return true
		}
	}
	return false
}

// tree 把 key 映射到 embed.FS 的实际路径，同时实现 fs.StatFS / fs.ReadDirFS，
// 让 bank.DirSource 那套「读文件 + 扫目录 + 取指纹」在嵌入模式下一样能用。
type tree struct{}

func (tree) Open(name string) (fs.File, error) {
	path, ok := resolve(name)
	if !ok {
		return nil, fs.ErrNotExist
	}
	return tutti.Assets.Open(path)
}

func (t tree) Stat(name string) (fs.FileInfo, error) {
	path, ok := resolve(name)
	if !ok {
		return nil, fs.ErrNotExist
	}
	return fs.Stat(tutti.Assets, path)
}

func (t tree) ReadDir(name string) ([]fs.DirEntry, error) {
	path, ok := resolve(name)
	if !ok {
		return nil, fs.ErrNotExist
	}
	return fs.ReadDir(tutti.Assets, path)
}

// Read 取一份资产的原始字节；key 不合法或不存在都返回 ok=false。
func Read(key string) ([]byte, bool) {
	raw, err := fs.ReadFile(FS(), key)
	if err != nil {
		return nil, false
	}
	return raw, true
}

// String 取一份资产的文本，读不到给空串（调用方负责给出中文可诊断的错误）。
func String(key string) string {
	raw, ok := Read(key)
	if !ok {
		return ""
	}
	return string(raw)
}

// BuildInfo 是构建元信息，对应单文件版那份 packaged-info.json。
// nodeVersion 换成 goVersion：这一项只进日志，不参与任何判定。
func BuildInfo() *jsjson.Obj {
	return jsjson.NewObj().
		SetString("version", Version).
		SetString("builtAt", BuildTime).
		SetString("goVersion", runtime.Version()).
		SetString("platform", runtime.GOOS).
		SetString("arch", runtime.GOARCH)
}

// ResolveOpenLogin 判定「免登录（开放模式）」是否开启，对应 packaged.ts 的同名函数。
//
// 二进制默认打开：文件是发给老师/学员在自己机器上双击用的，先跑 accounts init 再抄口令的成本
// 远高于它换来的收益。源码部署则默认关闭——那套通常挂在服务器上，端口被扫到就等于把付费题目
// 和管理员权限白送。写错值一律收口到「保持登录」：这一项开错的后果是不可逆的。
func ResolveOpenLogin(lookup func(string) (string, bool), isExecutable bool) bool {
	raw, present := lookup("TUTTI_OPEN_LOGIN")
	if !present {
		return isExecutable
	}

	value, known := envflag.Parse(raw)
	if known {
		return value
	}

	// 未识别的值（`ture` 这类手误）按关闭处理，且要出声：猜错方向的代价不对等。
	log.Printf("未知的 TUTTI_OPEN_LOGIN=%s，已按「保持登录」处理（可选：1 / 0）。", raw)
	return false
}
