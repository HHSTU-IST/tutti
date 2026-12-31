// Package jsstr 按 JS 的字符串语义处理空白与大小写。
//
// 这里的东西看着微不足道，却是逐字节比对最容易翻车的地方：JS 正则里的 \s 与 .trim()
// 认全角空格 U+3000、不换行空格 U+00A0、零宽不换行 U+FEFF，RE2 的 \s 一个都不认；
// 题库里确实存在全角空格（`甲　乙` 这种），一旦按 Go 语义办，卷面与判分就会两边分叉。
//
// internal/exam（打印页）与 internal/banks（填空判分）都要用同一判据，所以只放这一份。
package jsstr

import (
	"regexp"
	"strings"
	"unicode/utf8"
)

// SpaceClass 是等价于 JS 正则 `\s` 的字符类文本，供调用方拼进自己的模式。
const SpaceClass = `[\t\n\v\f\r \x{00a0}\x{1680}\x{2000}-\x{200a}\x{2028}\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}]`

// spaceRun 对应 JS 的 /\s+/g。
var spaceRun = regexp.MustCompile(SpaceClass + "+")

// IsSpace 判一个码点在 JS 里算不算空白。
func IsSpace(r rune) bool {
	switch r {
	case '\t', '\n', '\v', '\f', '\r', ' ', 0x00A0, 0x1680, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF:
		return true
	}
	return r >= 0x2000 && r <= 0x200A
}

// Trim 对应 String.prototype.trim。
func Trim(text string) string {
	return strings.TrimFunc(text, IsSpace)
}

// CollapseSpaces 对应 replace(/\s+/g, " ")：连续的空白整体换成一个空格。
func CollapseSpaces(text string) string {
	return spaceRun.ReplaceAllString(text, " ")
}

// StripSpaces 对应 replace(/\s+/g, "")：整段删掉空白，填空判分比的是这个。
func StripSpaces(text string) string {
	return spaceRun.ReplaceAllString(text, "")
}

// Lower 对应 String.prototype.toLowerCase。
//
// Go 的 strings.ToLower 走 Unicode 简单映射，JS 走带条件规则的默认大小写转换，
// 差异只在希腊语词尾 sigma、U+0130 一类字符上；本仓库的题面与答案文本里没有出现，
// 填空判分的逐字节契约（internal/banks/contract_test.go）会盯着真实数据，一旦引入就会红。
func Lower(text string) string {
	return strings.ToLower(text)
}

// Upper 对应 String.prototype.toUpperCase：单选与判断比的是选项标号，学员答 "a" 也算对。
func Upper(text string) string {
	return strings.ToUpper(text)
}

// SliceEnd 对应 String.prototype.slice(0, end)，按 UTF-16 码元计数而不是按字节或 rune。
//
// 错题本把用户提交的答案与导入文本限长（200 / 2000 / 20000 码元），JS 在增补平面字符（emoji）
// 上算两个：按 rune 截会多留一个字符，落盘内容就与 Node 版不同；长度限制本身就是判据的一部分，
// 所以这里必须照 JS 的数法数。end 超出长度时原样返回。
//
// 有意的一处差异：JS 能在 emoji 中间切出孤立代理项（JSON 里写成 \udXXX），Go 的 string 装不下，
// 所以这里在字符边界停住。只有「截断点正好落在 astral 字符中间」时才会不同，限长的两个字段
// （学员答案 200 码元、题目文本 20000 码元）实际数据碰不到。
func SliceEnd(text string, end int) string {
	if end < 0 {
		end = 0
	}

	units := 0
	for offset, r := range text {
		width := 1
		if r > 0xFFFF {
			width = 2
		}
		if units+width > end {
			return text[:offset]
		}
		units += width
	}
	return text
}

// UTF16Length 数 UTF-16 码元，等于 JS 里那份文本的 .length（辅助平面字符算 2）。
//
// 限长判定与截断都按这个数：卷面字段的上限（课程名 40 码元、适用对象 60 码元）在 Node 侧
// 就是 `text.length > max`，按 rune 数会让带 emoji 的输入在两侧一个报错一个放行。
func UTF16Length(text string) int {
	units := 0
	for _, r := range text {
		if r > 0xFFFF {
			units += 2
			continue
		}
		units++
	}
	return units
}

// SliceFrom 对应 String.prototype.slice(start)，start 按 UTF-16 码元计（JS 正则的 match.index 就是它）。
//
// 年级替换要用：`major.slice(match.index + match[0].length)` 抠掉「2024级」前缀，
// 前面若有 emoji，按字节或按 rune 切都会把年份留在卷面上。start 超出长度时给空串。
// 与 SliceEnd 同样的有意差异：Go 的 string 装不下孤立代理项，切点落在字符中间时停在边界。
func SliceFrom(text string, start int) string {
	if start <= 0 {
		return text
	}

	units := 0
	for offset, r := range text {
		if units == start {
			return text[offset:]
		}
		if r > 0xFFFF {
			if units+2 > start {
				// 切点落在这个码对中间：JS 会给出后半个代理项，Go 只能整对丢掉。
				return text[offset+utf8.RuneLen(r):]
			}
			units += 2
			continue
		}
		units++
	}
	return ""
}
