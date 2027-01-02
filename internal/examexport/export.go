// Package examexport 是 web/exam-export.ts 的 Go 版：导出试卷的候选清单与「按表单出一份卷」。
//
// 三条设计约束照抄 Node 侧，它们是这个接口不被玩坏的前提：
//  1. 只出 Markdown 加自包含 HTML，不出 docx——Word 链路要 spawn pandoc，与「拷走就能用」冲突。
//  2. 题量与分值只取自 templates/examif.json 的 layout，不接受请求覆盖，否则任何人都能要一份
//     「单选 5000 道」的卷子把进程拖死。
//  3. 卷面文本来自输入框，统一过 sanitizeLabel；下载文件名只由服务端白名单字段拼接。
//
// 响应体的键序与 Node 的字面量一致（见 Paper.Node）：这个包产出的 JSON 文本就是接口响应体的字节。
package examexport

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	mrand "math/rand/v2"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/HHSTU-IST/tutti/internal/bank"
	"github.com/HHSTU-IST/tutti/internal/banks"
	"github.com/HHSTU-IST/tutti/internal/exam"
	"github.com/HHSTU-IST/tutti/internal/exportformats"
	"github.com/HHSTU-IST/tutti/internal/jsjson"
	"github.com/HHSTU-IST/tutti/internal/jsonorder"
	"github.com/HHSTU-IST/tutti/internal/jsrand"
	"github.com/HHSTU-IST/tutti/internal/jsstr"
)

// 卷面字段的长度上限（UTF-16 码元），与 Node 侧同名常量一致。
const (
	maxCourseName = 40
	maxPaperCode  = 32
	maxTarget     = 60
)

// InputError 对应 ExamExportError：参数不合法，路由按 400 把中文原因原样回给浏览器。
// 其余错误（题库读不出、examif 配置坏了）是服务端自己的故障，只进日志，
// 不把 message 回出去——那里面常带部署机的绝对路径。
type InputError struct{ Message string }

func (e *InputError) Error() string { return e.Message }

// Status 是路由要回的状态码，与 Node 侧的 error.status 同义。
func (e *InputError) Status() int { return 400 }

func badRequest(format string, args ...any) error {
	return &InputError{Message: fmt.Sprintf(format, args...)}
}

// template 是 listExamTemplates 的一条：node 是回给前端的原样对象，
// 另两个字段是后端筛候选时要比的文本。
type template struct {
	key         string
	courseCode  string
	targetMajor string
	node        *jsjson.Obj
}

// Service 是导出试卷的服务端入口：题库来源 + 课程目录 + 组卷器缓存。
type Service struct {
	src   bank.Source
	banks *banks.Service
	// Rand 是抽题与打乱选项的随机数源；契约测试两侧统一钉成 jsrand.ZeroRand。
	Rand jsrand.Rand
	// Formats 是自定义导出格式的存储；未装配时只有内置「黄河科技学院」格式可用。
	Formats *exportformats.Store

	mu         sync.Mutex
	examif     *exam.Examif
	templates  []template
	generators map[string]*exam.Generator
}

// New 装配导出服务。examif 与 Node 一样按需用：配置坏了只让出卷接口报错，
// 不该把整个服务拖到起不来。
func New(src bank.Source, service *banks.Service) *Service {
	return &Service{src: src, banks: service, Rand: mrand.Float64, generators: map[string]*exam.Generator{}}
}

// Candidates 是 GUI 的候选清单：课程 / 模板 / 年级 / 卷别。
//
// 只有同时「有题库」且「在 exam-courses 登记了组卷参数」的课程才可导出，缺任何一样都在
// courses 里不可见（templateKeys 为空），避免选了必报错的课。
// 年级按 now 的本地年份算，与 Node 的 new Date().getFullYear() 同口径。
func (s *Service) Candidates(now time.Time) (*jsjson.Obj, error) {
	templates, err := s.listTemplates()
	if err != nil {
		return nil, err
	}

	exportable := map[string]bool{}
	courses := jsjson.NewArr()
	for _, course := range s.banks.Courses() {
		if _, registered := exam.CourseFillPerTopic[course.ID]; !registered {
			continue
		}

		keys := jsjson.NewArr()
		for _, item := range templates {
			if item.courseCode == course.ID {
				keys.Push(jsjson.Str(item.key))
			}
		}
		if keys.Len() == 0 {
			continue
		}

		_, questionTotal := bank.Summarize(course.Topics)
		courses.Push(jsjson.NewObj().
			SetString("id", course.ID).
			SetString("title", course.TitleOrDefault(course.ID)).
			SetInt("questionTotal", questionTotal).
			Set("templateKeys", keys))
		exportable[course.ID] = true
	}

	list := jsjson.NewArr()
	targetMajors := make([]string, 0, len(templates))
	for _, item := range templates {
		// 年级候选看的是全部模板（courses 只列可导出的课，模板里的年级却跨课程汇总）。
		targetMajors = append(targetMajors, item.targetMajor)
		if !exportable[item.courseCode] {
			continue
		}
		// `{ ...item, courseTitle }`：原有键序不动，courseTitle 追加在末尾。
		list.Push(jsjson.NewObj().Merge(item.node).
			SetString("courseTitle", s.courseTitle(item.courseCode)))
	}

	return jsjson.NewObj().
		Set("courses", courses).
		Set("templates", list).
		Set("grades", jsjson.ArrOfStrings(GradeCandidates(targetMajors, now.Year()))).
		Set("versions", jsjson.ArrOfStrings([]string{"A", "B"})), nil
}

// courseTitle 对应 exam-export 的 courseTitle：目录里没有这门课时退回课程码。
func (s *Service) courseTitle(courseCode string) string {
	return s.banks.Course(courseCode).TitleOrDefault(courseCode)
}

// GradeCandidates 是年级候选：模板里真实出现过的 + 近五年的，倒序（老师多半在最新的几届里挑）。
func GradeCandidates(targetMajors []string, nowYear int) []string {
	found := map[int]bool{}
	for _, major := range targetMajors {
		// `if (grade)` 把 0 挡在外面（「0000级」这类脏数据不进候选）。
		if grade, ok := gradeFrom(major); ok && grade != 0 {
			found[grade] = true
		}
	}
	for year := nowYear; year >= nowYear-4; year-- {
		found[year] = true
	}

	years := make([]int, 0, len(found))
	for year := range found {
		years = append(years, year)
	}
	// [...found].sort((a, b) => Number(b) - Number(a))
	sort.Slice(years, func(i, j int) bool { return years[i] > years[j] })

	list := make([]string, 0, len(years))
	for _, year := range years {
		list = append(list, bank.JSNumber(float64(year))+"级")
	}
	return list
}

var gradeRe = regexp.MustCompile(`([0-9]{4})级`)

// gradeFrom 从「适用对象」里抠出年级数字，对应 gradeFrom。
func gradeFrom(targetMajor string) (int, bool) {
	match := gradeRe.FindStringSubmatch(targetMajor)
	if match == nil {
		return 0, false
	}
	year, err := strconv.Atoi(match[1])
	if err != nil {
		return 0, false
	}
	return year, true
}

// listTemplates 对应 listExamTemplates：只回「能安全填进模板」的字段，按 examif 文件顺序。
func (s *Service) listTemplates() ([]template, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.templates != nil {
		return s.templates, nil
	}
	if s.examif == nil {
		examif, err := exam.LoadExamif(s.src)
		if err != nil {
			return nil, err
		}
		s.examif = examif
	}

	keys := s.examif.Keys()
	list := make([]template, 0, len(keys))
	for _, key := range keys {
		fields, err := jsonorder.Object(s.examif.RecordRaw(key))
		if err != nil {
			// 记录不是对象时 JS 取属性得 undefined，各字段一律走兜底值，不整份失败。
			fields = nil
		}

		courseCode := jsstr.Lower(jsjson.TextRaw(fields.Value("courseCode")))
		node := jsjson.NewObj().
			SetString("key", key).
			SetString("courseCode", courseCode).
			Set("courseName", orNode(fields.Value("courseName"), jsjson.Str(""))).
			Set("yearRaw", numberOrNull(fields.Value("yearRaw"))).
			Set("termRaw", numberOrNull(fields.Value("termRaw"))).
			Set("versionRaw", orNode(fields.Value("versionRaw"), jsjson.Str("A"))).
			Set("paperCode", orNode(fields.Value("paperCode"), jsjson.Str(""))).
			Set("targetMajor", orNode(fields.Value("targetMajor"), jsjson.Str(""))).
			Set("layout", orNode(fields.Value("layout"), jsjson.NewObj()))

		list = append(list, template{
			key:         key,
			courseCode:  courseCode,
			targetMajor: jsjson.TextRaw(fields.Value("targetMajor")),
			node:        node,
		})
	}

	s.templates = list
	return list, nil
}

// orNode 对应 JS 的 `value || 兜底`。
func orNode(raw json.RawMessage, fallback jsjson.Node) jsjson.Node {
	if !jsjson.Truthy(raw) {
		return fallback
	}
	return jsjson.Raw(compact(raw))
}

// compact 去掉 JSON 原文里的排版空白。examif.json 是缩进写的，值里嵌的对象/数组
// （layout 就是）原样带出会连换行和缩进一起进响应体，Node 侧 stringify 出来的是紧凑文本。
// 只删空白、不动键序，编码失败时退回原文（来源是刚解码过的 JSON，正常走不到）。
func compact(raw json.RawMessage) json.RawMessage {
	var dst bytes.Buffer
	if err := json.Compact(&dst, raw); err != nil {
		return raw
	}
	return dst.Bytes()
}

// numberOrNull 对应 `Number(value) || null`：NaN 与 0 都落 null。
func numberOrNull(raw json.RawMessage) jsjson.Node {
	value := jsjson.NumberRaw(raw)
	if math.IsNaN(value) || value == 0 {
		return jsjson.Nil{}
	}
	return jsjson.Num(value)
}

// generatorFor 缓存每门课的组卷器：工厂闭包里持有题库，建一次反复用。
func (s *Service) generatorFor(courseCode string) (*exam.Generator, error) {
	s.mu.Lock()
	generator, ok := s.generators[courseCode]
	s.mu.Unlock()
	if ok {
		return generator, nil
	}

	generator, err := exam.New(s.src, courseCode, exam.CourseFillPerTopic[courseCode])
	if err != nil {
		return nil, err
	}
	if s.Rand != nil {
		generator.Rand = s.Rand
	}

	s.mu.Lock()
	s.generators[courseCode] = generator
	s.mu.Unlock()
	return generator, nil
}

// Paper 是一份出卷结果，字段与 Node 的 buildExamPaper 返回体一一对应。
type Paper struct {
	BaseName       string
	Markdown       string
	AnswerMarkdown string
	HTML           string
	Counts         exam.Counts
	TotalScore     float64
	Warnings       []string
	Spec           *exam.Spec
	TemplateKey    string
	CourseCode     string
}

// Node 把结果写成响应体 JSON。
func (p *Paper) Node() *jsjson.Obj {
	spec := jsjson.NewObj().
		SetString("courseCode", p.CourseCode).
		SetString("courseName", p.Spec.CourseName).
		Set("paperCode", optionalText(p.Spec.PaperCode)).
		SetString("targetMajor", textOf(p.Spec.TargetMajor)).
		SetString("academicYear", p.Spec.AcademicYear).
		SetString("term", p.Spec.Term).
		SetString("paperVersion", p.Spec.PaperVersion).
		SetString("templateKey", p.TemplateKey)

	return jsjson.NewObj().
		SetString("baseName", p.BaseName).
		SetString("markdown", p.Markdown).
		SetString("answerMarkdown", p.AnswerMarkdown).
		SetString("html", p.HTML).
		Set("counts", countsNode(p.Counts)).
		Set("totalScore", jsjson.Num(p.TotalScore)).
		Set("warnings", jsjson.ArrOfStrings(p.Warnings)).
		Set("spec", spec)
}

// optionalText 区分「没这个键」与「空串」：Node 侧 undefined 在 JSON 里是整个键消失。
func optionalText(value *string) jsjson.Node {
	if value == nil {
		return jsjson.Missing{}
	}
	return jsjson.Str(*value)
}

func textOf(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}

func countsNode(counts exam.Counts) *jsjson.Obj {
	return jsjson.NewObj().
		SetInt("single", counts.Single).
		SetInt("judge", counts.Judge).
		SetInt("fill", counts.Fill).
		SetInt("calc", counts.Calc).
		SetInt("essay", counts.Essay)
}

// BuildExamPaper 按 GUI 提交的表单出一份卷。input 是 JSON 请求体解析后的原文，
// 键缺失与值为 null 都按「没填」处理。
func (s *Service) BuildExamPaper(input map[string]json.RawMessage) (*Paper, error) {
	courseCode := jsstr.Lower(jsstr.Trim(jsjson.TextNullish(input["courseCode"])))
	if _, ok := exam.CourseFillPerTopic[courseCode]; !ok {
		return nil, badRequest("不支持导出的课程：%s（可选：%s）",
			orText(courseCode, "(未选择)"), strings.Join(exam.CourseCodes(), "、"))
	}

	templates, err := s.listTemplates()
	if err != nil {
		return nil, err
	}

	templateKey := jsstr.Trim(jsjson.TextNullish(input["templateKey"]))
	// 不传 templateKey 时，只有「该课程恰好一份模板」才敢替用户选定；一门课有多份模板时
	// 必须显式选，否则会静默按文件顺序出卷（年份/卷别都可能不是老师要的那份）。
	courseTemplates := make([]string, 0, 4)
	for _, item := range templates {
		if item.courseCode == courseCode {
			courseTemplates = append(courseTemplates, item.key)
		}
	}
	effectiveTemplateKey := templateKey
	if effectiveTemplateKey == "" && len(courseTemplates) == 1 {
		effectiveTemplateKey = courseTemplates[0]
	}

	chosen, found := "", false
	for _, item := range templates {
		if item.key == effectiveTemplateKey {
			chosen, found = item.courseCode, true
			break
		}
	}
	if !found {
		return nil, badRequest("未找到试卷模板：%s（该课程可用：%s）",
			orText(templateKey, "(未选择)"), orText(strings.Join(courseTemplates, "、"), "无"))
	}
	// 课程与模板必须自洽：选了「Python 课程」却带 machine-learning 模板，卷面抬头会写错课名，
	// 文件名却按课程码走，属于最容易被忽略的静默错卷。
	if chosen != courseCode {
		return nil, badRequest("模板「%s」属于 %s，与所选课程「%s」不一致",
			effectiveTemplateKey, chosen, courseCode)
	}

	generator, err := s.generatorFor(courseCode)
	if err != nil {
		return nil, err
	}
	// 传 effective 值而不是原始入参：上一段已经按「唯一模板自动选定」定过一份模板，
	// 这里若再让 loadExamSpec 走它自己的「按 courseCode 找第一条」兜底，两处解析规则
	// 就是两套——examif.json 里同一课程出现第二条记录时，卷面抬头与文件名会各说各话。
	spec, err := generator.LoadExamSpec(effectiveTemplateKey)
	if err != nil {
		return nil, err
	}

	courseName, err := SanitizeLabel(input["courseName"], maxCourseName, "课程名称")
	if err != nil {
		return nil, err
	}
	if courseName != "" {
		spec.CourseName = courseName
	}

	paperCode, err := SanitizeLabel(input["paperCode"], maxPaperCode, "试卷代码")
	if err != nil {
		return nil, err
	}
	if paperCode != "" {
		spec.PaperCode = &paperCode
	}

	grade, err := normalizeGrade(input["grade"])
	if err != nil {
		return nil, err
	}
	targetMajor, err := sanitizeText(ApplyGrade(spec.TargetMajor, grade), maxTarget, "适用对象")
	if err != nil {
		return nil, err
	}
	if targetMajor == "" {
		return nil, badRequest("适用对象不能为空")
	}
	spec.TargetMajor = &targetMajor

	if spec.YearRaw, err = normalizeYear(input["yearRaw"], spec.YearRaw); err != nil {
		return nil, err
	}
	if spec.TermRaw, err = normalizeTerm(input["termRaw"], spec.TermRaw); err != nil {
		return nil, err
	}
	version, err := normalizeVersion(input["version"], spec.VersionRaw)
	if err != nil {
		return nil, err
	}
	spec.VersionRaw = version
	spec.PaperVersion = version
	// 抬头里的「20XX-20XX学年第X学期」必须跟着改，否则改了年份卷面还是旧学年。
	spec.AcademicYear = exam.CalculateAcademicYear(spec.YearRaw, spec.TermRaw)
	spec.Term = exam.CalculateTermLabel(spec.TermRaw)

	format := exam.BuiltinFormat
	if rawFormatID, present := input["formatId"]; present && !skipField(rawFormatID) {
		formatID := jsstr.Trim(jsjson.TextNullish(rawFormatID))
		if formatID != "" && formatID != exam.BuiltinFormatID {
			if s.Formats == nil {
				return nil, badRequest("未找到试卷导出格式：%s", formatID)
			}
			found, ok, err := s.Formats.Get(formatID)
			if err != nil {
				return nil, err
			}
			if !ok {
				return nil, badRequest("未找到试卷导出格式：%s", formatID)
			}
			format = found
		}
	}

	result, err := generator.MakePaper(spec)
	if err != nil {
		return nil, err
	}

	var totalScore float64
	for _, qtype := range exam.LayoutTypes {
		totalScore += float64(countOf(result.Counts, qtype)) * spec.Layout.Score[qtype]
	}

	return &Paper{
		BaseName:       BuildFileBaseName(courseCode, spec.YearRaw, spec.TermRaw, spec.PaperVersion),
		Markdown:       result.Paper,
		AnswerMarkdown: result.Answer,
		HTML: exam.RenderPrintableHTMLWithFormat(result.Paper, result.Answer,
			spec.CourseName+"（"+spec.PaperVersion+"卷）", format.Style),
		Counts:      result.Counts,
		TotalScore:  totalScore,
		Warnings:    CollectWarnings(spec.Layout, result.Counts),
		Spec:        spec,
		TemplateKey: effectiveTemplateKey,
		CourseCode:  courseCode,
	}, nil
}

func countOf(counts exam.Counts, qtype string) int {
	switch qtype {
	case "single":
		return counts.Single
	case "judge":
		return counts.Judge
	case "fill":
		return counts.Fill
	case "calc":
		return counts.Calc
	}
	return counts.Essay
}

func orText(text, fallback string) string {
	if text == "" {
		return fallback
	}
	return text
}

// StripControlChars 把控制字符（换行、制表、退格等）换成空格。
//
// 它们会被原样写进卷面与文件名，直接把整份试卷的排版顶坏。按码点判断而不用 \x00 之类的
// 正则转义，是为了让这段在任何编辑器里都可读。
func StripControlChars(text string) string {
	var out strings.Builder
	out.Grow(len(text))
	for _, r := range text {
		if r < 32 || r == 127 {
			out.WriteByte(' ')
			continue
		}
		out.WriteRune(r)
	}
	return out.String()
}

var (
	reMarkdownMarks = regexp.MustCompile("[#*`<>|\\[\\]]")
	rePlaceholder   = regexp.MustCompile(`\{\{[^}]*\}\}`)
)

// SanitizeLabel 清洗一个来自 JSON 请求体的字段，对应 sanitizeLabel(value, {max, label})。
func SanitizeLabel(value json.RawMessage, max int, label string) (string, error) {
	return sanitizeText(jsjson.TextNullish(value), max, label)
}

func sanitizeText(value string, max int, label string) (string, error) {
	text := StripControlChars(value)
	text = reMarkdownMarks.ReplaceAllString(text, "")
	text = rePlaceholder.ReplaceAllString(text, "")
	text = jsstr.Trim(jsstr.CollapseSpaces(text))

	if length := jsstr.UTF16Length(text); length > max {
		// 长度与截断都按 UTF-16 码元算，与 JS 的 .length / .slice 同口径。
		return "", badRequest("%s过长（%d 字，上限 %d 字）：%s…", label, length, max, jsstr.SliceEnd(text, 20))
	}
	return text, nil
}

var yearPrefixRe = regexp.MustCompile(`[0-9]{4}级`)

// ApplyGrade 把年级换进「适用对象」：年级是它的前缀（如 2024 级普本计算机科学与技术），
// 换年级时保留后面的专业名。
func ApplyGrade(targetMajor *string, grade string) string {
	major := textOf(targetMajor)
	if grade == "" {
		return major
	}
	match := yearPrefixRe.FindStringIndex(major)
	if match == nil {
		// 模板没写年份前缀时（新增课程很容易这么填）必须把专业名留着、把年级补在最前面。
		// 原来这里 suffix 取空串，卷面「适用对象」就只剩一个孤零零的「2026级」，专业名整段消失，
		// 而这既不报错也不明显——教师拿到的是抬头缺信息的正式试卷。
		return grade + major
	}
	// JS 的 match.index 与 slice 都按 UTF-16 码元计，切点同理换算一次。
	return grade + jsstr.SliceFrom(major, jsstr.UTF16Length(major[:match[1]]))
}

// normalizeYear 只收 2000–2099 的整数：文件名与抬头都会用它，超出范围基本是填错（202、20260）。
func normalizeYear(raw json.RawMessage, fallback float64) (float64, error) {
	if skipField(raw) {
		return fallback, nil
	}
	year := jsjson.NumberRaw(raw)
	if year != math.Trunc(year) || year < 2000 || year > 2099 {
		return fallback, badRequest("学年非法，应为 2000–2099 的整数")
	}
	return year, nil
}

// normalizeTerm 只认 1 / 2。
func normalizeTerm(raw json.RawMessage, fallback float64) (float64, error) {
	if skipField(raw) {
		return fallback, nil
	}
	term := jsjson.NumberRaw(raw)
	if term != 1 && term != 2 {
		return fallback, badRequest("学期只能是 1 或 2")
	}
	return term, nil
}

// normalizeVersion 与既有 CLI 保持同一套规则（只认 A/B）：非法值顶回去，不悄悄改成 A——
// 教师拿错卷别的卷子比拿不到卷子更难发现。
func normalizeVersion(raw json.RawMessage, fallback string) (string, error) {
	text := jsstr.Upper(jsstr.Trim(jsjson.TextNullish(raw)))
	if text == "" {
		return fallback, nil
	}
	if text != "A" && text != "B" {
		return fallback, badRequest("未识别的卷别：%s（只支持 A / B）", jsjson.TextNullish(raw))
	}
	return text, nil
}

var fourDigitsRe = regexp.MustCompile(`([0-9]{4})`)

// normalizeGrade 收「2024级」这类输入；空值给空串，表示不改年级。
func normalizeGrade(raw json.RawMessage) (string, error) {
	text := jsstr.Trim(jsjson.TextNullish(raw))
	if text == "" {
		return "", nil
	}
	match := fourDigitsRe.FindStringSubmatch(text)
	if match == nil {
		return "", badRequest("年级无法识别：%s（形如「2024级」）", text)
	}
	year, err := strconv.Atoi(match[1])
	if err != nil {
		return "", badRequest("年级无法识别：%s（形如「2024级」）", text)
	}
	if year < 2000 || year > 2099 {
		return "", badRequest("年级超出合理范围")
	}
	return bank.JSNumber(float64(year)) + "级", nil
}

// skipField 对应 `value === undefined || value === null || String(value).trim() === ""`。
// 注意用的是 String(v ?? "") 而不是 String(v || "")：填了 0 或 false 算「填了」，
// 要走后面的校验并被顶回去，而不是当成没填静默退回模板值。
func skipField(raw json.RawMessage) bool {
	switch strings.TrimSpace(string(raw)) {
	case "", "null":
		return true
	}
	return jsstr.Trim(jsjson.TextNullish(raw)) == ""
}

// CollectWarnings 报「目标题量 vs 实际题量」的差异。题库本来就那么多题，缺题时按实际数出卷并说明，
// 而不是抛错——教师端最常见的情形正是「这门课的填空题只有 12 道」。
func CollectWarnings(layout exam.Layout, counts exam.Counts) []string {
	names := []struct {
		key  string
		name string
	}{
		{"single", "单项选择题"},
		{"judge", "判断题"},
		{"fill", "填空题"},
		{"calc", "计算题"},
		{"essay", "简答题"},
	}

	warnings := []string{}
	var total float64
	for _, item := range names {
		wanted := float64(layout.Count[item.key])
		got := float64(countOf(counts, item.key))
		total += got * layout.Score[item.key]

		switch {
		case wanted != 0 && got == 0:
			warnings = append(warnings, item.name+"：题库里没有可用题目，该大题已整段省略")
		case got < wanted:
			warnings = append(warnings, fmt.Sprintf("%s：模板要求 %s 道，题库只够 %s 道，已按实际题数重新排号",
				item.name, bank.JSNumber(wanted), bank.JSNumber(got)))
		}
	}

	if total != 100 {
		warnings = append(warnings, fmt.Sprintf("全卷合计 %s 分，与常见的 100 分不符，请检查模板里的题量与分值",
			bank.JSNumber(total)))
	}
	return warnings
}

var (
	reFileNameCourse = regexp.MustCompile("[^a-z0-9-]")
	reSingleLetter   = regexp.MustCompile("^[A-Za-z]$")
)

// BuildFileBaseName 拼下载名：<课程码>-<年份>-<学期>-<卷别>。
// 只用服务端掌握的白名单字段，任何输入框内容都进不了文件名；形态与 CLI 产物一致。
func BuildFileBaseName(courseCode string, yearRaw, termRaw float64, version string) string {
	safeVersion := "A"
	if reSingleLetter.MatchString(version) {
		safeVersion = jsstr.Upper(version)
	}
	// 课程码可含连字符与数字（408-al / ai-ml），只剥空白与符号，保留 [a-z0-9-]。
	return fmt.Sprintf("%s-%s-%s-%s",
		reFileNameCourse.ReplaceAllString(courseCode, ""),
		bank.JSNumber(yearRaw), bank.JSNumber(termRaw), safeVersion)
}
