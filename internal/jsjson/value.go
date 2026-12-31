// JS 的取值语义：JSON 值在 `String(v || "")` 这一串惯用写法下会变成什么。
//
// 服务端到处是这种写法（`String(submitted || "")`、`String(item.courseId || quiz.courseId || "")`），
// 收到的又是客户端或磁盘上的任意 JSON，所以必须按 JS 的真值表与 ToString 来算，
// 不能假设「一定是字符串」。响应体要逐字节对上 Node 版，这些取值就得逐字节对上。
package jsjson

import (
	"encoding/json"
	"math"
	"strconv"
	"strings"

	"github.com/HHSTU-IST/tutti/internal/bank"
	"github.com/HHSTU-IST/tutti/internal/jsstr"
)

// Truthy 判一段 JSON 原文在 JS 里是否为真值。
//
// JSON 里能出现的假值只有 null、false、空串、0（以及文本写成 -0 的负零）；
// 空数组与空对象在 JS 里都是真值，这里不特判，与 JS 一致。
func Truthy(raw json.RawMessage) bool {
	switch strings.TrimSpace(string(raw)) {
	case "", "null", "false", `""`, "0", "-0":
		return false
	default:
		return true
	}
}

// Text 复刻 JS 的 String(value || "")：假值一律给空串，真值按 ToString 展开。
//
// value 是 encoding/json 的解码结果（nil / bool / float64 / string / []any / map[string]any）。
// 数组按 JS 的 join(",") 递归展开，对象一律 "[object Object]"——JS 里 String({}) 就是这个。
func Text(value any) string {
	switch typed := value.(type) {
	case nil:
		return ""
	case bool:
		if !typed {
			return ""
		}
		return "true"
	case float64:
		if typed == 0 || math.IsNaN(typed) {
			return ""
		}
		return bank.JSNumber(typed)
	case string:
		return typed
	case []any:
		parts := make([]string, 0, len(typed))
		for _, element := range typed {
			// null 与 undefined 在 join 里是空串，嵌套数组继续摊平。
			if element == nil {
				parts = append(parts, "")
				continue
			}
			parts = append(parts, Text(element))
		}
		return strings.Join(parts, ",")
	case map[string]any:
		return "[object Object]"
	default:
		return ""
	}
}

// TextRaw 对一段 JSON 原文做 String(v || "")，先解码再走 Text。
func TextRaw(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}

	var value any
	if err := json.Unmarshal(raw, &value); err != nil {
		return ""
	}
	return Text(value)
}

// TextLoose 复刻 JS 的 String(value ?? "")：只有 null / undefined 落到空串，
// 假值 0、false、"" 都按各自的文本留下。
//
// 与 Text 的差别看着小，落点很实在：出卷表单里 `String(value == null ? "" : value)`
// 是「没填才算空」，`.trim()` 之后 0 会当合法输入继续走校验，而按 Text 就变成空串、
// 直接跳过校验退回默认值——填了 0 的年份被静默丢掉。
func TextLoose(value any) string {
	switch typed := value.(type) {
	case nil:
		return ""
	case bool:
		return strconv.FormatBool(typed)
	case float64:
		if math.IsNaN(typed) {
			return "NaN"
		}
		return bank.JSNumber(typed)
	case string:
		return typed
	case []any:
		parts := make([]string, 0, len(typed))
		for _, element := range typed {
			// null 与 undefined 在 join 里是空串，false / 0 保留自己的文本。
			if element == nil {
				parts = append(parts, "")
				continue
			}
			parts = append(parts, TextLoose(element))
		}
		return strings.Join(parts, ",")
	case map[string]any:
		return "[object Object]"
	default:
		return ""
	}
}

// TextNullish 对一段 JSON 原文做 String(v ?? "")，原文为空即键不存在（undefined）。
func TextNullish(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}

	var value any
	if err := json.Unmarshal(raw, &value); err != nil {
		return ""
	}
	return TextLoose(value)
}

// Number 复刻 JS 的 Number(value)：限流与时间戳收口都是 `Number(客户端/磁盘上的任意值)`，
// 假值与脏值都要按 JS 的转换表来，否则「Node 认、Go 不认」会让同一份文件的错题计数分叉。
//
// JSON 里可能出现的取值：null→0、true→1、false→0、数字→自身、字符串→按 StringToNumber、
// 数组→先 join 再转（[]→0、[5]→5、[1,2]→NaN）、对象→NaN。
func Number(value any) float64 {
	switch typed := value.(type) {
	case nil:
		return 0
	case bool:
		if typed {
			return 1
		}
		return 0
	case float64:
		return typed
	case string:
		return numberFromString(typed)
	case []any:
		return numberFromString(Text(typed))
	default:
		return math.NaN()
	}
}

// NumberRaw 对一段 JSON 原文做 Number(v)。
//
// 原文为空表示「这个键在对象里不存在」，对应 JS 的 Number(undefined) = NaN——不是 0。
// 这一点很要紧：`Number(record.expiresAt) <= Date.now()` 在字段缺失时是 false，
// 于是那份会话按「永不过期」处理，按 0 算就会把好端端的文件当过期删掉。
func NumberRaw(raw json.RawMessage) float64 {
	if len(raw) == 0 {
		return math.NaN()
	}

	var value any
	if err := json.Unmarshal(raw, &value); err != nil {
		return math.NaN()
	}
	return Number(value)
}

// numberFromString 是 JS 的 StringToNumber：先按 JS 的空白表去空白，空串为 0，
// Infinity 拼写为无穷，0x 前缀按十六进制整数，其余必须是十进制或科学计数法字面量。
//
// 不能直接丢给 strconv.ParseFloat：它认 "Inf"、"NaN"、"1_000" 之外的下划线不认，
// 但 "Infinity"/"NaN" 拼写与 JS 不完全同表（JS 不认 "Inf"），十六进制浮点 "0x1p3" JS 也不认。
func numberFromString(text string) float64 {
	trimmed := jsstr.Trim(text)
	if trimmed == "" {
		return 0
	}
	switch trimmed {
	case "Infinity", "+Infinity":
		return math.Inf(1)
	case "-Infinity":
		return math.Inf(-1)
	}

	if len(trimmed) > 2 && (trimmed[:2] == "0x" || trimmed[:2] == "0X") {
		value, err := strconv.ParseInt(trimmed[2:], 16, 64)
		if err != nil {
			return math.NaN()
		}
		return float64(value)
	}
	if !isDecimalLiteral(trimmed) {
		return math.NaN()
	}

	value, err := strconv.ParseFloat(trimmed, 64)
	if err != nil {
		return math.NaN()
	}
	return value
}

// isDecimalLiteral 校验 JS 十进制字面量（含科学计数法）：可选正负号、至多一个小数点、可选 e 指数。
// 至少要有数字：".5" 与 "5." 合法，"." 与 "e5" 非法。
func isDecimalLiteral(text string) bool {
	body := text
	if body[0] == '+' || body[0] == '-' {
		body = body[1:]
	}

	digits := 0
	for digits < len(body) && body[digits] >= '0' && body[digits] <= '9' {
		digits++
	}
	rest := body[digits:]

	if rest != "" && rest[0] == '.' {
		rest = rest[1:]
		frac := 0
		for frac < len(rest) && rest[frac] >= '0' && rest[frac] <= '9' {
			frac++
		}
		digits += frac
		rest = rest[frac:]
	}
	if digits == 0 {
		return false
	}

	if rest == "" {
		return true
	}
	if rest[0] != 'e' && rest[0] != 'E' {
		return false
	}
	rest = rest[1:]
	if rest != "" && (rest[0] == '+' || rest[0] == '-') {
		rest = rest[1:]
	}
	if rest == "" {
		return false
	}
	for i := 0; i < len(rest); i++ {
		if rest[i] < '0' || rest[i] > '9' {
			return false
		}
	}
	return true
}
