package exam

import (
	"encoding/json"
	"github.com/HHSTU-IST/tutti/internal/bank"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"github.com/HHSTU-IST/tutti/internal/golden"
	"github.com/HHSTU-IST/tutti/internal/jsrand"
)

// 契约测试：同一份题库、同一个确定性选择下，Go 出的卷必须与 Node 出的卷逐字节相同。
//
// 黄金文件不入库——每次现跑 Node 夹具生成。题库改动很频繁，把黄金卷提交进仓库
// 只会让每次改题都连带要求重生成，反而没人跑；现跑则永远跟当前题库对齐。
// 代价是需要本机有 node（仓库本来就要求 Node ≥ 22.6），没有时跳过并说明原因。
// 「怎么跑夹具、怎么比对字节」这套辅助与 internal/banks 的契约测试完全同形，
// 因此收在 internal/golden，这里只留包内的旧名字。

func repoRoot(t *testing.T) string { return golden.Repo(t) }

func nodeGoldens(t *testing.T) string { return golden.Fixture(t, "scripts/exam-golden.ts") }

func mustRead(t *testing.T, path string) string { return golden.Read(t, path) }

// firstLineDiff 指出第一处不同的行，让失败可直接行动，而不是只看到「bytes differ」。
func firstLineDiff(got, want string) string { return golden.Diff(got, want) }

type goldenCounts struct {
	Single int `json:"single"`
	Judge  int `json:"judge"`
	Fill   int `json:"fill"`
	Calc   int `json:"calc"`
	Essay  int `json:"essay"`
}

type goldenEntry struct {
	CourseCode string       `json:"courseCode"`
	Version    string       `json:"version"`
	BaseName   string       `json:"baseName"`
	Counts     goldenCounts `json:"counts"`
	Formatted  bool         `json:"formatted"`
}

func readManifest(t *testing.T, dir string) []goldenEntry {
	t.Helper()

	raw, err := os.ReadFile(filepath.Join(dir, "manifest.json"))
	if err != nil {
		t.Fatalf("读夹具清单失败: %v", err)
	}

	var entries []goldenEntry
	if err := json.Unmarshal(raw, &entries); err != nil {
		t.Fatalf("夹具清单格式不合法: %v", err)
	}
	if len(entries) == 0 {
		t.Fatal("夹具清单为空")
	}
	return entries
}

// assemblePaper 按夹具条目重跑一次 Go 组卷：随机数钉成 0，卷别取夹具给的 A/B。
// 三个比对用例（卷面、排版、打印页）都从这里取，免得「夹具怎么喂给 Go」这件事有三份说法。
func assemblePaper(t *testing.T, root string, entry goldenEntry) (*Result, *Spec) {
	t.Helper()

	fillPerTopic, ok := CourseFillPerTopic[entry.CourseCode]
	if !ok {
		t.Fatalf("Go 侧没有登记课程 %s 的 fillPerTopic，与 scripts/exam-courses.ts 脱节了", entry.CourseCode)
	}

	generator, err := New(bank.Dir(root), entry.CourseCode, fillPerTopic)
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
	return result, spec
}

// TestPaperByteIdenticalToNode 对每门课的 A/B 两卷比对试卷与答案卷。
func TestPaperByteIdenticalToNode(t *testing.T) {
	root := repoRoot(t)
	dir := nodeGoldens(t)

	for _, entry := range readManifest(t, dir) {
		t.Run(entry.BaseName, func(t *testing.T) {
			result, spec := assemblePaper(t, root, entry)

			if got := MakePaperFileName(spec, entry.Version); got != entry.BaseName {
				t.Errorf("文件名主干不同：Go %q，Node %q", got, entry.BaseName)
			}

			wantPaper := mustRead(t, filepath.Join(dir, entry.BaseName+".paper.md"))
			if result.Paper != wantPaper {
				t.Errorf("试卷正文与 Node 不一致（Go %d 字节 / Node %d 字节）:\n%s",
					len(result.Paper), len(wantPaper), firstLineDiff(result.Paper, wantPaper))
			}

			wantAnswer := mustRead(t, filepath.Join(dir, entry.BaseName+".answer.md"))
			if result.Answer != wantAnswer {
				t.Errorf("答案卷与 Node 不一致（Go %d 字节 / Node %d 字节）:\n%s",
					len(result.Answer), len(wantAnswer), firstLineDiff(result.Answer, wantAnswer))
			}

			counts := result.Counts
			want := entry.Counts
			if counts != (Counts{want.Single, want.Judge, want.Fill, want.Calc, want.Essay}) {
				t.Errorf("题量不同：Go %+v，Node %+v", counts, want)
			}
		})
	}
}

// TestNodePicksSameQuestionsAsZeroRand 钉住夹具的确定性前提：Node 端把 Math.random 钉成 0 之后，
// 两次跑夹具的产物必须完全一致，否则上面的逐字节比对就是在比随机数。
func TestGoldensAreDeterministic(t *testing.T) {
	root := repoRoot(t)
	node, err := exec.LookPath("node")
	if err != nil {
		t.Skip("没装 node，跳过夹具确定性检查")
	}

	first := nodeGoldens(t)
	second := t.TempDir()
	cmd := exec.Command(node, "scripts/exam-golden.ts", second)
	cmd.Dir = root
	if combined, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("第二次跑夹具失败: %v\n%s", err, combined)
	}

	for _, entry := range readManifest(t, first) {
		for _, suffix := range []string{".paper.md", ".answer.md", ".print.html"} {
			name := entry.BaseName + suffix
			if a, b := mustRead(t, filepath.Join(first, name)), mustRead(t, filepath.Join(second, name)); a != b {
				t.Fatalf("%s 两次夹具结果不同，夹具没有钉死随机性:\n%s", name, firstLineDiff(a, b))
			}
		}
	}
}

// TestPrintHTMLByteIdenticalToNode 比自包含打印页：那是发行版里唯一不借外部工具就能出的排版产物，
// 也是 JS 正则与 RE2 差异最容易现形的一段（字符类里的 \s 认不认全角空格、trim 的边界）。
func TestPrintHTMLByteIdenticalToNode(t *testing.T) {
	root := repoRoot(t)
	dir := nodeGoldens(t)

	for _, entry := range readManifest(t, dir) {
		t.Run(entry.BaseName, func(t *testing.T) {
			result, spec := assemblePaper(t, root, entry)

			got := RenderPrintableHTML(result.Paper, result.Answer, spec.CourseName+"（"+entry.Version+"卷）")
			want := mustRead(t, filepath.Join(dir, entry.BaseName+".print.html"))
			if got != want {
				t.Errorf("打印页与 Node 不一致（Go %d 字节 / Node %d 字节）:\n%s",
					len(got), len(want), firstLineDiff(got, want))
			}
		})
	}
}
