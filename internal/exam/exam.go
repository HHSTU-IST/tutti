// Package exam 出题：读同一份题库、同一份模板与考试配置，产出与
// scripts/generate-exam.ts 逐字节一致的试卷与答案卷 Markdown。
//
// 这个包是阶段 1 的第一刀：只覆盖「组卷 + 渲染」这段纯逻辑。rumdl 排版与
// .docx 转换仍走 Node 侧脚本，命令行只负责把 .md 落盘。
package exam

import (
	"fmt"
	"math/rand/v2"
	"os"
	"regexp"
	"strings"

	"github.com/HHSTU-IST/tutti/internal/bank"
	"github.com/HHSTU-IST/tutti/internal/engine"
	"github.com/HHSTU-IST/tutti/internal/jsrand"
)

var cnOrdinals = []string{"一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二"}

func cnOrdinal(index int) string {
	if index-1 < len(cnOrdinals) {
		return cnOrdinals[index-1]
	}
	return bank.JSNumber(float64(index))
}

// numberedSectionRe 匹配「## 一、」这样带中文序号的大题标题行。
var numberedSectionRe = regexp.MustCompile(`^##\s*[一二三四五六七八九十]+、`)

// sentenceEndingRe 判断句末是否已有终止标点，简答题补句号用。
var sentenceEndingRe = regexp.MustCompile(`[。！？!?；;]$`)

// Generator 是一门课的组卷器：题库、模板、考试配置加一个随机数源。
type Generator struct {
	CourseCode string
	// FillPerTopic 是每专题先抽几道填空题，来自 scripts/exam-courses.ts 的 COURSES。
	FillPerTopic int
	Bank         *bank.Bank
	Examif       *Examif
	Template     string
	// Rand 是抽题与打乱选项的随机数源；契约测试两侧统一用 jsrand.jsrand.ZeroRand。
	Rand jsrand.Rand
}

// New 从仓库根目录装配一门课的组卷器。
func New(src bank.Source, courseCode string, fillPerTopic int) (*Generator, error) {
	repo, err := bank.Load(src, courseCode)
	if err != nil {
		return nil, err
	}
	template, err := LoadTemplate(src)
	if err != nil {
		return nil, err
	}
	examif, err := LoadExamif(src)
	if err != nil {
		return nil, err
	}

	return &Generator{
		CourseCode:   courseCode,
		FillPerTopic: fillPerTopic,
		Bank:         repo,
		Examif:       examif,
		Template:     template,
		Rand:         rand.Float64,
	}, nil
}

// option 是渲染用的选项：标号与文本。
type option struct {
	value string
	text  string
}

// normalized 是渲染前的一道题，对应引擎 normalizeQuestion 的产物里卷面真正用到的字段。
type normalized struct {
	text          string
	options       []option
	correctAnswer string
}

// questionText 是引擎那份 getQuestionText 的别名，标号表同理走 engine，两处不各写一遍。
func questionText(text, qtype string) string {
	return engine.QuestionText(text, qtype)
}

// normalize 移植 services/quiz-engine.ts 的 normalizeQuestion。
// id、raw、typeName 这些不进卷面的字段不复制；选项打乱必须与引擎同序，
// 否则卷面上的正确答案字母会对不上。
func (g *Generator) normalize(question *bank.Question, qtype string) normalized {
	switch qtype {
	case "judge":
		correct := "B"
		if question.AnswerTruthy() {
			correct = "A"
		}
		return normalized{
			text:          question.Text,
			correctAnswer: correct,
			options:       []option{{"A", "正确"}, {"B", "错误"}},
		}
	case "fill":
		return normalized{text: question.Text, correctAnswer: question.AnswerString()}
	case "essay":
		return normalized{text: question.Text, correctAnswer: question.AnswerString()}
	}

	answerIndex := question.AnswerIndex()
	optionCount := len(question.Options)
	// 与引擎同样的两处告警：静默把越界答案兜成 A 会让学员被教错题，得让人看见。
	if answerIndex < 0 || answerIndex >= optionCount {
		fmt.Fprintf(os.Stderr, "[题库异常] 单选答案索引越界：answer=%d，选项数=%d，题干=%s\n",
			answerIndex, optionCount, question.Text)
	}
	if optionCount > len(engine.Letters) {
		fmt.Fprintf(os.Stderr, "[题库异常] 单选选项超过 %d 个：%d 个，题干=%s\n",
			len(engine.Letters), optionCount, question.Text)
	}

	// fixedOptions：选项本身就是 A/B/C/D 这类定位标签，打乱后题意会错位，按题库原序输出。
	type tagged struct {
		text          string
		originalIndex int
	}
	ordered := make([]tagged, 0, optionCount)
	for index, text := range question.Options {
		ordered = append(ordered, tagged{text: text, originalIndex: index})
	}
	shuffled := ordered
	if !question.FixedOptions {
		shuffled = jsrand.Shuffle(ordered, g.Rand)
	}

	correctIndex := -1
	for index, item := range shuffled {
		if item.originalIndex == answerIndex {
			correctIndex = index
			break
		}
	}
	if correctIndex < 0 {
		correctIndex = 0
	}

	options := make([]option, 0, len(shuffled))
	for index, item := range shuffled {
		options = append(options, option{value: engine.Letter(index), text: item.text})
	}

	return normalized{
		text:          question.Text,
		options:       options,
		correctAnswer: engine.Letter(correctIndex),
	}
}

func uniqueByQuestion(list []*bank.Question) []*bank.Question {
	seen := map[string]bool{}
	kept := make([]*bank.Question, 0, len(list))
	for _, question := range list {
		if seen[question.Text] {
			continue
		}
		seen[question.Text] = true
		kept = append(kept, question)
	}
	return kept
}

func (g *Generator) collectTopicQuestions(qtype string, perTopicCount int) []*bank.Question {
	result := []*bank.Question{}
	for _, topic := range g.Bank.TopicOrder {
		result = append(result, jsrand.PickRandomMany(g.Bank.Questions(topic, qtype), perTopicCount, g.Rand)...)
	}
	return result
}

func (g *Generator) collectAllQuestions(qtype string) []*bank.Question {
	result := []*bank.Question{}
	for _, topic := range g.Bank.TopicOrder {
		result = append(result, g.Bank.Questions(topic, qtype)...)
	}
	return result
}

// padToCount 先按专题各抽一点，不足目标题量时从整库剩余题里补，保证大题不缺数。
func (g *Generator) padToCount(current []*bank.Question, allQuestions []*bank.Question, targetCount int) []*bank.Question {
	if len(current) >= targetCount {
		return current[:targetCount]
	}

	existing := map[string]bool{}
	for _, question := range current {
		existing[question.Text] = true
	}
	pool := make([]*bank.Question, 0, len(allQuestions))
	for _, question := range allQuestions {
		if !existing[question.Text] {
			pool = append(pool, question)
		}
	}
	return append(current, jsrand.PickRandomMany(pool, targetCount-len(current), g.Rand)...)
}

func sectionTotal(count int, score float64) float64 {
	return float64(count) * score
}

func joinGrouped(items []string, perLine int) string {
	lines := []string{}
	for i := 0; i < len(items); i += perLine {
		end := i + perLine
		if end > len(items) {
			end = len(items)
		}
		lines = append(lines, strings.Join(items[i:end], " "))
	}
	return strings.Join(lines, "\n")
}

func ensureSentenceEnding(text string) string {
	if sentenceEndingRe.MatchString(text) {
		return text
	}
	return text + "。"
}

func renderSingle(item normalized, index int) string {
	options := make([]string, 0, len(item.options))
	for _, opt := range item.options {
		options = append(options, fmt.Sprintf("(%s)%s", opt.value, opt.text))
	}
	return fmt.Sprintf("%d. %s\n\n%s\n", index, questionText(item.text, "single"), strings.Join(options, " "))
}

func renderJudge(item normalized, index int) string {
	return fmt.Sprintf("%d. %s( )", index, questionText(item.text, "judge"))
}

func renderFill(item normalized, index int) string {
	return fmt.Sprintf("%d. %s", index, questionText(item.text, "fill"))
}

func renderCalc(question *bank.Question, index int) string {
	return fmt.Sprintf("%d. %s", index, question.Text)
}

func renderEssay(question *bank.Question, index int) string {
	return fmt.Sprintf("%d. %s", index, ensureSentenceEnding(question.Text))
}

// fillTemplate 用占位符填模板。Go 的 strings.ReplaceAll 本来就是字面量替换，
// 天然不会把题干里的 $& / $1 / $$ 当成替换模式——那正是 Node 侧必须写成函数式 replacement 的原因。
func fillTemplate(text string, values []tmplValue) (string, error) {
	for _, item := range values {
		if !item.present {
			return "", fmt.Errorf("试卷模板占位符 {{%s}} 没有取值，请检查 %s 中的配置", item.key, examifAsset)
		}
		text = strings.ReplaceAll(text, "{{"+item.key+"}}", item.text)
	}
	return text, nil
}

// tmplValue 保留填充顺序：Node 侧按对象字面量的键序逐个 replaceAll，
// 顺序在题干本身含 {{...}} 时会体现在产物里，所以这里也用有序切片而不是 map。
type tmplValue struct {
	key     string
	text    string
	present bool
}

func value(key, text string) tmplValue {
	return tmplValue{key: key, text: text, present: true}
}

func optionalValue(key string, text *string) tmplValue {
	if text == nil {
		return tmplValue{key: key}
	}
	return tmplValue{key: key, text: *text, present: true}
}

// CompactQuestionSections 收缩空题型段：模板里的五大题是写死的，某门课没有计算题或
// 简答题（al、py 就是）时会留下一段空白的「## 四、计算题」，卷面直接废掉。
// 整段丢弃后把中文序号重排成连续的一、二、三……各段都有内容时输出逐字符不变。
func CompactQuestionSections(text string) string {
	lines := strings.Split(text, "\n")
	type block struct {
		heading string
		isTitle bool
		body    []string
	}

	blocks := []block{}
	current := block{}
	for _, line := range lines {
		if strings.HasPrefix(line, "## ") {
			blocks = append(blocks, current)
			current = block{heading: line, isTitle: true}
		} else {
			current.body = append(current.body, line)
		}
	}
	blocks = append(blocks, current)

	ordinal := 0
	kept := []string{}
	for _, item := range blocks {
		numbered := item.isTitle && numberedSectionRe.MatchString(item.heading)
		hasBody := false
		for _, line := range item.body {
			if strings.TrimSpace(line) != "" {
				hasBody = true
				break
			}
		}

		if numbered && !hasBody {
			continue
		}
		if numbered {
			ordinal++
			// 序号本来就正确时替换结果与原文完全相同。
			kept = append(kept, numberedSectionRe.ReplaceAllString(item.heading, "## "+cnOrdinal(ordinal)+"、"))
		} else if item.isTitle {
			// 「## 注意事项」这类无序号段落原样保留。
			kept = append(kept, item.heading)
		}
		kept = append(kept, item.body...)
	}

	return strings.Join(kept, "\n")
}

// Counts 是各题型实际抽到的题数。
type Counts struct {
	Single int
	Judge  int
	Fill   int
	Calc   int
	Essay  int
}

// Result 是一份卷子：试卷正文、参考答案与实际题量。
type Result struct {
	Paper  string
	Answer string
	Counts Counts
}

// MakePaper 组一整卷。
//
// 题号与分值一律按**实际抽到的题数**推：题库某一类题不够（或压根没有，如 al/py 没有计算题）时，
// 按目标数排号会留下空档——第 4 大题 0 道题却占 2 个号，卷面总分也凑不回 100。
func (g *Generator) MakePaper(spec *Spec) (*Result, error) {
	layout := spec.Layout

	questionSets := make([][]*bank.Question, 0, 3)
	for _, qtype := range []string{"single", "judge", "fill"} {
		perTopic := 1
		if qtype == "fill" {
			perTopic = g.FillPerTopic
		}
		questionSets = append(questionSets, g.padToCount(
			uniqueByQuestion(g.collectTopicQuestions(qtype, perTopic)),
			uniqueByQuestion(g.collectAllQuestions(qtype)),
			layout.Count[qtype],
		))
	}

	normalizeSet := func(list []*bank.Question, qtype string) []normalized {
		items := make([]normalized, 0, len(list))
		for _, question := range list {
			items = append(items, g.normalize(question, qtype))
		}
		return items
	}

	single := normalizeSet(questionSets[0], "single")
	judge := normalizeSet(questionSets[1], "judge")
	fill := normalizeSet(questionSets[2], "fill")

	calcQuestions := jsrand.PickRandomMany(g.Bank.CalcQuestions, layout.Count["calc"], g.Rand)

	// 解答题有两个来源：旧题库的顶层 combined（py / ai-ml / ai-cv）与专题级 essay（408 四门），
	// 合并去重后统一抽题，408 的综合应用题才能排进卷子。
	essayPool := uniqueByQuestion(append(append([]*bank.Question{}, g.Bank.Combined...), g.collectAllQuestions("essay")...))
	essayQuestions := jsrand.PickRandomMany(essayPool, layout.Count["essay"], g.Rand)

	singleStart := 1
	judgeStart := singleStart + len(single)
	fillStart := judgeStart + len(judge)
	calcStart := fillStart + len(fill)
	essayStart := calcStart + len(calcQuestions)

	singleBlock := joinNormalized(single, singleStart, renderSingle, "\n")
	judgeBlock := joinNormalized(judge, judgeStart, renderJudge, "\n")
	fillBlock := joinNormalized(fill, fillStart, renderFill, "\n")
	calcBlock := joinRawBlocks(calcQuestions, calcStart, renderCalc, "\n\n")
	essayBlock := joinRawBlocks(essayQuestions, essayStart, renderEssay, "\n\n")

	values := []tmplValue{
		value("school", layout.School),
		value("academicYear", spec.AcademicYear),
		value("term", spec.Term),
		value("courseName", spec.CourseName),
		value("paperVersion", spec.PaperVersion),
		optionalValue("paperCode", spec.PaperCode),
		optionalValue("targetMajor", spec.TargetMajor),
		// 各题型的单题分值与总分由「实际题量 × 分值」派生，试题页与答案页两处同源，不再写死。
		value("singleScore", bank.JSNumber(layout.Score["single"])),
		value("singleTotal", bank.JSNumber(sectionTotal(len(single), layout.Score["single"]))),
		value("judgeScore", bank.JSNumber(layout.Score["judge"])),
		value("judgeTotal", bank.JSNumber(sectionTotal(len(judge), layout.Score["judge"]))),
		value("fillScore", bank.JSNumber(layout.Score["fill"])),
		value("fillTotal", bank.JSNumber(sectionTotal(len(fill), layout.Score["fill"]))),
		value("calcScore", bank.JSNumber(layout.Score["calc"])),
		value("calcTotal", bank.JSNumber(sectionTotal(len(calcQuestions), layout.Score["calc"]))),
		value("essayScore", bank.JSNumber(layout.Score["essay"])),
		value("essayTotal", bank.JSNumber(sectionTotal(len(essayQuestions), layout.Score["essay"]))),
		value("singleQuestions", singleBlock),
		value("judgeQuestions", judgeBlock),
		value("fillQuestions", fillBlock),
		value("calcQuestions", calcBlock),
		value("essayQuestions", essayBlock),
	}

	filled, err := fillTemplate(g.Template, values)
	if err != nil {
		return nil, err
	}
	paper := CompactQuestionSections(filled)

	type answerSection struct {
		title string
		score float64
		total float64
		body  string
	}
	answerSections := []answerSection{
		{
			title: "单项选择题",
			score: layout.Score["single"],
			total: sectionTotal(len(single), layout.Score["single"]),
			body: joinGrouped(numberedLines(single, singleStart, func(item normalized, number int) string {
				return fmt.Sprintf("%d. %s", number, item.correctAnswer)
			}), 5),
		},
		{
			title: "判断题",
			score: layout.Score["judge"],
			total: sectionTotal(len(judge), layout.Score["judge"]),
			body: joinGrouped(numberedLines(judge, judgeStart, func(item normalized, number int) string {
				verdict := "F"
				if item.correctAnswer == "A" {
					verdict = "T"
				}
				return fmt.Sprintf("%d. %s", number, verdict)
			}), 5),
		},
		{
			title: "填空题",
			score: layout.Score["fill"],
			total: sectionTotal(len(fill), layout.Score["fill"]),
			body: joinGrouped(numberedLines(fill, fillStart, func(item normalized, number int) string {
				return fmt.Sprintf("%d. %s", number, item.correctAnswer)
			}), 5),
		},
		{
			title: "计算题",
			score: layout.Score["calc"],
			total: sectionTotal(len(calcQuestions), layout.Score["calc"]),
			body:  strings.Join(answerBlocks(calcQuestions, calcStart, "计算题"), "\n\n"),
		},
		{
			title: "简答题",
			score: layout.Score["essay"],
			total: sectionTotal(len(essayQuestions), layout.Score["essay"]),
			body:  strings.Join(answerBlocks(essayQuestions, essayStart, "简答题"), "\n\n"),
		},
	}

	// 空的大题（这道题一个都没抽到）整段不进答案卷，序号跟着重排。
	kept := answerSections[:0]
	for _, section := range answerSections {
		if strings.TrimSpace(section.body) != "" {
			kept = append(kept, section)
		}
	}

	answerLines := []string{}
	for index, section := range kept {
		answerLines = append(answerLines,
			fmt.Sprintf("## %s、%s（每小题%s分，共%s分）", cnOrdinal(index+1), section.title,
				bank.JSNumber(section.score), bank.JSNumber(section.total)),
			"",
			section.body,
			"",
		)
	}
	if len(answerLines) > 0 {
		answerLines = answerLines[:len(answerLines)-1]
	}

	header := []string{
		fmt.Sprintf("# %s%s学年%s学期期末考试", layout.School, spec.AcademicYear, spec.Term),
		"",
		fmt.Sprintf("《%s》试题（%s卷）参考答案", spec.CourseName, spec.PaperVersion),
		"",
	}

	return &Result{
		Paper:  paper,
		Answer: strings.Join(append(header, answerLines...), "\n"),
		Counts: Counts{Single: len(single), Judge: len(judge), Fill: len(fill), Calc: len(calcQuestions), Essay: len(essayQuestions)},
	}, nil
}

// joinNormalized 按给定分隔符串起一段大题，题号从 start 起算。
func joinNormalized(items []normalized, start int, render func(normalized, int) string, separator string) string {
	parts := make([]string, 0, len(items))
	for index, item := range items {
		parts = append(parts, render(item, start+index))
	}
	return strings.Join(parts, separator)
}

func joinRawBlocks(items []*bank.Question, start int, render func(*bank.Question, int) string, separator string) string {
	parts := make([]string, 0, len(items))
	for index, question := range items {
		parts = append(parts, render(question, start+index))
	}
	return strings.Join(parts, separator)
}

func numberedLines(items []normalized, start int, render func(normalized, int) string) []string {
	lines := make([]string, 0, len(items))
	for index, item := range items {
		lines = append(lines, render(item, start+index))
	}
	return lines
}

// answerBlocks 是计算题与简答题的答案正文：题干取 prompt，缺省用兜底标题。
func answerBlocks(items []*bank.Question, start int, fallbackTitle string) []string {
	blocks := make([]string, 0, len(items))
	for index, question := range items {
		title := question.Prompt
		if title == "" {
			title = fallbackTitle
		}
		blocks = append(blocks, fmt.Sprintf("### %d. %s\n\n%s", start+index, title, question.AnswerString()))
	}
	return blocks
}

// FormatMarkdown 走 rumdl 排版，再补 LaTeX 空行，与 scripts/generate-exam.ts 的
// formatMarkdownText 一致（rumdl 从 stdin 读，产物只落盘一次）。
func FormatMarkdown(text string) (string, error) {
	out, err := runRumdl(text)
	if err != nil {
		return "", err
	}
	return EnsureLatexBlankLines(out), nil
}

// EnsureLatexBlankLines 给每个含 $ 的非空行后面补一个空行，让公式与下一行内容分开。
func EnsureLatexBlankLines(text string) string {
	lines := strings.Split(text, "\n")
	result := make([]string, 0, len(lines)+8)
	for index, line := range lines {
		result = append(result, line)
		if !strings.Contains(line, "$") {
			continue
		}
		nextIsEmpty := index+1 >= len(lines) || strings.TrimSpace(lines[index+1]) == ""
		if !nextIsEmpty {
			result = append(result, "")
		}
	}
	return strings.Join(result, "\n")
}

// CourseFillPerTopic 是各课程的填空题专题配额，与 scripts/exam-courses.ts 的 COURSES 同源。
// 题库改了配额就要同时改这里——两处不一致时卷面题量会悄悄变，契约测试会直接红。
var CourseFillPerTopic = map[string]int{
	"ai-ml":  2,
	"ai-cv":  1,
	"408-al": 1,
	"py":     1,
	"408-nw": 1,
	"408-ac": 1,
	"408-os": 1,
}

// CourseCodes 返回按 Node 侧 COURSES 顺序排列的课程码，供 CLI 与契约测试复用。
func CourseCodes() []string {
	return []string{"ai-ml", "ai-cv", "408-al", "py", "408-nw", "408-ac", "408-os"}
}
