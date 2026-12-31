package jsstr

import (
	"os/exec"
	"strconv"
	"testing"
)

// nodeSlice 让真实的 JS 引擎算 slice(0, end)，参数走 argv 而不是拼进脚本，避免引号与转义分歧。
func nodeSlice(t *testing.T, text string, end int) string {
	t.Helper()

	node, err := exec.LookPath("node")
	if err != nil {
		t.Skip("没装 node，跳过与 JS 原生 slice 的比对")
	}

	const script = "process.stdout.write(process.argv[1].slice(0, Number(process.argv[2])))"
	out, err := exec.Command(node, "-e", script, text, strconv.Itoa(end)).Output()
	if err != nil {
		t.Fatalf("跑 node 算 slice 失败: %v", err)
	}
	return string(out)
}

// TestSliceEndCountsUTF16Units 钉住「按 UTF-16 码元截断」：错题本限长比的是 JS 的 length，
// 换成按字节或按 rune 截，含增补平面字符的文本就会与 Node 版落盘不同。
func TestSliceEndCountsUTF16Units(t *testing.T) {
	cases := []struct {
		text string
		end  int
		want string
	}{
		{"题目内容", 2, "题目"},
		{"题目", 99, "题目"},
		{"abc", 0, ""},
		{"abc", -1, ""},
		// 😀 占两个码元：限长落在中间时整只丢掉（SliceEnd 注释里记了这处有意差异）。
		{"题😀目", 1, "题"},
		{"题😀目", 2, "题"},
		{"题😀目", 3, "题😀"},
		{"题😀目", 4, "题😀目"},
		{"😀😀", 3, "😀"},
	}
	for _, c := range cases {
		if got := SliceEnd(c.text, c.end); got != c.want {
			t.Errorf("SliceEnd(%q, %d) = %q，应为 %q", c.text, c.end, got, c.want)
		}
	}
}

// TestSliceEndMatchesNodeLength 拿 node 现算 slice 比对，把「码元数法」钉在真实 JS 引擎上而不是我的理解上。
//
// 唯一容许的分歧就是 SliceEnd 注释里那一条：JS 会在 astral 字符中间切出孤立代理项
// （经 stdout 交回 Go 手里是 U+FFFD），Go 的 string 装不下孤立代理项，只能在字符边界停住。
// 所以「切点落在 astral 字符内部」时允许 node 多出一个替换字符，其余必须逐字节相同。
func TestSliceEndMatchesNodeLength(t *testing.T) {
	samples := []string{"题目内容", "a😀b", "😀", "甲　乙 ", "emoji😀混合\U0001f600文本"}

	divergent := 0
	for _, sample := range samples {
		for end := 0; end <= len([]rune(sample))+2; end++ {
			got := SliceEnd(sample, end)
			want := nodeSlice(t, sample, end)
			if got == want {
				continue
			}
			if !cutsInsideAstral(sample, end) {
				t.Errorf("SliceEnd(%q, %d) = %q，node 得 %q（切点不在 astral 字符内部，不容许有差异）", sample, end, got, want)
				continue
			}
			if want != got+"\uFFFD" {
				t.Errorf("SliceEnd(%q, %d) = %q，node 得 %q（差异不止一个孤立代理项）", sample, end, got, want)
				continue
			}
			divergent++
		}
	}

	if divergent == 0 {
		t.Error("没有一个「切点落在 astral 字符内部」的样本，这条有意差异等于没跑到")
	}
	t.Logf("%d 个样本的截断点落在 astral 字符内部，Go 在字符边界停住（node 会切出孤立代理项）", divergent)
}

// cutsInsideAstral 判 end 这个码元位置是否落在某个增补平面字符的中间。
func cutsInsideAstral(text string, end int) bool {
	units := 0
	for _, r := range text {
		width := 1
		if r > 0xFFFF {
			width = 2
		}
		if units < end && end < units+width {
			return true
		}
		units += width
	}
	return false
}
