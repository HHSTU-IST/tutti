// Package golden 是跨语言契约测试的公共辅助：定位仓库、跑 Node 夹具、逐字节比对产物。
//
// 只给 _test.go 用，不参与任何运行时链路（因此它 import testing，正常代码不要引）。
// 阶段 1 的组卷契约（internal/exam）与阶段 2 的引擎契约（internal/banks）比的是同一件事——
// 「Go 的产物与 Node 的产物是不是同一串字节」，失败时要能一眼指出第一处不同，
// 所以这套辅助只留一份。
package golden

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// Repo 从调用方所在目录回到仓库根（internal/xxx -> ../..），并确认它真是仓库：
// 少了 go.mod 或 data/，比对就没有意义，直接判失败而不是拿半截路径去跑。
func Repo(t *testing.T) string {
	t.Helper()

	here, err := os.Getwd()
	if err != nil {
		t.Fatalf("取工作目录失败: %v", err)
	}

	root := filepath.Clean(filepath.Join(here, "..", ".."))
	for _, marker := range []string{"go.mod", "data"} {
		if _, err := os.Stat(filepath.Join(root, marker)); err != nil {
			t.Fatalf("%s 看起来不是仓库根（缺 %s）: %v", root, marker, err)
		}
	}
	return root
}

// Fixture 跑 scripts 下的 Node 夹具，把产物写进临时目录并返回它。
//
// 夹具不入库（见 internal/exam/contract_test.go 的说明：题库常改，提交黄金文件只会让每次改题
// 都要连带重生成），所以每次现跑。没有 node 时跳过——契约测试的前提本就是 Node ≥ 22.6 直接跑 .ts。
// args 追加在输出目录之后，供夹具自选范围（例如只跑某几门课）。
func Fixture(t *testing.T, script string, args ...string) string {
	t.Helper()

	node, err := exec.LookPath("node")
	if err != nil {
		t.Skip("没装 node，跳过与 Node 侧的逐字节比对（契约测试需要 Node ≥ 22.6 直接跑 .ts）")
	}

	out := t.TempDir()
	cmd := exec.Command(node, append([]string{script, out}, args...)...)
	cmd.Dir = Repo(t)
	if combined, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("跑 Node 夹具 %s 失败: %v\n%s", script, err, combined)
	}
	return out
}

// Read 读一份夹具产物，读不到就判失败。
func Read(t *testing.T, path string) string {
	t.Helper()

	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("读夹具产物失败: %v", err)
	}
	return string(raw)
}

// MustFile 拿目录里那份夹具产物与 Go 的产物逐字节比对。
func MustFile(t *testing.T, dir, name, got string) {
	t.Helper()

	Must(t, name, Read(t, filepath.Join(dir, name)), got)
}

// Must 逐字节比对两份文本，want 是 Node 的产物。
func Must(t *testing.T, name, want, got string) {
	t.Helper()

	if got == want {
		return
	}
	t.Errorf("%s 与 Node 不一致（Go %d 字节 / Node %d 字节）:\n%s", name, len(got), len(want), Diff(got, want))
}

// Diff 指出第一处不同的行，让失败可直接行动，而不是只看到「bytes differ」。
func Diff(got, want string) string {
	gotLines := strings.Split(got, "\n")
	wantLines := strings.Split(want, "\n")

	limit := len(gotLines)
	if len(wantLines) < limit {
		limit = len(wantLines)
	}
	for index := 0; index < limit; index++ {
		if gotLines[index] != wantLines[index] {
			return fmt.Sprintf("第一处不同在第 %d 行\n  Go:   %s\n  Node: %s",
				index+1, shorten(gotLines[index]), shorten(wantLines[index]))
		}
	}
	return fmt.Sprintf("行数不同：Go %d 行，Node %d 行", len(gotLines), len(wantLines))
}

// shorten 单行太长时截断：JSON 产物常是一整行几 KB，全贴出来会把失败信息埋掉。
func shorten(line string) string {
	if len(line) <= 200 {
		return line
	}
	return line[:200] + "…"
}
