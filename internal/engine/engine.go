// Package engine 是 services/quiz-engine.ts 在 Go 侧的对应实现，只覆盖服务端经过的那一面。
//
// 这个文件的存在理由不是「再写一遍引擎」，而是「两份实现必须逐字节等价」：
// Node 侧的引擎被小程序分包与网页服务端共用，是项目不变量；移植成 Go 之后，
// 等价性由 scripts/engine-golden.ts 导出的真实题库基准逐字节钉住
// （见 internal/banks/contract_test.go），而不是靠源码评审。
//
// 有意不移植的部分：
//   - makeQuestionId / raw / id：网页端的题目对象（web/banks.ts 的 buildItem）不透出这些字段，
//     它们只在小程序页面里当列表 key 用；带 Date.now 与 Math.random 的 id 本身也不追求复现。
//   - buildPracticeQueue / formatExplain / dedupeWrongQuestions / upsertWrongQuestion：
//     只被 images/**/pages/quiz/quiz.ts 调用，服务端一行都不碰。
package engine

import (
	"encoding/json"
	"log"
	"math"
	"strings"

	"github.com/HHSTU-IST/tutti/internal/bank"
	"github.com/HHSTU-IST/tutti/internal/jsrand"
)

// Letters 与引擎的 LETTERS 一致：选项标号只到 F。
// 组卷侧（internal/exam）渲染卷面用的是同一份标号表，所以在这里导出，两处不再各写一遍。
var Letters = []string{"A", "B", "C", "D", "E", "F"}

// 解答题没有客观判分：学员对照参考答案后自评，值即这两个口令之一。
const (
	EssaySelfRight = "right"
	EssaySelfWrong = "wrong"
)

// IsEssaySelfMark 对应 isEssaySelfMark：JS 的 === 对字符串才可能成立，
// 所以非字符串取值（数字、null、缺字段）一律判否。
func IsEssaySelfMark(value any) bool {
	text, ok := value.(string)
	if !ok {
		return false
	}
	return text == EssaySelfRight || text == EssaySelfWrong
}

// Option 是下发给客户端的一个选项。网页端只透出标号与文本，
// isCorrect / buttonClass 是小程序渲染用的，服务端用不到，因此不移植。
type Option struct {
	Value string
	Text  string
}

// Normalized 是 normalizeQuestion 产物里服务端会读的那几个字段。
type Normalized struct {
	TypeName  string
	TopicName string
	// Difficulty 对应 `normalized.difficulty || ""`：题库里 difficulty 只有字符串与缺键两种，
	// 缺键解码成空串，与 JS 的 `|| ""` 结果一致。
	Difficulty string
	Question   string
	Options    []Option
	// CorrectAnswer：单选是字母，判断是 A/B，填空与解答是 String(answer)。
	CorrectAnswer string
	OptionOrder   []int
	// HasOptionOrder 区分「JS 对象上没这个属性」与「空数组」：只有单选题带这个键，
	// 判断/填空/解答在 normalizeQuestion 里根本不写它，落盘与下发时该键必须不出现。
	HasOptionOrder bool
}

// Letter 复刻 `LETTERS[i] || "A"`：超出 F 的选项标号退回 A。
func Letter(index int) string {
	if index < 0 || index >= len(Letters) {
		return "A"
	}
	return Letters[index]
}

// restoreOptionOrder 按给定的题库下标顺序重排选项；不是「长度相符且每个下标恰好用一次」
// 的排列就返回 false，由调用方退回正常打乱。
func restoreOptionOrder(order []int, length int) ([]int, bool) {
	if len(order) != length {
		return nil, false
	}

	used := make([]bool, length)
	result := make([]int, 0, length)
	for _, index := range order {
		if index < 0 || index >= length || used[index] {
			return nil, false
		}
		used[index] = true
		result = append(result, index)
	}
	return result, true
}

// ParseOptionOrder 把落盘的 optionOrder 原文解成下标序列。
//
// JS 侧 restoreOptionOrder 的第一步是 Array.isArray，随后逐个 Number.isInteger，任一步不过就整体作废
// （退回重新打乱），所以这里「不是数组」与「含非整数」都返回 nil，语义相同。
// 超过 int32 的下标在 JS 里也是「整数但越界」，同样按作废处理。
func ParseOptionOrder(raw json.RawMessage) []int {
	var elements []json.RawMessage
	if err := json.Unmarshal(raw, &elements); err != nil {
		return nil
	}

	order := make([]int, 0, len(elements))
	for _, element := range elements {
		var value float64
		if err := json.Unmarshal(element, &value); err != nil {
			return nil
		}
		if math.IsNaN(value) || math.IsInf(value, 0) || value != math.Trunc(value) {
			return nil
		}
		if value > math.MaxInt32 || value < math.MinInt32 {
			return nil
		}
		order = append(order, int(value))
	}
	return order
}

// Normalize 对应 normalizeQuestion：把题库原题规整成一次练习用的题目。
//
// qtype 是「本次练习声明的题型」，取值不局限于四种（网页端会先过滤，但 resolveQid 之外
// 的调用方仍可能传进来）；JS 的分支是 judge / fill / essay 三条具名分支加一条兜底的选择题分支，
// 所以任何其它题型值都按单选处理，这里保持一致。
// 没有 fallbackTopic 参数：JS 侧的 `question.topic || fallbackTopic` 只喂 makeQuestionId，
// 那个 id 不透出到网页端，Go 侧就没有它的落点。
func Normalize(question *bank.Question, qtype, topicName string, optionOrder []int, rand jsrand.Rand) Normalized {
	switch qtype {
	case "judge":
		correct := "B"
		if question.AnswerTruthy() {
			correct = "A"
		}
		return Normalized{
			TypeName:      "判断题",
			TopicName:     topicName,
			Difficulty:    question.Difficulty,
			Question:      question.Text,
			CorrectAnswer: correct,
			// JS 里两个选项都带 isCorrect，网页端只读 value/text，这里等价地产出标号与文本。
			Options: []Option{{Value: "A", Text: "正确"}, {Value: "B", Text: "错误"}},
		}
	case "fill":
		return Normalized{
			TypeName:      "填空题",
			TopicName:     topicName,
			Difficulty:    question.Difficulty,
			Question:      question.Text,
			CorrectAnswer: question.AnswerString(),
		}
	case "essay":
		// 解答题没有客观答案可自动判分：correctAnswer 存参考答案，作答由学员自评（right / wrong）。
		return Normalized{
			TypeName:      "解答题",
			TopicName:     topicName,
			Difficulty:    question.Difficulty,
			Question:      question.Text,
			CorrectAnswer: question.AnswerString(),
		}
	}

	return normalizeChoice(question, topicName, optionOrder, rand)
}

// normalizeChoice 是单选分支：校验答案下标、按 fixedOptions 决定是否打乱、算出最终标号。
func normalizeChoice(question *bank.Question, topicName string, optionOrder []int, rand jsrand.Rand) Normalized {
	answer := question.AnswerNumber()
	optionCount := len(question.Options)

	// 题库结构测试会在源头拦住这两种脏数据，这里再留一道运行时告警：
	// 静默把越界答案兜成 A 会让学员被教错题，得让人看见。
	if math.IsNaN(answer) || answer != math.Trunc(answer) || answer < 0 || answer >= float64(optionCount) {
		log.Printf("[题库异常] 单选答案索引越界：answer=%s，选项数=%d，题干=%s", answerText(question, answer), optionCount, question.Text)
	}
	if optionCount > len(Letters) {
		log.Printf("[题库异常] 单选选项超过 %d 个：%d 个，题干=%s", len(Letters), optionCount, question.Text)
	}

	ordered := make([]int, optionCount)
	for index := range ordered {
		ordered[index] = index
	}

	// optionOrder 是网页端复原进行中的练习用的：那边只落盘「题库下标的显示顺序」，
	// 于是换个进程/实例也能还原出同一套选项。顺序不合法就退回正常打乱——正确答案是按最终顺序算的，
	// 最坏只是换个标号，不会把对的判成错的。
	shuffled, ok := restoreOptionOrder(optionOrder, optionCount)
	if !ok {
		// fixedOptions：选项本身就是「A/B/C/D」这类定位标签（图里的四个选项靠字母指代），
		// 打乱后题意会错位，所以按题库原序输出；其余题目照旧随机打乱。
		if question.FixedOptions {
			shuffled = ordered
		} else {
			shuffled = jsrand.Shuffle(ordered, rand)
		}
	}

	// findIndex 找不到时是 -1，Math.max(0, -1) 兜成 0；answer 为 NaN 时比较一律 false，同样落 0。
	correctIndex := 0
	for index, original := range shuffled {
		if float64(original) == answer {
			correctIndex = index
			break
		}
	}

	options := make([]Option, 0, len(shuffled))
	for index, original := range shuffled {
		options = append(options, Option{Value: Letter(index), Text: question.Options[original]})
	}

	return Normalized{
		TypeName:       "单选题",
		TopicName:      topicName,
		Difficulty:     question.Difficulty,
		Question:       question.Text,
		Options:        options,
		CorrectAnswer:  Letter(correctIndex),
		OptionOrder:    shuffled,
		HasOptionOrder: true,
	}
}

// answerText 给告警消息用：JS 模板串里的 ${answer} 对数字走 String(number)，
// 非数字（字符串、布尔、null）则原样是那个值的文本。
func answerText(question *bank.Question, answer float64) string {
	if !math.IsNaN(answer) {
		return bank.JSNumber(answer)
	}
	return strings.TrimSpace(string(question.Answer))
}

// QuestionText 对应 getQuestionText：填空题把四个下划线拉成六个，免得空格太窄不像要填的样子。
func QuestionText(text, qtype string) string {
	if qtype == "fill" {
		return strings.ReplaceAll(text, "____", "______")
	}
	return text
}
