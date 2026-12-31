// Package bank 读取与 Node 端同一份题库真源 data/topic-<课程码>.ts。
//
// 题库文件按仓库约定是「module.exports = { …严格 JSON… }」：文件头注释写明了这一点，
// scripts/topic-bank.test.ts 也逐题钉住「JSON 文本与 require 结果一致」。
// 所以这里不需要把 .ts 转成 JSON、也不需要一个构建步骤，剥掉外壳直接 json.Unmarshal 即可，
// Node 端改完题库重启生效的性质在 Go 侧同样成立。
package bank

import (
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"

	"github.com/HHSTU-IST/tutti/internal/jsonorder"
)

// 课程码规则与 scripts/load-topic-bank.ts 一致：只允许 \w 与连字符，
// 顺手挡住 ../ 这类把课程码拼成路径的写法。
var courseCodePattern = regexp.MustCompile(`^[\w-]+$`)

// module.exports 外壳：前缀到等号、后缀到分号，中间就是 JSON 正文。
var exportsPrefix = regexp.MustCompile(`(?s)^.*?module\.exports\s*=\s*`)
var exportsSuffix = regexp.MustCompile(`\s*;\s*$`)

// Question 是题库里的一道原始题。answer 的 JSON 类型按题型不同（单选是数字下标、
// 判断是布尔、填空与解答是文本），所以保留原文，由下面的取值方法按 JS 语义解释。
type Question struct {
	Text         string          `json:"question"`
	Options      []string        `json:"options"`
	Answer       json.RawMessage `json:"answer"`
	Difficulty   string          `json:"difficulty"`
	Prompt       string          `json:"prompt"`
	FixedOptions bool            `json:"fixedOptions"`
	// Explain / Explanation 对应 buildItem 里的 question.explain || question.explanation || ""。
	// 目前七门课题库只用 explain，Explanation 是 JS 侧的兜底键，移植要一并留着。
	Explain     string `json:"explain"`
	Explanation string `json:"explanation"`
	// Topic 由 Questions 附上（Node 端 getQuestions 用 Object.assign 复制一份再打 topic 标记）。
	Topic string `json:"-"`
}

// ExplainText 复刻 question.explain || question.explanation || ""。
func (q *Question) ExplainText() string {
	if q.Explain != "" {
		return q.Explain
	}
	return q.Explanation
}

// Config 是题库 _config：课程标题、专题顺序与专题名，两端与组卷共用。
type Config struct {
	Title        string            `json:"title"`
	TopicOrder   []string          `json:"topicOrder"`
	TopicNameMap map[string]string `json:"topicNameMap"`
}

type topic struct {
	Single []*Question `json:"single"`
	Judge  []*Question `json:"judge"`
	Fill   []*Question `json:"fill"`
	Essay  []*Question `json:"essay"`
	// HasSingle / HasJudge 记的是「JSON 里有没有这个键」，与数组是否为空无关：
	// web/catalog.ts 的 isTopicBank 判的是 "single" in value || "judge" in value，
	// 一个只有 fill 的顶层对象在 Node 侧不算题库，光看解码后的切片长度分不出来。
	HasSingle bool
	HasJudge  bool
}

// isTopicBank 对应 web/catalog.ts 的 isTopicBank：顶层得是对象且带 single 或 judge 键。
func (t topic) isTopicBank() bool { return t.HasSingle || t.HasJudge }

// Bank 是一门课的题库。
type Bank struct {
	Code   string
	Config Config
	// TopicOrder 复刻 web/catalog.ts 的 deriveTopicOrder：优先 _config.topicOrder，
	// 缺失时退回题库键序（注意 Node 的退回分支只排除 _config，不排除 calcQuestions
	// 这类顶层数组，取题时自然取不到东西，行为一致即可）。
	TopicOrder    []string
	TopicNames    map[string]string
	Topics        map[string]topic
	CalcQuestions []*Question
	Combined      []*Question
}

// StrictJSONBody 剥掉 module.exports 外壳，返回 JSON 正文。
func StrictJSONBody(text string) (string, error) {
	if !strings.Contains(text, "module.exports") {
		return "", fmt.Errorf("题库文件里没有 module.exports，不符合「纯数据题库」的约定")
	}

	body := exportsSuffix.ReplaceAllString(exportsPrefix.ReplaceAllString(text, ""), "")
	if strings.TrimSpace(body) == "" {
		return "", fmt.Errorf("剥掉 module.exports 之后题库正文为空")
	}
	return body, nil
}

// Load 从题库来源读一门课的题库（仓库目录或内嵌资产，见 Source）。
func Load(src Source, code string) (*Bank, error) {
	path, ok := topicKey(code)
	if !ok {
		return nil, fmt.Errorf("课程 id 不合法：%q", code)
	}

	raw, err := src.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf(
			"未找到课程 %q 的题库：%s（题库文件名必须是 data/topic-<课程id>.ts，且只写纯数据）: %w",
			code, src.Label()+"/data/topic-"+code+".ts", err,
		)
	}

	body, err := StrictJSONBody(string(raw))
	if err != nil {
		return nil, fmt.Errorf("题库 %s 不是约定的纯数据格式: %w", path, err)
	}

	members, err := jsonorder.Object([]byte(body))
	if err != nil {
		return nil, fmt.Errorf("题库 %s 的正文不是合法 JSON: %w", path, err)
	}

	target := &Bank{
		Code:       code,
		TopicNames: map[string]string{},
		Topics:     map[string]topic{},
	}

	for _, member := range members {
		switch member.Key {
		case "_config":
			var config Config
			if err := json.Unmarshal(member.Raw, &config); err != nil {
				return nil, fmt.Errorf("题库 %s 的 _config 不合法: %w", path, err)
			}
			target.Config = config
			if config.TopicNameMap != nil {
				target.TopicNames = config.TopicNameMap
			}
		case "calcQuestions", "combined":
			list := []*Question{}
			if err := json.Unmarshal(member.Raw, &list); err != nil {
				return nil, fmt.Errorf("题库 %s 的 %s 不是题目数组: %w", path, member.Key, err)
			}
			if member.Key == "calcQuestions" {
				target.CalcQuestions = list
			} else {
				target.Combined = list
			}
		default:
			if !strings.HasPrefix(strings.TrimSpace(string(member.Raw)), "{") {
				// 顶层的数组或标量不是专题（py 的 combined 就是数组）：Node 侧的
				// isTopicBank 也认它不出来，目录与抽题都不会碰到，这里同样不登记。
				continue
			}

			var tp topic
			if err := json.Unmarshal(member.Raw, &tp); err != nil {
				// 顶层出现既不是专题也不是数组的键：Node 端会把整个文件 require 进来照用，
				// 这里同样不让它悄悄消失，因为专题键决定抽题范围。
				return nil, fmt.Errorf("题库 %s 的专题 %q 结构不合法: %w", path, member.Key, err)
			}
			// 缺键时 encoding/json 留 nil、写 `"single": []` 时给空切片，正好区分得出
			// 「有没有这个键」——本仓库的题库由 scripts/topic-bank.test.ts 钉成纯数组，
			// 不存在 `"single": null` 这种把两者混起来的写法。
			tp.HasSingle = tp.Single != nil
			tp.HasJudge = tp.Judge != nil
			target.Topics[member.Key] = tp
		}
	}

	if len(target.Config.TopicOrder) > 0 {
		target.TopicOrder = target.Config.TopicOrder
	} else {
		target.TopicOrder = withoutConfig(members.Keys())
	}

	return target, nil
}

// Questions 取某专题某题型的题目，返回带 topic 标记的副本（与 Node 端 getQuestions 同构）。
func (b *Bank) Questions(topicKey, qtype string) []*Question {
	tp, ok := b.Topics[topicKey]
	if !ok {
		return nil
	}

	var source []*Question
	switch qtype {
	case "single":
		source = tp.Single
	case "judge":
		source = tp.Judge
	case "fill":
		source = tp.Fill
	case "essay":
		source = tp.Essay
	default:
		return nil
	}

	copied := make([]*Question, 0, len(source))
	for _, question := range source {
		clone := *question
		clone.Topic = topicKey
		copied = append(copied, &clone)
	}
	return copied
}

// number 把 answer 原文按数字解释；原文不是数字时返回 NaN。
func (q *Question) number() float64 {
	var value float64
	if err := json.Unmarshal(q.Answer, &value); err != nil {
		return math.NaN()
	}
	return value
}

// text 把 answer 原文按字符串取出；原文不是字符串时返回空串与 false。
func (q *Question) text() (string, bool) {
	var value string
	if err := json.Unmarshal(q.Answer, &value); err != nil {
		return "", false
	}
	return value, true
}

// AnswerNumber 把 answer 原文按 JSON 数字取出；原文不是数字时返回 NaN，
// 这样后续的 size/相等比较与 JS 里「非数字参与比较一律 false」同构。
func (q *Question) AnswerNumber() float64 {
	return q.number()
}

// AnswerIndex 是单选的选项下标（Node 端直接取 question.answer）。
func (q *Question) AnswerIndex() int {
	value := q.number()
	if math.IsNaN(value) {
		return 0
	}
	return int(value)
}

// AnswerTruthy 复刻 JS 的 question.answer ? "A" : "B"：布尔看本身，数字看是否非零，
// 字符串看是否非空，null 为假。判断题题库目前一律是布尔，这里按 JS 语义兜住其余写法。
func (q *Question) AnswerTruthy() bool {
	switch value := string(q.Answer); {
	case value == "true":
		return true
	case value == "false", value == "null":
		return false
	case strings.HasPrefix(value, `"`):
		text, ok := q.text()
		return ok && text != ""
	default:
		number := q.number()
		return !math.IsNaN(number) && number != 0
	}
}

// AnswerString 复刻 JS 的 String(question.answer)：填空与解答的参考答案。
func (q *Question) AnswerString() string {
	if text, ok := q.text(); ok {
		return text
	}

	number := q.number()
	if math.IsNaN(number) {
		// null 在 JS 里 String(null) === "null"，其余非标量同理，原样给出以免静默变空串。
		return strings.TrimSpace(string(q.Answer))
	}
	return JSNumber(number)
}

// JSNumber 按 ECMAScript 的 Number::toString 打印浮点。
//
// 不能直接抄 strconv 的格式化：Go 的 'g' 与 JS 的断档完全不同，
// 例如 0.1+0.2 在 JS 里是 "0.30000000000000004"，Go 'g' 给 "0.3"；
// 1798691495862.3171（题库指纹里的 mtimeMs）JS 走定点，Go 'g' 会写成科学计数法。
// 算法照规范走：取最短可回读数字串 digits（m 位），再按小数点位置 p 分四档。
func JSNumber(value float64) string {
	if math.IsNaN(value) {
		return "NaN"
	}
	if math.IsInf(value, 1) {
		return "Infinity"
	}
	if math.IsInf(value, -1) {
		return "-Infinity"
	}
	if value == 0 {
		// -0 与 0 在 JS 里都是 "0"。
		return "0"
	}

	sign := ""
	if value < 0 {
		sign = "-"
		value = -value
	}

	// 'e' 形式给出最短数字串与指数，例如 "1.7350000001234e+12"。
	text := strconv.FormatFloat(value, 'e', -1, 64)
	mantissa, exponentText, _ := strings.Cut(text, "e")
	exponent, err := strconv.Atoi(exponentText)
	if err != nil {
		// 走到这里说明 FormatFloat 的格式和预期不符，宁可原样给出也不静默变成 0。
		return sign + text
	}

	integerPart, fractionPart, _ := strings.Cut(mantissa, ".")
	digits := integerPart + fractionPart
	// 最短表示一般不带尾零，兜一下以免插入的小数点位置算错。
	digits = strings.TrimRight(digits, "0")
	if digits == "" {
		return sign + "0"
	}

	// p 是小数点相对 digits 的位置：值 = 0.digits × 10^p。
	point := exponent + 1
	switch {
	case point > -6 && point <= 0:
		return sign + "0." + strings.Repeat("0", -point) + digits
	case point > 0 && point <= 21 && len(digits) <= point:
		return sign + digits + strings.Repeat("0", point-len(digits))
	case point > 0 && point <= 21:
		return sign + digits[:point] + "." + digits[point:]
	}

	power := point - 1
	mantissaText := digits[:1]
	if len(digits) > 1 {
		mantissaText += "." + digits[1:]
	}
	if power < 0 {
		return sign + mantissaText + "e-" + strconv.Itoa(-power)
	}
	return sign + mantissaText + "e+" + strconv.Itoa(power)
}
