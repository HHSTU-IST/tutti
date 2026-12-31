package exam

import (
	"github.com/HHSTU-IST/tutti/internal/bank"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/HHSTU-IST/tutti/internal/jsrand"
)

// TestZeroRandMatchesJSIndexMath 钉住契约测试的前提：把随机数钉成 0 之后，
// 两侧的下标运算必须退化成一模一样的选择。JS 侧是
// shuffle: randomIndex = floor(rand() * (i+1))；pickRandomMany: j = i + floor(rand() * (len-i))。
// rand() 恒为 0 时前者恒取 0、后者恒取 i，所以抽取结果就是原序前缀、打乱结果就是把每个位置换到 0。
func TestZeroRandMatchesJSIndexMath(t *testing.T) {
	list := []string{"a", "b", "c", "d"}

	if got := jsrand.PickRandomMany(list, 3, jsrand.ZeroRand); strings.Join(got, "") != "abc" {
		t.Errorf("ZeroRand 下 pickRandomMany 应取原序前缀，实际 %v", got)
	}
	if got := jsrand.PickRandomMany(list, 99, jsrand.ZeroRand); strings.Join(got, "") != "abcd" {
		t.Errorf("count 超过长度时应截到全长，实际 %v", got)
	}
	if got := jsrand.PickRandomMany(list, 0, jsrand.ZeroRand); len(got) != 0 {
		t.Errorf("count 为 0 应返回空，实际 %v", got)
	}

	// i 从 3 递减到 1，每轮与 0 号位交换：[a b c d] -> [d b c a] -> [c b d a] -> [b c d a]。
	if got := jsrand.Shuffle(list, jsrand.ZeroRand); strings.Join(got, "") != "bcda" {
		t.Errorf("ZeroRand 下 shuffle 应逐位与 0 号位交换，实际 %v", got)
	}
}

func TestCompactQuestionSectionsRenumbers(t *testing.T) {
	text := strings.Join([]string{
		"# 抬头",
		"",
		"## 注意事项",
		"",
		"1. 分卷制。",
		"",
		"## 一、单项选择题（每小题1分，共2分）",
		"",
		"1. 甲",
		"",
		"## 二、判断题（每小题1分，共0分）",
		"",
		"## 三、填空题（每小题1分，共1分）",
		"",
		"1. 乙",
		"",
		"## 四、计算题（每小题15分，共0分）",
		"",
		"## 五、简答题（每小题10分，共10分）",
		"",
		"1. 丙",
	}, "\n")

	got := CompactQuestionSections(text)

	if strings.Contains(got, "判断题") || strings.Contains(got, "计算题") {
		t.Errorf("空大题应整段丢弃，实际保留：\n%s", got)
	}
	for _, want := range []string{"## 一、单项选择题", "## 二、填空题", "## 三、简答题", "## 注意事项"} {
		if !strings.Contains(got, want) {
			t.Errorf("缺少 %q，实际：\n%s", want, got)
		}
	}
	if strings.Contains(got, "## 四、") || strings.Contains(got, "## 五、") {
		t.Errorf("序号没排连续：\n%s", got)
	}
}

// TestCompactQuestionSectionsKeepsFullPaperByteIdentical 钉住「各段都有内容时逐字符不变」：
// ml/cv 的既有回归依赖这条，任何顺手做的空白重排都会被这里挡住。
func TestCompactQuestionSectionsKeepsFullPaperByteIdentical(t *testing.T) {
	text := strings.Join([]string{
		"## 一、单项选择题（每小题1分，共1分）",
		"",
		"1. 甲",
		"",
		"## 二、判断题（每小题1分，共1分）",
		"",
		"1. 乙( )",
	}, "\n")

	if got := CompactQuestionSections(text); got != text {
		t.Errorf("内容齐全时输出应逐字符不变：\nGot:  %q\nWant: %q", got, text)
	}
}

func TestNormalizeLayoutValidates(t *testing.T) {
	cases := []struct {
		name    string
		raw     string
		wantErr bool
	}{
		{"键名拼错", `{"singleCont": 30}`, true},
		{"题量为负", `{"singleCount": -5}`, true},
		{"题量写成小数", `{"singleCount": 10.5}`, true},
		{"分值写成汉字", `{"singleScore": "三"}`, true},
		{"分值小于 1", `{"singleScore": 0}`, true},
		{"分值不是 0.5 的倍数", `{"singleScore": 0.1}`, true},
		{"1.5 分每题是合法的", `{"singleScore": 1.5}`, false},
		{"未写的字段沿用默认", `{}`, false},
	}

	for _, item := range cases {
		t.Run(item.name, func(t *testing.T) {
			layout, err := NormalizeLayout([]byte(item.raw), "unit-test")
			if item.wantErr {
				if err == nil {
					t.Fatalf("非法 layout %s 应报错，却通过并得到 %+v", item.raw, layout)
				}
				return
			}
			if err != nil {
				t.Fatalf("合法 layout %s 不该报错: %v", item.raw, err)
			}
			if layout.Count["single"] != 20 && item.raw == "{}" {
				t.Errorf("未覆盖时题量应沿用默认 20，实际 %d", layout.Count["single"])
			}
			if item.raw == `{"singleScore": 1.5}` && layout.Score["single"] != 1.5 {
				t.Errorf("singleScore 应为 1.5，实际 %v", layout.Score["single"])
			}
		})
	}
}

func TestEnsureLatexBlankLines(t *testing.T) {
	text := "正文\n$x^2$ 公式\n下一行\n\n已有空行\n普通行"
	got := EnsureLatexBlankLines(text)

	want := "正文\n$x^2$ 公式\n\n下一行\n\n已有空行\n普通行"
	if got != want {
		t.Errorf(" LaTeX 空行不符：\nGot:  %q\nWant: %q", got, want)
	}

	// 末行是公式时不再追加尾随空行（下一行不存在即视为已有空行）。
	if got := EnsureLatexBlankLines("一行\n$y$"); got != "一行\n$y$" {
		t.Errorf("末行为公式时不该加尾随空行，实际 %q", got)
	}
}

func TestResolveOutputPathsKeepsPaperAndAnswerPaired(t *testing.T) {
	dir := t.TempDir()
	base := "unit-2026-1-A"

	// 试卷与答案卷共用同一个空号：先占掉答案卷，原名就不该再用。
	if err := os.WriteFile(filepath.Join(dir, base+"k.md"), []byte("旧答案"), 0o644); err != nil {
		t.Fatalf("预置文件失败: %v", err)
	}

	paper, answer, err := ResolveOutputPaths(base, dir, 100)
	if err != nil {
		t.Fatalf("挑序号失败: %v", err)
	}
	if filepath.Base(paper) != base+"_1.md" || filepath.Base(answer) != base+"_1k.md" {
		t.Errorf("应错到 _1 且两卷同序号，实际 %s / %s", paper, answer)
	}
}

// TestFormattedMarkdownMatchesNode 比排版后的产物：rumdl 排版加 LaTeX 空行才是真正落盘的字节，
// 光比 makePaper 证不了发布产物一致。黄金文件由 Node 侧调同一个 rumdl 生成，缺 rumdl 时跳过。
func TestFormattedMarkdownMatchesNode(t *testing.T) {
	root := repoRoot(t)
	dir := nodeGoldens(t)

	compared := 0
	for _, entry := range readManifest(t, dir) {
		if !entry.Formatted {
			continue
		}
		compared++

		t.Run(entry.BaseName, func(t *testing.T) {
			generator, err := New(bank.Dir(root), entry.CourseCode, CourseFillPerTopic[entry.CourseCode])
			if err != nil {
				t.Fatalf("装配组卷器失败: %v", err)
			}
			generator.Rand = jsrand.ZeroRand

			spec, err := generator.LoadExamSpec("")
			if err != nil {
				t.Fatalf("解析考试配置失败: %v", err)
			}
			spec.PaperVersion = entry.Version
			spec.VersionRaw = entry.Version

			result, err := generator.MakePaper(spec)
			if err != nil {
				t.Fatalf("组卷失败: %v", err)
			}

			got, err := FormatMarkdown(result.Paper)
			if err != nil {
				t.Fatalf("Go 侧排版失败: %v", err)
			}

			want := mustRead(t, filepath.Join(dir, entry.BaseName+".paper.fmt.md"))
			if got != want {
				t.Errorf("排版后的试卷与 Node 不一致（Go %d 字节 / Node %d 字节）:\n%s",
					len(got), len(want), firstLineDiff(got, want))
			}
		})
	}

	if compared == 0 {
		t.Skip("Node 夹具没产出排版产物（本机没装 rumdl），跳过")
	}
}
