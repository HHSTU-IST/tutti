package exam

import (
	"encoding/json"
	"fmt"
	"math"
	"strconv"
	"strings"

	"github.com/HHSTU-IST/tutti/internal/bank"
	"github.com/HHSTU-IST/tutti/internal/jsonorder"
)

const (
	templateAsset = "templates/exam-template.md"
	examifAsset   = "templates/examif.json"
)

// LayoutTypes 与 scripts/generate-exam.ts 的 LAYOUT_TYPES 一致，决定合法键名与抽题分类。
var LayoutTypes = []string{"single", "judge", "fill", "calc", "essay"}

const layoutMax = 200

// DefaultLayout 是未覆盖时的卷面：20 单选 + 10 判断 + 10 填空 + 2 计算 + 3 简答，总分 100。
var DefaultLayout = Layout{
	School: "黄河科技学院",
	Count:  map[string]int{"single": 20, "judge": 10, "fill": 10, "calc": 2, "essay": 3},
	Score:  map[string]float64{"single": 1, "judge": 1, "fill": 1, "calc": 15, "essay": 10},
}

// Layout 是一门课的卷面题量与分值。
type Layout struct {
	School string
	Count  map[string]int
	Score  map[string]float64
}

// LayoutError 说明 examif.json 的 layout 写错了（键名拼错、分值写成汉字、题量为负等）。
// 这类错误在 Node 侧同样是硬失败：教师拿到抬头正确、内容错误的正式试卷，
// 比开不出卷难发现得多。
type LayoutError struct {
	Key      string
	Field    string
	Problem  string
	Received string
}

func (e *LayoutError) Error() string {
	if e.Field == "" {
		return fmt.Sprintf("考试配置 %s 的 layout 里有不认识的键：%s", e.Key, e.Problem)
	}
	return fmt.Sprintf("考试配置 %s 的 layout.%s 应为 %s，实际是 %s", e.Key, e.Field, e.Problem, e.Received)
}

func allowedLayoutKey(name string) bool {
	if name == "school" {
		return true
	}
	for _, qtype := range LayoutTypes {
		if name == qtype+"Count" || name == qtype+"Score" {
			return true
		}
	}
	return false
}

// toNumber 按 JS 的 Number() 语义解释 JSON 值：数字原样，字符串去空白后转数，
// null 为 0，布尔为 0/1；其余（汉字、对象、缺失）为 NaN。
func toNumber(raw json.RawMessage) (float64, bool) {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" {
		return math.NaN(), false
	}

	switch trimmed[0] {
	case '"':
		var text string
		if err := json.Unmarshal(raw, &text); err != nil {
			return math.NaN(), false
		}
		text = strings.TrimSpace(text)
		if text == "" {
			return 0, true
		}
		value, err := strconv.ParseFloat(text, 64)
		if err != nil {
			return math.NaN(), false
		}
		return value, true
	case 'n':
		return 0, trimmed == "null"
	case 't':
		return 1, trimmed == "true"
	case 'f':
		return 0, trimmed == "false"
	}

	var value float64
	if err := json.Unmarshal(raw, &value); err != nil {
		return math.NaN(), false
	}
	if math.IsNaN(value) || math.IsInf(value, 0) {
		return math.NaN(), false
	}
	return value, true
}

// NormalizeLayout 合并默认值并硬校验：题量只能 0–200 的整数，分值只能 1–200 且为 0.5 的倍数
// （408 四门卷面是 1.5 分/题），用 value*2 判整数以免放进 0.1 这类二进制下不精确的小数。
func NormalizeLayout(raw json.RawMessage, key string) (Layout, error) {
	target := Layout{
		School: DefaultLayout.School,
		Count:  map[string]int{},
		Score:  map[string]float64{},
	}
	for qtype, value := range DefaultLayout.Count {
		target.Count[qtype] = value
	}
	for qtype, value := range DefaultLayout.Score {
		target.Score[qtype] = value
	}

	if len(strings.TrimSpace(string(raw))) == 0 || string(strings.TrimSpace(string(raw))) == "null" {
		return target, nil
	}

	members, err := jsonorder.Object(raw)
	if err != nil {
		return target, fmt.Errorf("考试配置 %s 的 layout 不是对象: %w", key, err)
	}

	for _, member := range members {
		if !allowedLayoutKey(member.Key) {
			return target, &LayoutError{
				Key:     key,
				Problem: member.Key,
			}
		}
		if member.Key != "school" {
			continue
		}

		var school string
		if err := json.Unmarshal(member.Raw, &school); err != nil {
			// Node 端 school 不做类型转换，字符串模板拼接会把数字原样带进抬头；
			// 但非字符串（对象/数组）会拼出看不懂的抬头，这里按同样宽松的方式取原文。
			target.School = string(member.Raw)
		} else {
			target.School = school
		}
	}

	for _, qtype := range LayoutTypes {
		for _, suffix := range []string{"Count", "Score"} {
			name := qtype + suffix
			rawValue := members.Value(name)
			if rawValue == nil {
				continue
			}

			value, ok := toNumber(rawValue)
			if !ok {
				return target, &LayoutError{Key: key, Field: name, Problem: layoutExpect(suffix), Received: json.RawMessage(rawValue).String()}
			}

			valid := suffix == "Count" &&
				value == math.Trunc(value) && value >= 0 && value <= layoutMax
			if suffix == "Score" {
				doubled := value * 2
				valid = doubled == math.Trunc(doubled) && value >= 1 && value <= layoutMax
			}
			if !valid {
				return target, &LayoutError{Key: key, Field: name, Problem: layoutExpect(suffix), Received: rawValue.String()}
			}

			if suffix == "Count" {
				target.Count[qtype] = int(value)
			} else {
				target.Score[qtype] = value
			}
		}
	}

	return target, nil
}

func layoutExpect(suffix string) string {
	if suffix == "Count" {
		return fmt.Sprintf("0–%d 的整数", layoutMax)
	}
	return fmt.Sprintf("1–%d 且为 0.5 的倍数的数字", layoutMax)
}

// Spec 是一次出卷的卷面信息，对应 loadExamSpec 的返回值。
type Spec struct {
	Key          string
	CourseCode   string
	YearRaw      float64
	TermRaw      float64
	VersionRaw   string
	PaperVersion string
	CourseName   string
	// PaperCode / TargetMajor 用指针区分「examif 里没写」与「写了空串」：
	// 模板填充时 undefined 会硬报错，空串则照常填进抬头。
	PaperCode    *string
	TargetMajor  *string
	Layout       Layout
	AcademicYear string
	Term         string
}

// Examif 是按文件顺序保存的考试配置。顺序有意义：按 courseCode 兜底匹配时取第一条命中项。
type Examif struct {
	members jsonorder.Members
}

// Record 是 examif 里的一条配置。
type Record struct {
	Key         string
	CourseCode  string
	CourseName  string
	YearRaw     json.RawMessage
	TermRaw     json.RawMessage
	VersionRaw  json.RawMessage
	PaperCode   json.RawMessage
	TargetMajor json.RawMessage
	Layout      json.RawMessage
}

func readAsset(src bank.Source, relative, label string) ([]byte, error) {
	text, err := src.ReadFile(relative)
	if err != nil {
		return nil, fmt.Errorf("未找到%s：%s", label, src.Label()+"/"+relative)
	}
	return text, nil
}

// LoadTemplate 读通用试卷模板，并确认占位符还在。
// 占位符被误删时宁可停住：否则模板原样导出，卷面留下 {{...}} 却 exit 0。
func LoadTemplate(src bank.Source) (string, error) {
	text, err := readAsset(src, templateAsset, "试卷模板 "+templateAsset)
	if err != nil {
		return "", err
	}
	if !strings.Contains(string(text), "{{singleQuestions}}") {
		return "", fmt.Errorf("试卷模板缺少 {{singleQuestions}} 占位符，无法填充试题内容")
	}
	return string(text), nil
}

// LoadExamif 读考试配置，保持文件顺序。
func LoadExamif(src bank.Source) (*Examif, error) {
	text, err := readAsset(src, examifAsset, "考试配置 "+examifAsset)
	if err != nil {
		return nil, err
	}

	members, err := jsonorder.Object(text)
	if err != nil {
		return nil, fmt.Errorf("考试配置不是合法 JSON: %w", err)
	}
	if len(members) == 0 {
		return nil, fmt.Errorf("未读取到考试配置：%s", examifAsset)
	}
	return &Examif{members: members}, nil
}

// Record 按键名取一条配置。
func (e *Examif) Record(key string) (Record, bool) {
	for _, member := range e.members {
		if member.Key != key {
			continue
		}
		return recordFrom(member), true
	}
	return Record{}, false
}

// RecordRaw 返回一条配置的原始 JSON 文本，键不存在时返回 nil。
func (e *Examif) RecordRaw(key string) json.RawMessage {
	return e.members.Value(key)
}

// RecordByCourse 按 courseCode 取第一条命中的配置（大小写按 Node 的严格相等，不折叠）。
func (e *Examif) RecordByCourse(courseCode string) (Record, bool) {
	for _, member := range e.members {
		record := recordFrom(member)
		if record.CourseCode == courseCode {
			return record, true
		}
	}
	return Record{}, false
}

// Keys 列出配置键，供报错时提示现有哪些记录。
func (e *Examif) Keys() []string {
	return e.members.Keys()
}

func recordFrom(member jsonorder.Member) Record {
	var fields jsonorder.Members
	if parsed, err := jsonorder.Object(member.Raw); err == nil {
		fields = parsed
	}

	return Record{
		Key:         member.Key,
		CourseCode:  stringField(fields, "courseCode"),
		CourseName:  stringField(fields, "courseName"),
		YearRaw:     fields.Value("yearRaw"),
		TermRaw:     fields.Value("termRaw"),
		VersionRaw:  fields.Value("versionRaw"),
		PaperCode:   fields.Value("paperCode"),
		TargetMajor: fields.Value("targetMajor"),
		Layout:      fields.Value("layout"),
	}
}

func stringField(fields jsonorder.Members, key string) string {
	raw := fields.Value(key)
	if raw == nil {
		return ""
	}
	var value string
	if err := json.Unmarshal(raw, &value); err != nil {
		return ""
	}
	return value
}

func optionalField(fields jsonorder.Members, key string) *string {
	raw := fields.Value(key)
	if raw == nil {
		return nil
	}
	var value string
	if err := json.Unmarshal(raw, &value); err != nil {
		// Node 端非字符串值会被 String() 拼进抬头；这里保留原文，避免静默变空。
		text := raw.String()
		return &text
	}
	return &value
}

// NormalizeVersionRaw 只认 A / B，其余硬报错。
func NormalizeVersionRaw(versionRaw string) (string, error) {
	version := strings.ToUpper(versionRaw)
	if version != "A" && version != "B" {
		return "", fmt.Errorf("未识别的卷别：%s", versionRaw)
	}
	return version, nil
}

// CalculateAcademicYear：学期为奇数时学年从去年起算，标签形如 2025-2026。
func CalculateAcademicYear(yearRaw, termRaw float64) string {
	start := yearRaw
	if math.Mod(termRaw, 2) == 1 {
		start = yearRaw - 1
	}
	return bank.JSNumber(start) + "-" + bank.JSNumber(start+1)
}

// CalculateTermLabel：偶数学期是「第二」，否则「第一」。
func CalculateTermLabel(termRaw float64) string {
	if math.Mod(termRaw, 2) == 0 {
		return "第二"
	}
	return "第一"
}

// versionRawText：record.versionRaw || "A"，缺失与空串都退回 A（与 JS 的 || 同口径）。
func versionRawText(raw json.RawMessage) string {
	if raw == nil {
		return "A"
	}
	var text string
	if err := json.Unmarshal(raw, &text); err != nil {
		return raw.String()
	}
	if text == "" {
		return "A"
	}
	return text
}

// LoadExamSpec 解析卷面配置。inputArg 不以 .md 结尾时当作 examif 键名，
// 否则按 courseCode 兜底；找不到本课的记录时硬报错而不是退回第一条
// （否则拿别的课程出卷，文件名对、内容全错，还是 exit 0）。
func (g *Generator) LoadExamSpec(inputArg string) (*Spec, error) {
	key := ""
	if inputArg != "" && !strings.HasSuffix(inputArg, ".md") {
		key = inputArg
	}

	record, ok := g.Examif.Record(key)
	if !ok {
		record, ok = g.Examif.RecordByCourse(g.CourseCode)
		if !ok {
			return nil, fmt.Errorf(
				"%s 里没找到课程代码为 %q 的记录（现有键：%s）。请补一条 courseCode=%s 的记录，或直接指定要用的 examif 键名",
				examifAsset, g.CourseCode, strings.Join(g.Examif.Keys(), "、"), g.CourseCode,
			)
		}
		key = record.Key
	}

	fields, err := jsonorder.Object(g.Examif.RecordRaw(key))
	if err != nil {
		return nil, err
	}

	actualCourseCode := strings.ToLower(stringField(fields, "courseCode"))
	courseName := stringField(fields, "courseName")
	if actualCourseCode == "" || courseName == "" {
		return nil, fmt.Errorf("考试配置缺少 courseCode/courseName：%s", key)
	}

	yearRaw, yearOK := toNumber(fields.Value("yearRaw"))
	termRaw, termOK := toNumber(fields.Value("termRaw"))
	if !yearOK || !termOK {
		return nil, fmt.Errorf("考试配置中的 yearRaw/termRaw 非法：%s", key)
	}

	versionRaw, err := NormalizeVersionRaw(versionRawText(fields.Value("versionRaw")))
	if err != nil {
		return nil, err
	}

	layout, err := NormalizeLayout(fields.Value("layout"), key)
	if err != nil {
		return nil, err
	}

	return &Spec{
		Key:          key,
		CourseCode:   actualCourseCode,
		YearRaw:      yearRaw,
		TermRaw:      termRaw,
		VersionRaw:   versionRaw,
		PaperVersion: versionRaw,
		CourseName:   courseName,
		PaperCode:    optionalField(fields, "paperCode"),
		TargetMajor:  optionalField(fields, "targetMajor"),
		Layout:       layout,
		AcademicYear: CalculateAcademicYear(yearRaw, termRaw),
		Term:         CalculateTermLabel(termRaw),
	}, nil
}
