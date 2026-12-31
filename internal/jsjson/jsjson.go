// Package jsjson 按 JS 的 JSON.stringify 语义编码 JSON 文本。
//
// Go 的 encoding/json 与它在字节层面有三处不同，任何一处都会让接口响应体与 Node 版不一致：
//   - encoding/json 默认把 < > & 转义成 \u003c \u003e \u0026，JSON.stringify 不转；
//   - 键序：Go 的 map 无序，而 Node 的对象字面量按书写序输出，所以这里只提供有序构造器；
//   - undefined：JSON.stringify 会整个丢掉值为 undefined 的对象属性，Go 没有对应概念。
//
// 逐字节比对是这一系列移植的验收口径（见 internal/exam/contract_test.go），
// 响应体的字节同样在口径之内，故宁可自己写这个小编码器。
package jsjson

import (
	"strconv"
	"strings"

	"github.com/HHSTU-IST/tutti/internal/bank"
)

// Node 是可编码的 JSON 节点。
type Node interface {
	appendJSON(dst []byte) []byte
}

// Missing 表示 JS 里的 undefined：作对象属性时该键不出现，作数组元素时输出 null。
type Missing struct{}

// Str 是字符串。
type Str string

// Num 是数字，按 JS 的 String(number) 打印（整数不带 .0）。
type Num float64

// Int 是整数。
type Int int

// Bool 是布尔。
type Bool bool

// Nil 是 null。
type Nil struct{}

// Raw 是已编码好的 JSON 片段，用于把上游产出的文本原样嵌进来（不校验，调用方负责它是合法 JSON）。
type Raw string

func (Missing) appendJSON(dst []byte) []byte { return dst }

func (v Str) appendJSON(dst []byte) []byte { return appendString(dst, string(v)) }

func (v Num) appendJSON(dst []byte) []byte { return appendNumber(dst, float64(v)) }

func (v Int) appendJSON(dst []byte) []byte { return appendNumber(dst, float64(v)) }

func (v Bool) appendJSON(dst []byte) []byte { return append(dst, strconv.FormatBool(bool(v))...) }

func (Nil) appendJSON(dst []byte) []byte { return append(dst, "null"...) }

func (v Raw) appendJSON(dst []byte) []byte { return append(dst, string(v)...) }

// appendNumber 复刻 JSON.stringify 的数字规则：0/-0 都是 "0"，非有限值是 null。
func appendNumber(dst []byte, value float64) []byte {
	if value == 0 {
		return append(dst, "0"...)
	}

	text := bank.JSNumber(value)
	if strings.ContainsAny(text, "NnIi") {
		return append(dst, "null"...)
	}
	return append(dst, text...)
}

// Obj 是按写入序输出的对象。
type Obj struct {
	keys   []string
	values []Node
}

// NewObj 造一个空对象。
func NewObj() *Obj { return &Obj{} }

// Set 写入一个键。
//
// 值为 Missing 或 nil 接口时该键不出现（同键已存在则删掉它），与 JSON.stringify 丢 undefined 属性一致；
// 重复写入保留首次出现的位置、只换值，与 `obj[k] = v` 的 JS 语义一致。
func (o *Obj) Set(key string, value Node) *Obj {
	if value == nil || isMissing(value) {
		return o.drop(key)
	}

	for index, existing := range o.keys {
		if existing == key {
			o.values[index] = value
			return o
		}
	}

	o.keys = append(o.keys, key)
	o.values = append(o.values, value)
	return o
}

// SetString / SetInt / SetBool / SetNil 是常见取值顺手写法，传 Missing 表示不写这个键。
func (o *Obj) SetString(key, value string) *Obj { return o.Set(key, Str(value)) }

func (o *Obj) SetInt(key string, value int) *Obj { return o.Set(key, Int(value)) }

func (o *Obj) SetBool(key string, value bool) *Obj { return o.Set(key, Bool(value)) }

func (o *Obj) drop(key string) *Obj {
	for index, existing := range o.keys {
		if existing == key {
			o.keys = append(o.keys[:index], o.keys[index+1:]...)
			o.values = append(o.values[:index], o.values[index+1:]...)
			return o
		}
	}
	return o
}

// Merge 把另一份对象的键按原序接在后面，对应 Object.assign(target, source)：
// 同名键只换值、保留首次出现的位置，新键按 source 的书写序追加。
func (o *Obj) Merge(src *Obj) *Obj {
	if src == nil {
		return o
	}
	for index, key := range src.keys {
		o.Set(key, src.values[index])
	}
	return o
}

// Get 取一个键的值，键不存在时返回 nil。用于「写出来的对象再自己读一眼」这类自检，
// 例如 quizstore 要确认 items 真是数组才落盘。
func (o *Obj) Get(key string) Node {
	for index, existing := range o.keys {
		if existing == key {
			return o.values[index]
		}
	}
	return nil
}

// Len 是将被输出的键数。
func (o *Obj) Len() int { return len(o.keys) }

// Has 判键是否已写入（Missing 值不算写入，与 JS 里属性值为 undefined 时「读不出来」一致）。
func (o *Obj) Has(key string) bool {
	for _, existing := range o.keys {
		if existing == key {
			return true
		}
	}
	return false
}

func (o *Obj) appendJSON(dst []byte) []byte {
	dst = append(dst, '{')
	for index, key := range o.keys {
		if index > 0 {
			dst = append(dst, ',')
		}
		dst = appendString(dst, key)
		dst = append(dst, ':')
		dst = o.values[index].appendJSON(dst)
	}
	return append(dst, '}')
}

// Arr 是数组，nil 元素输出 null（与 JSON.stringify 对数组内 undefined 的处理一致）。
type Arr struct {
	items []Node
}

func NewArr(items ...Node) *Arr { return &Arr{items: items} }

func (a *Arr) Push(item Node) *Arr {
	a.items = append(a.items, item)
	return a
}

func (a *Arr) Len() int { return len(a.items) }

// ArrOfStrings 把字符串切片摊成 JSON 数组，省去调用处一个 Push 循环。
func ArrOfStrings(items []string) *Arr {
	arr := NewArr()
	for _, item := range items {
		arr.Push(Str(item))
	}
	return arr
}

func (a *Arr) appendJSON(dst []byte) []byte {
	dst = append(dst, '[')
	for index, item := range a.items {
		if index > 0 {
			dst = append(dst, ',')
		}
		if item == nil || isMissing(item) {
			dst = append(dst, "null"...)
			continue
		}
		dst = item.appendJSON(dst)
	}
	return append(dst, ']')
}

// Encode 输出整份 JSON 文本。
func Encode(node Node) string {
	if node == nil {
		return "null"
	}
	return string(node.appendJSON(nil))
}

// EncodeIndent 按 JSON.stringify(value, null, indent) 的规则输出多行文本。
//
// 落盘格式里账号表、错题本、运行状态都是两空格缩进 + 结尾换行，接口响应则是紧凑文本，
// 两种都要能逐字节复现——Node 与 Go 共用同一份磁盘文件，缩进不一致就等于改了别人的文件。
// 空对象/空数组输出 {} 与 []（JS 如此），Raw 里的上游 JSON 原样嵌入、不重排缩进。
func EncodeIndent(node Node, indent string) string {
	if node == nil {
		return "null"
	}
	var dst []byte
	return string(appendIndented(dst, node, indent, ""))
}

func appendIndented(dst []byte, node Node, indent, prefix string) []byte {
	switch typed := node.(type) {
	case *Obj:
		if len(typed.keys) == 0 {
			return append(dst, '{', '}')
		}
		inner := prefix + indent
		dst = append(dst, '{', '\n')
		for index, key := range typed.keys {
			if index > 0 {
				dst = append(dst, ',', '\n')
			}
			dst = append(dst, inner...)
			dst = appendString(dst, key)
			dst = append(dst, ':', ' ')
			dst = appendIndented(dst, typed.values[index], indent, inner)
		}
		dst = append(dst, '\n')
		return append(append(dst, prefix...), '}')

	case *Arr:
		if len(typed.items) == 0 {
			return append(dst, '[', ']')
		}
		inner := prefix + indent
		dst = append(dst, '[', '\n')
		for index, item := range typed.items {
			if index > 0 {
				dst = append(dst, ',', '\n')
			}
			dst = append(dst, inner...)
			if item == nil || isMissing(item) {
				dst = append(dst, "null"...)
				continue
			}
			dst = appendIndented(dst, item, indent, inner)
		}
		dst = append(dst, '\n')
		return append(append(dst, prefix...), ']')

	default:
		return node.appendJSON(dst)
	}
}

func isMissing(node Node) bool {
	_, ok := node.(Missing)
	return ok
}

// IsArray 判一个节点在 JS 里是不是数组（对应 Array.isArray）。
//
// 构造出来的 *Arr 直接判型；从上游整段嵌进来的 Raw 片段按第一个非空白字符判——
// 调用方手里常常两者都有（banks.Reference 造的是 *Arr，quizstore 收到的可能是磁盘原文）。
func IsArray(node Node) bool {
	switch typed := node.(type) {
	case *Arr:
		return true
	case Raw:
		return strings.HasPrefix(strings.TrimSpace(string(typed)), "[")
	default:
		return false
	}
}

// appendString 按 JSON.stringify 的规则转义字符串。
//
// 要转：反斜杠、双引号、\b \f \n \r \t，以及其余 < 0x20 的控制字符（写成 \u00xx，小写十六进制）。
// 不转：< > &、U+2028/U+2029（ES2019 起在 JSON 字面量里合法）、DEL(0x7F) 以及所有可打印字符。
// Go 的 string 装不下孤立代理项（解码时会变成 U+FFFD），所以这里不需要 JS 那套 \udXXX 分支。
func appendString(dst []byte, text string) []byte {
	dst = append(dst, '"')
	for _, r := range text {
		switch r {
		case '\\':
			dst = append(dst, `\\`...)
		case '"':
			dst = append(dst, `\"`...)
		case '\b':
			dst = append(dst, `\b`...)
		case '\f':
			dst = append(dst, `\f`...)
		case '\n':
			dst = append(dst, `\n`...)
		case '\r':
			dst = append(dst, `\r`...)
		case '\t':
			dst = append(dst, `\t`...)
		default:
			if r < 0x20 {
				dst = append(dst, `\u00`...)
				dst = append(dst, hexLower(byte(r>>4)), hexLower(byte(r&0xF)))
				continue
			}
			dst = appendRune(dst, r)
		}
	}
	return append(dst, '"')
}

func appendRune(dst []byte, r rune) []byte {
	switch {
	case r < 0x80:
		return append(dst, byte(r))
	case r < 0x800:
		return append(dst, byte(0xC0|r>>6), byte(0x80|r&0x3F))
	case r < 0x10000:
		return append(dst, byte(0xE0|r>>12), byte(0x80|(r>>6)&0x3F), byte(0x80|r&0x3F))
	default:
		return append(dst, byte(0xF0|r>>18), byte(0x80|(r>>12)&0x3F), byte(0x80|(r>>6)&0x3F), byte(0x80|r&0x3F))
	}
}

func hexLower(b byte) byte {
	if b < 10 {
		return '0' + b
	}
	return 'a' + (b - 10)
}
