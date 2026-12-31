// Package datadir 是 web/data-dir.ts 在 Go 侧的对应实现：运行期可写数据目录的定位与启动记账。
//
// 这里只管「数据往哪放、放得进去吗、这套部署该提醒什么」。题库、账号表、静态资源这类只读真源
// 走 internal/assets 的 go:embed，不落在本包，所以 Go 版永远是「成品」形态：
// Node 版 isInsideAppDir 那条「数据目录跟着代码走，更新会被覆盖」的告警在这里没有意义
// （单文件版的应用目录就是 exe 所在目录，数据本就该落在它旁边），因此不移植。
package datadir

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/HHSTU-IST/tutti/internal/jsfs"
	"github.com/HHSTU-IST/tutti/internal/jsjson"
)

// Warning 是一条结构化部署提示：日志与自检脚本都从这里取，避免同一条警告两处各写一份、
// 改一处忘另一处（审计 N12 就是这条：文案长期会漂）。
type Warning struct {
	Code    string
	Message string
}

// Store 是一次运行解析出来的目录布局。
type Store struct {
	// Dir 是 DATA_DIR：会话、进行中的练习、错题本、账号表副本、运行状态都落在这里。
	Dir string
	// AppDir 是 exe 所在目录，对应 Node 侧的 EXE_DIR。
	AppDir string

	statePath string
	boot      Boot
}

// New 按 TUTTI_DATA_DIR → exe 旁 data/ → 平台用户数据目录的次序定位数据目录。
//
// 首选 exe 旁边的 data/：绿色分发时用户一眼能找到自己的账号表与运行数据，U 盘拷贝也带得走。
// 装进 C:\Program Files 之类只读位置时写不进去，才退回平台用户数据目录。
func New() (*Store, error) {
	exePath, err := os.Executable()
	if err != nil {
		return nil, fmt.Errorf("取可执行文件路径失败: %w", err)
	}
	appDir := filepath.Dir(exePath)

	dir := filepath.Join(appDir, "data")
	if !jsfs.CanWrite(appDir) {
		dir = platformDataDir()
	}
	if override := os.Getenv("TUTTI_DATA_DIR"); strings.TrimSpace(override) != "" {
		dir = override
	}
	if abs, err := filepath.Abs(dir); err == nil {
		dir = abs
	}

	return &Store{Dir: dir, AppDir: appDir, statePath: filepath.Join(dir, "runtime-state.json")}, nil
}

// platformDataDir 是各平台约定的用户数据目录，对应 platformDataDir()。
func platformDataDir() string {
	home, err := os.UserHomeDir()
	if err != nil {
		home = ""
	}

	switch runtime.GOOS {
	case "windows":
		if local := os.Getenv("LOCALAPPDATA"); local != "" {
			return filepath.Join(local, "tutti")
		}
		return filepath.Join(home, "AppData", "Local", "tutti")
	case "darwin":
		return filepath.Join(home, "Library", "Application Support", "tutti")
	default:
		if xdg := os.Getenv("XDG_DATA_HOME"); xdg != "" {
			return filepath.Join(xdg, "tutti")
		}
		return filepath.Join(home, ".local", "share", "tutti")
	}
}

// EnsureWritable 建好数据目录并验一次真写得进去，对应 ensureWritable()。
func (s *Store) EnsureWritable() bool {
	if err := jsfs.EnsureDir(s.Dir); err != nil {
		return false
	}
	return jsfs.CanWrite(s.Dir)
}

// DeploymentWarnings 对应 deploymentWarnings(storeInfo)：只吃会话存储形态与练习目录两个输入，
// 不反向依赖 auth / quizstore，保持叶子函数零依赖，单测也能按 store 分支干净断言。
func DeploymentWarnings(sessionStore, quizDir string) []Warning {
	memory := sessionStore == "memory"
	if quizDir == "" {
		quizDir = "<TUTTI_DATA_DIR>/quiz-progress"
	}

	warnings := []Warning{}
	// 进行中的练习落的是「题目定位」（qid + 选项顺序 + 题库指纹），答案判题时按 qid 现算，
	// 所以磁盘上没有可抄的答案，换个进程/实例却能接着答。前提是多实例共用同一个数据目录。
	if !memory {
		warnings = append(warnings, Warning{
			Code: "quiz-shared-dir",
			Message: fmt.Sprintf("进行中的练习按会话 id 存在 %s：只存题号与选项顺序，正确答案不落盘。"+
				"多实例要把 TUTTI_DATA_DIR 指到同一持久化目录，否则各实例只认自己内存里那份，答题可能中途报「当前没有进行中的练习」。", quizDir),
		})
	}

	if memory {
		warnings = append(warnings, Warning{
			Code:    "memory-session",
			Message: "会话只存进程内存：重启即全员掉线，多实例之间也不共享登录态。生产请设 TUTTI_SESSION_STORE=file 并让各实例共用同一 TUTTI_DATA_DIR。",
		}, Warning{
			Code:    "quiz-single-instance",
			Message: "内存会话下练习也只在单进程内存里：多实例做负载均衡时须开启会话粘滞（同一浏览器固定打到同一实例），否则答题可能中途报「当前没有进行中的练习」；重启后得重新组卷。",
		})
	}

	return warnings
}

// Boot 是 MarkBoot 的返回：除计数还带「这个目录到底写不写得进去」与失败原因。
type Boot struct {
	FirstBootAt string  `json:"firstBootAt"`
	LastBootAt  string  `json:"lastBootAt"`
	Boots       float64 `json:"boots"`
	Writable    bool    `json:"writable"`
	Error       string  `json:"error,omitempty"`
}

// readState 读 runtime-state.json，对应 readState()：读不到或读坏都按「没有记录」处理。
// 返回的 ok 对应 JS 里 previous 是不是 null，两者在「boots 从 1 重数」这条判据上不等价。
func (s *Store) readState() (firstBootAt string, boots float64, ok bool) {
	raw, err := os.ReadFile(s.statePath)
	if err != nil {
		return "", 0, false
	}

	var record struct {
		FirstBootAt any             `json:"firstBootAt"`
		Boots       json.RawMessage `json:"boots"`
	}
	if err := json.Unmarshal(raw, &record); err != nil {
		return "", 0, false
	}

	// JS 的 `previous.firstBootAt || new Date().toISOString()` 会保留任何真值原样写回，
	// 但那是给人看的字符串，非字符串记录按「没有」处理即可，不值得为脏数据复刻 ToString。
	first, _ := record.FirstBootAt.(string)
	return first, jsjson.NumberRaw(record.Boots), true
}

// MarkBoot 记下「这个数据目录被启动过几次」，对应 markBoot()。
//
// 判持久化用：重新发布后如果 boots 从 1 重新数、firstBootAt 变了，说明平台的发布把整个目录重建了
// （登录会话等运行数据会一起没）。只有启动记录还在、计数继续累加，才说明这个目录真的被保留。
func (s *Store) MarkBoot(now time.Time) Boot {
	previousFirst, previousBoots, hasPrevious := s.readState()

	// 与 JS 同口径：`(Number(previous.boots) || 0) + 1`——NaN 与 0 退 0，其余原样累加
	// （所以小数会保持小数，这里不用 int 截断）。
	boots := float64(0)
	if hasPrevious && !math.IsNaN(previousBoots) {
		boots = previousBoots
	}

	firstBootAt := previousFirst
	if !hasPrevious || firstBootAt == "" {
		firstBootAt = isoUTC(now)
	}

	state := Boot{
		FirstBootAt: firstBootAt,
		LastBootAt:  isoUTC(now),
		Boots:       boots + 1,
		Writable:    true,
	}

	node := jsjson.NewObj().
		SetString("firstBootAt", state.FirstBootAt).
		SetString("lastBootAt", state.LastBootAt).
		Set("boots", jsjson.Num(state.Boots))

	if err := jsfs.WriteJSONIndent(s.statePath, node, jsfs.PidSuffix()); err != nil {
		state.Writable = false
		state.Error = err.Error()
	}

	s.boot = state
	return state
}

// BootInfo 返回最近一次 MarkBoot 的结果，供健康检查回显（开机时调一次，之后只读）。
func (s *Store) BootInfo() Boot { return s.boot }

// StatePath 是 runtime-state.json 的位置，自检脚本与日志要展示它。
func (s *Store) StatePath() string { return s.statePath }

// ISOUTC 是 new Date(now).toISOString()：UTC、固定三位小数秒、以 Z 结尾。
// 账号表的 createdAt/updatedAt 由 accounts 子命令写，格式必须与 Node 版一致。
func ISOUTC(now time.Time) string { return isoUTC(now) }

// isoUTC 是内部实现，对外用 ISOUTC。
func isoUTC(now time.Time) string {
	return now.UTC().Format("2006-01-02T15:04:05.000Z")
}
