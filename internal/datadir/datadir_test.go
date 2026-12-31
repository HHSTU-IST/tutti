package datadir

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// 契约：runtime-state.json 由历史 Node 版与 Go 版共写共读，字节必须一致。
// 这文件唯一的用途是「判这台机器有没有把目录留住」——两边各写一套格式，等于互相把对方的计数重置，
// 而它要防的恰恰是假信号。与 web/data-dir.ts 的实时差分比对随该文件删除（服务端已整体切到 Go），
// 落盘格式与提示文案钉成下面的字面量（Node 版实测产物）。

// baseMillis 是一个刻意带毫秒的启动时刻：ISO 文本精确到毫秒，整秒时间测不出格式差异。
const baseMillis = int64(1766400000123)

// nodeStateFormat 是 Node 版写出的 runtime-state.json 样例：Go 必须读得懂它并接着同一格式续写。
const nodeStateFormat = `{
  "firstBootAt": "2026-01-01T00:00:00.000Z",
  "lastBootAt": "2026-01-01T00:00:00.000Z",
  "boots": 1
}
`

// goStore 造一个把 TUTTI_DATA_DIR 指到 dir 的 Store。
func goStore(t *testing.T, dir string) *Store {
	t.Helper()

	t.Setenv("TUTTI_DATA_DIR", dir)
	store, err := New()
	if err != nil {
		t.Fatalf("解析数据目录失败: %v", err)
	}
	if store.Dir != dir {
		t.Fatalf("TUTTI_DATA_DIR 没生效：得到 %q，期望 %q", store.Dir, dir)
	}
	return store
}

func stateFile(t *testing.T, dir string) string {
	t.Helper()

	raw, err := os.ReadFile(filepath.Join(dir, "runtime-state.json"))
	if err != nil {
		t.Fatalf("读 runtime-state.json 失败: %v", err)
	}
	return string(raw)
}

func stepTime(index int) int64 { return baseMillis + int64(index)*3_600_000 + 7 }

// TestBootSequenceFormat 从空目录起各启动三次，逐次钉文件字节：
// 任何一处格式不同（缩进、键序、毫秒、结尾换行）都会红。
func TestBootSequenceFormat(t *testing.T) {
	dir := t.TempDir()
	store := goStore(t, dir)

	first := time.UnixMilli(stepTime(0)).UTC().Format("2006-01-02T15:04:05.000Z")
	for index := 0; index < 3; index++ {
		now := stepTime(index)
		got := store.MarkBoot(time.UnixMilli(now))

		last := time.UnixMilli(now).UTC().Format("2006-01-02T15:04:05.000Z")
		want := fmt.Sprintf("{\n  \"firstBootAt\": \"%s\",\n  \"lastBootAt\": \"%s\",\n  \"boots\": %d\n}\n", first, last, index+1)
		if gotFile := stateFile(t, dir); gotFile != want {
			t.Errorf("第 %d 次启动的 runtime-state.json 字节不同\nGot:\n%s\nWant:\n%s", index+1, gotFile, want)
		}
		if !got.Writable || got.Boots != float64(index+1) || got.FirstBootAt != first || got.LastBootAt != last {
			t.Errorf("第 %d 次启动：结果 %+v", index+1, got)
		}
	}

	// 首次启动时间必须钉在第一次，而不是每次刷新。
	if store.BootInfo().FirstBootAt != first {
		t.Errorf("firstBootAt 没钉在首次启动：%q", store.BootInfo().FirstBootAt)
	}
}

// TestMarkBootReadsNodeWrittenRecord Node 写下 boots=1 之后，Go 必须数到 2，
// 且 firstBootAt 原样保留——从 1 重数正是这块数据最怕的假信号。
func TestMarkBootReadsNodeWrittenRecord(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "runtime-state.json"), []byte(nodeStateFormat), 0o600); err != nil {
		t.Fatalf("预置 Node 格式记录失败: %v", err)
	}

	store := goStore(t, dir)
	second := store.MarkBoot(time.UnixMilli(stepTime(1)))
	if second.Boots != 2 {
		t.Fatalf("Go 在 Node 写的记录上数到 %v，应为 2", second.Boots)
	}
	if second.FirstBootAt != "2026-01-01T00:00:00.000Z" {
		t.Errorf("Go 改写了 firstBootAt：%q", second.FirstBootAt)
	}
}

// TestBootsKeepsNonInteger 钉住 `(Number(previous.boots) || 0) + 1` 的口径：
// 手改成 2.5 的记录，Node 写回 3.5；Go 若按整数截断就写 3。
func TestBootsKeepsNonInteger(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "runtime-state.json"),
		[]byte("{\n  \"firstBootAt\": \"2026-01-01T00:00:00.000Z\",\n  \"lastBootAt\": \"2026-01-01T00:00:00.000Z\",\n  \"boots\": 2.5\n}\n"), 0o600); err != nil {
		t.Fatalf("预置记录失败: %v", err)
	}

	store := goStore(t, dir)
	state := store.MarkBoot(time.UnixMilli(stepTime(1)))
	if math.Abs(state.Boots-3.5) > 1e-9 {
		t.Errorf("boots 累加为 %v，应为 3.5（JS 的 Number 不截断）", state.Boots)
	}
	if got := stateFile(t, dir); !json.Valid([]byte(got)) {
		t.Errorf("落盘内容不是合法 JSON: %s", got)
	}
}

// TestDeploymentWarnings 三条提示的触发条件、顺序与文案都钉成字面量：
// 这是给人看「这套部署该注意什么」的，措辞是审过稿的（审计 N12 就是文案长期漂移）。
func TestDeploymentWarnings(t *testing.T) {
	sharedQuiz := func(quizDir string) Warning {
		return Warning{
			Code: "quiz-shared-dir",
			Message: fmt.Sprintf("进行中的练习按会话 id 存在 %s：只存题号与选项顺序，正确答案不落盘。"+
				"多实例要把 TUTTI_DATA_DIR 指到同一持久化目录，否则各实例只认自己内存里那份，答题可能中途报「当前没有进行中的练习」。", quizDir),
		}
	}

	cases := []struct {
		storeKind string
		quizDir   string
		want      []Warning
	}{
		{"file", "/srv/tutti/quiz-progress", []Warning{sharedQuiz("/srv/tutti/quiz-progress")}},
		{"memory", "", []Warning{
			{
				Code:    "memory-session",
				Message: "会话只存进程内存：重启即全员掉线，多实例之间也不共享登录态。生产请设 TUTTI_SESSION_STORE=file 并让各实例共用同一 TUTTI_DATA_DIR。",
			},
			{
				Code:    "quiz-single-instance",
				Message: "内存会话下练习也只在单进程内存里：多实例做负载均衡时须开启会话粘滞（同一浏览器固定打到同一实例），否则答题可能中途报「当前没有进行中的练习」；重启后得重新组卷。",
			},
		}},
		// quizDir 缺失时的兜底路径也用占位串，不是真实 DATA_DIR。
		{"file", "", []Warning{sharedQuiz("<TUTTI_DATA_DIR>/quiz-progress")}},
	}

	for _, c := range cases {
		got := DeploymentWarnings(c.storeKind, c.quizDir)
		if len(got) != len(c.want) {
			t.Errorf("store=%s quizDir=%q：提示 %d 条，应为 %d 条", c.storeKind, c.quizDir, len(got), len(c.want))
			continue
		}
		for index := range c.want {
			if got[index] != c.want[index] {
				t.Errorf("store=%s 第 %d 条不同\nGot:  %+v\nWant: %+v", c.storeKind, index+1, got[index], c.want[index])
			}
		}
	}

	if got := DeploymentWarnings("file", ""); !strings.Contains(got[0].Message, "<TUTTI_DATA_DIR>/quiz-progress") {
		t.Errorf("quizDir 缺省时应回退到占位路径，实得：%s", got[0].Message)
	}
}
