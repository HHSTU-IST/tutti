package examexport

import (
	"encoding/json"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"

	"github.com/HHSTU-IST/tutti/internal/bank"
	"github.com/HHSTU-IST/tutti/internal/banks"
	"github.com/HHSTU-IST/tutti/internal/golden"
	"github.com/HHSTU-IST/tutti/internal/jsjson"
	"github.com/HHSTU-IST/tutti/internal/jsrand"
)

// 契约测试：把 web/exam-export.ts 真的跑一遍，与 Go 版逐字节比。
//
// 出卷这条路是发行版里最容易「看着能用、其实换个人就崩」的一段：卷面文本全部来自输入框，
// 文件名与抬头又必须两边一致。比整份 JSON 文本而不是比零散字段，是因为响应体的字节本身就是
// 前端要消费的东西——键序、数字格式、null 与缺键的差别都在里面。

// outcome 是一条用例的结果：kind 是 ok / err400 / err，text 仅在有可比意义时有值。
// 用 \x00 分隔，中文报错里不会出现它。
type outcome struct{ kind, text string }

func (o outcome) String() string { return o.kind + "\x00" + o.text }

const nodeScript = `
Math.random = () => 0;
const examExport = require("./web/exam-export.ts");
const cases = JSON.parse(process.env.TUTTI_CASES);
const SEP = "\u0000";
const list = (name) => cases[name] || [];

// 400 是「用户填错」，报错文本会原样回给浏览器，必须逐字节对上；
// 其余错误是服务端自己的故障，两侧只回一句通用提示，所以只比成败。
function run(fn) {
  try {
    return ["ok", fn()].join(SEP);
  } catch (error) {
    const status = error && Number.isInteger(error.status) ? error.status : null;
    if (status === 400) {
      return ["err400", String(error.message || "")].join(SEP);
    }
    return ["err", ""].join(SEP);
  }
}

process.stdout.write(JSON.stringify({
  sanitize: list("sanitize").map((item) => run(() => JSON.stringify(
    examExport.sanitizeLabel(item.value, { max: item.max, label: item.label })))),
  apply: list("apply").map((item) => run(() => JSON.stringify(
    examExport.applyGrade(item.major, item.grade)))),
  grades: list("grades").map((item) => run(() => JSON.stringify(
    examExport.gradeCandidates((item.majors || []).map((major) => ({ targetMajor: major })), item.year)))),
  baseName: list("baseName").map((item) => run(() => JSON.stringify(
    examExport.buildFileBaseName({
      courseCode: item.courseCode,
      yearRaw: item.yearRaw,
      termRaw: item.termRaw,
      version: item.version,
    })))),
  candidates: run(() => JSON.stringify(examExport.examCandidates({ now: new Date(cases.now) }))),
  papers: list("papers").map((item) => run(() => JSON.stringify(examExport.buildExamPaper(item.body)))),
}));
`

type cases struct {
	Sanitize []sanitizeCase `json:"sanitize,omitempty"`
	Apply    []applyCase    `json:"apply,omitempty"`
	Grades   []gradesCase   `json:"grades,omitempty"`
	BaseName []baseNameCase `json:"baseName,omitempty"`
	Papers   []paperCase    `json:"papers,omitempty"`
	Now      int64          `json:"now,omitempty"`
}

type sanitizeCase struct {
	Value json.RawMessage `json:"value,omitempty"`
	Max   int             `json:"max"`
	Label string          `json:"label"`
}

type applyCase struct {
	Major json.RawMessage `json:"major"`
	Grade string          `json:"grade"`
}

type gradesCase struct {
	Majors []string `json:"majors"`
	Year   int      `json:"year"`
}

type baseNameCase struct {
	CourseCode string  `json:"courseCode"`
	YearRaw    float64 `json:"yearRaw"`
	TermRaw    float64 `json:"termRaw"`
	Version    string  `json:"version"`
}

type paperCase struct {
	Name string                     `json:"-"`
	Body map[string]json.RawMessage `json:"body"`
}

type nodeOutput struct {
	Sanitize   []string `json:"sanitize"`
	Apply      []string `json:"apply"`
	Grades     []string `json:"grades"`
	BaseName   []string `json:"baseName"`
	Candidates string   `json:"candidates"`
	Papers     []string `json:"papers"`
}

// raw 直接给一段 JSON 原文，省去每处都要写 json.RawMessage 转换。
func raw(text string) json.RawMessage { return json.RawMessage(text) }

func mustRunNode(t *testing.T, input cases) nodeOutput {
	t.Helper()

	node, err := exec.LookPath("node")
	if err != nil {
		t.Skip("没装 node，跳过与 web/exam-export.ts 的逐字节比对")
	}

	encoded, err := json.Marshal(input)
	if err != nil {
		t.Fatalf("编码用例失败: %v", err)
	}

	cmd := exec.Command(node, "-e", nodeScript)
	cmd.Dir = golden.Repo(t)
	// 夹具的告警走 stderr，单独收着才不会混进要比对的 JSON。
	var stderr strings.Builder
	cmd.Stderr = &stderr
	cmd.Env = append(os.Environ(), "TUTTI_CASES="+string(encoded))
	out, err := cmd.Output()
	if err != nil {
		t.Fatalf("跑 Node 出卷失败: %v\n%s", err, stderr.String())
	}

	var output nodeOutput
	if err := json.Unmarshal(out, &output); err != nil {
		t.Fatalf("Node 输出不是合法 JSON: %v\n%s", err, clip(string(out)))
	}
	return output
}

func clip(text string) string {
	if len(text) > 400 {
		return text[:400] + "…"
	}
	return text
}

func mustService(t *testing.T) *Service {
	t.Helper()

	src := bank.Dir(golden.Repo(t))
	service, err := banks.New(src)
	if err != nil {
		t.Fatalf("读题库目录失败: %v", err)
	}

	exporter := New(src, service)
	exporter.Rand = jsrand.ZeroRand
	return exporter
}

// compare 逐条比对两侧结果。kind 为 err（非 400 的服务端故障）时只比成败：
// 那类 message 从不回给浏览器，两侧措辞本就不同。
func compare(t *testing.T, name string, want []string, got []outcome) {
	t.Helper()

	if len(want) != len(got) {
		t.Fatalf("%s 用例数不同：Node %d 条，Go %d 条", name, len(want), len(got))
	}
	for index, item := range want {
		if got[index].String() == item {
			continue
		}
		if strings.HasPrefix(item, "err\x00") && got[index].kind == "err" {
			continue
		}
		t.Errorf("%s 第 %d 条与 Node 不一致\nGo:   %s\nNode: %s",
			name, index+1, clip(got[index].String()), clip(item))
	}
}

func TestPureHelpersMatchNode(t *testing.T) {
	long := strings.Repeat("一二三四五六七八九十", 4) // 40 码元，正好卡上限
	emoji21 := strings.Repeat("😀", 21)      // 42 码元：按 rune 数只有 21，判不出超长

	input := cases{
		Sanitize: []sanitizeCase{
			{Value: raw(`"  Python   程序设计 "`), Max: 40, Label: "课程名称"},
			{Value: raw(`"2024级\t普本\n计算机"`), Max: 60, Label: "适用对象"},
			{Value: raw("\"# 标题 *星* `码` <tag> |pipe| [br]\""), Max: 60, Label: "试卷代码"},
			{Value: raw(`"{{singleQuestions}} 残留"`), Max: 60, Label: "课程名称"},
			{Value: raw("\"　全角\u00a0空格 零宽\ufeff\""), Max: 60, Label: "课程名称"},
			{Value: raw(`"` + long + `"`), Max: 40, Label: "课程名称"},
			{Value: raw(`"` + long + `多"`), Max: 40, Label: "课程名称"},
			{Value: raw("null"), Max: 40, Label: "课程名称"},
			{Max: 40, Label: "课程名称"},
			{Value: raw("false"), Max: 40, Label: "课程名称"},
			{Value: raw("0"), Max: 40, Label: "课程名称"},
			{Value: raw(`["a","b"]`), Max: 40, Label: "课程名称"},
			{Value: raw(`{"k":1}`), Max: 40, Label: "课程名称"},
			{Value: raw(`"` + emoji21 + `"`), Max: 40, Label: "课程名称"},
			{Value: raw("\"😀del\u007f保留\""), Max: 60, Label: "适用对象"},
		},
		Apply: []applyCase{
			{Major: raw(`"2024级普本智能科学与技术"`), Grade: "2026级"},
			{Major: raw("null"), Grade: "2026级"},
			{Major: raw(`"普本无年份"`), Grade: "2026级"},
			{Major: raw(`"2024级普本"`), Grade: ""},
			{Major: raw("\"😀2024级普本\""), Grade: "2026级"},
			{Major: raw(`"2024级2025级普本"`), Grade: "2026级"},
		},
		Grades: []gradesCase{
			{Majors: []string{"2024级普本", "", "无年份", "0000级", "😀2031级计科"}, Year: 2026},
			{Majors: []string{}, Year: 2000},
		},
		BaseName: []baseNameCase{
			{CourseCode: "py", YearRaw: 2026, TermRaw: 1, Version: "A"},
			{CourseCode: "408-al", YearRaw: 2026, TermRaw: 2, Version: "b"},
			{CourseCode: "408-nw", YearRaw: 2026.5, TermRaw: 1, Version: "c"},
			{CourseCode: "PY 1", YearRaw: 2026, TermRaw: 2, Version: "AB"},
			{CourseCode: "ai-cv", YearRaw: 2026, TermRaw: 2, Version: "1"},
			{CourseCode: "ai-ml", YearRaw: 2026, TermRaw: 2, Version: ""},
		},
	}

	output := mustRunNode(t, input)

	gotSanitize := make([]outcome, 0, len(input.Sanitize))
	for _, item := range input.Sanitize {
		text, err := SanitizeLabel(item.Value, item.Max, item.Label)
		gotSanitize = append(gotSanitize, fromError(err, func() string { return mustJSON(t, text) }))
	}
	compare(t, "sanitizeLabel", output.Sanitize, gotSanitize)

	gotApply := make([]outcome, 0, len(input.Apply))
	for _, item := range input.Apply {
		var major *string
		if err := json.Unmarshal(item.Major, &major); err != nil {
			t.Fatalf("夹具里的 major 既不是字符串也不是 null: %v", err)
		}
		gotApply = append(gotApply, okJSON(t, ApplyGrade(major, item.Grade)))
	}
	compare(t, "applyGrade", output.Apply, gotApply)

	gotGrades := make([]outcome, 0, len(input.Grades))
	for _, item := range input.Grades {
		gotGrades = append(gotGrades, okJSON(t, GradeCandidates(item.Majors, item.Year)))
	}
	compare(t, "gradeCandidates", output.Grades, gotGrades)

	gotBaseName := make([]outcome, 0, len(input.BaseName))
	for _, item := range input.BaseName {
		gotBaseName = append(gotBaseName, okJSON(t,
			BuildFileBaseName(item.CourseCode, item.YearRaw, item.TermRaw, item.Version)))
	}
	compare(t, "buildFileBaseName", output.BaseName, gotBaseName)
}

func TestCandidatesByteIdenticalToNode(t *testing.T) {
	// 年份按本地时区取，与 Node 的 new Date(ms).getFullYear() 同口径。
	const nowMS = int64(1767225600000)
	output := mustRunNode(t, cases{Now: nowMS})

	got, err := mustService(t).Candidates(time.UnixMilli(nowMS))
	if err != nil {
		t.Fatalf("Go 侧算候选清单失败: %v", err)
	}

	want := decodeOutcome(t, output.Candidates)
	text := jsjson.Encode(got)
	if want.kind != "ok" {
		t.Fatalf("Node 侧算候选清单失败: %s", want.text)
	}
	if text != want.text {
		t.Errorf("候选清单与 Node 不一致（Go %d 字节 / Node %d 字节）:\n%s",
			len(text), len(want.text), golden.Diff(text, want.text))
	}
}

func TestBuildExamPaperByteIdenticalToNode(t *testing.T) {
	input := cases{
		Papers: []paperCase{
			{Name: "只给课程码", Body: map[string]json.RawMessage{"courseCode": raw(`"py"`)}},
			{Name: "全字段", Body: map[string]json.RawMessage{
				"courseCode":  raw(`"ai-ml"`),
				"templateKey": raw(`"machine-learning"`),
				"courseName":  raw(`"  机器学习  导论 "`),
				"paperCode":   raw(`"X-1"`),
				"grade":       raw(`"2023级"`),
				"yearRaw":     raw(`"2024"`),
				"termRaw":     raw(`2`),
				"version":     raw(`"b"`),
			}},
			{Name: "年级是数字", Body: map[string]json.RawMessage{
				"courseCode": raw(`"408-al"`),
				"grade":      raw(`2027`),
			}},
			{Name: "课程未登记", Body: map[string]json.RawMessage{"courseCode": raw(`"no-such"`)}},
			{Name: "没选课程", Body: map[string]json.RawMessage{"courseCode": raw(`"  "`)}},
			{Name: "模板不属于该课", Body: map[string]json.RawMessage{
				"courseCode":  raw(`"py"`),
				"templateKey": raw(`"machine-learning"`),
			}},
			{Name: "模板不存在", Body: map[string]json.RawMessage{
				"courseCode":  raw(`"py"`),
				"templateKey": raw(`"no-such-template"`),
			}},
			{Name: "学年越界", Body: map[string]json.RawMessage{
				"courseCode": raw(`"py"`), "yearRaw": raw(`1999`),
			}},
			{Name: "学年填 0", Body: map[string]json.RawMessage{
				"courseCode": raw(`"py"`), "yearRaw": raw(`0`),
			}},
			{Name: "学年空串退回模板", Body: map[string]json.RawMessage{
				"courseCode": raw(`"py"`), "yearRaw": raw(`"  "`),
			}},
			{Name: "学期三", Body: map[string]json.RawMessage{
				"courseCode": raw(`"py"`), "termRaw": raw(`3`),
			}},
			{Name: "卷别 C", Body: map[string]json.RawMessage{
				"courseCode": raw(`"py"`), "version": raw(`"C"`),
			}},
			{Name: "年级无数字", Body: map[string]json.RawMessage{
				"courseCode": raw(`"py"`), "grade": raw(`"大二"`),
			}},
			{Name: "年级超范围", Body: map[string]json.RawMessage{
				"courseCode": raw(`"py"`), "grade": raw(`"1999级"`),
			}},
			{Name: "课程名过长", Body: map[string]json.RawMessage{
				"courseCode": raw(`"py"`),
				"courseName": raw(`"` + strings.Repeat("程", 41) + `"`),
			}},
			{Name: "课程名换成 emoji", Body: map[string]json.RawMessage{
				"courseCode": raw(`"py"`),
				"courseName": raw(`"` + strings.Repeat("😀", 20) + `"`),
			}},
			{Name: "大小写与空白课程码", Body: map[string]json.RawMessage{
				"courseCode": raw(`" 408-OS "`),
			}},
			{Name: "请求里塞题量", Body: map[string]json.RawMessage{
				"courseCode": raw(`"py"`),
				"layout":     raw(`{"singleCount":5000}`),
			}},
			{Name: "课程码给数字", Body: map[string]json.RawMessage{"courseCode": raw(`123`)}},
		},
	}
	output := mustRunNode(t, input)

	service := mustService(t)
	got := make([]outcome, 0, len(input.Papers))
	for _, item := range input.Papers {
		paper, err := service.BuildExamPaper(item.Body)
		got = append(got, fromError(err, func() string { return jsjson.Encode(paper.Node()) }))
	}

	if len(output.Papers) != len(got) {
		t.Fatalf("出卷用例数不同：Node %d 条，Go %d 条", len(output.Papers), len(got))
	}
	for index, item := range output.Papers {
		if item == got[index].String() || (strings.HasPrefix(item, "err\x00") && got[index].kind == "err") {
			continue
		}
		t.Errorf("出卷用例「%s」与 Node 不一致\nGo:   %s\nNode: %s",
			input.Papers[index].Name, clip(got[index].String()), clip(item))
	}
}

func fromError(err error, value func() string) outcome {
	if err != nil {
		if input, ok := err.(*InputError); ok {
			return outcome{kind: "err400", text: input.Message}
		}
		return outcome{kind: "err"}
	}
	return outcome{kind: "ok", text: value()}
}

func okJSON(t *testing.T, value any) outcome {
	t.Helper()
	return outcome{kind: "ok", text: mustJSON(t, value)}
}

func mustJSON(t *testing.T, value any) string {
	t.Helper()

	text, err := json.Marshal(value)
	if err != nil {
		t.Fatalf("编码比对值失败: %v", err)
	}
	return string(text)
}

func decodeOutcome(t *testing.T, line string) outcome {
	t.Helper()

	parts := strings.SplitN(line, "\x00", 2)
	if len(parts) != 2 {
		t.Fatalf("Node 结果缺少分隔符: %q", clip(line))
	}
	return outcome{kind: parts[0], text: parts[1]}
}

func TestStripControlCharsKeepsPrintable(t *testing.T) {
	if got := StripControlChars("a\tb\nc\u007fd"); got != "a b c d" {
		t.Errorf("控制字符没换成空格: %q", got)
	}
	if got := StripControlChars(""); got != "" {
		t.Errorf("空串应原样返回: %q", got)
	}
}
