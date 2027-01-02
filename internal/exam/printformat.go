package exam

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"strconv"
	"strings"
	"unicode/utf8"
)

// 试卷导出格式预设：目前网页端与单文件版自带的打印样式，统一记为「黄河科技学院」。
//
// 打印 HTML 原先用一份写死的 CSS 常量（见 printhtml.go 的 printCSS）。把它拆成可序列化的
// PrintStyle 后，内置预设的取值仍与那份常量逐项对应，所以选用内置格式时输出的 HTML 与
// 改动前逐字节一致；自定义格式由同一组字段生成 CSS，不再接受前端直传 CSS 文本，
// 避免样式被拼进任意规则（XSS / @import / 越界布局）。
const BuiltinFormatID = "huanghekeji"

// FontChoice 是导出格式里可选的字体：前端只传 id，服务端按白名单取完整字体栈。
type FontChoice struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Stack string `json:"-"`
}

// FontChoices 的顺序就是下拉框顺序。默认宋体的字体栈与旧 printCSS 的 body 完全一致。
var FontChoices = []FontChoice{
	{ID: "simsun", Name: "宋体", Stack: `"SimSun", "Songti SC", "Noto Serif CJK SC", serif`},
	{ID: "simhei", Name: "黑体", Stack: `"SimHei", "Heiti SC", "Noto Sans CJK SC", sans-serif`},
	{ID: "kaiti", Name: "楷体", Stack: `"KaiTi", "Kaiti SC", "STKaiti", serif`},
	{ID: "fangsong", Name: "仿宋", Stack: `"FangSong", "STFangsong", serif`},
	{ID: "yahei", Name: "微软雅黑", Stack: `"Microsoft YaHei", "PingFang SC", sans-serif`},
	{ID: "times", Name: "Times New Roman", Stack: `"Times New Roman", Times, serif`},
}

// PageSizes 是可选的纸张。B5 对应旧 printCSS 的 B5（JIS），其余尺寸只影响打印页与屏幕预览宽度。
var PageSizes = []string{"B5", "A4", "A3", "Letter"}

var pageWidthMM = map[string]float64{
	"B5":     182,
	"A4":     210,
	"A3":     297,
	"Letter": 215.9,
}

func fontStack(id string) string {
	for _, item := range FontChoices {
		if item.ID == id {
			return item.Stack
		}
	}
	return ""
}

// PrintStyle 是一套打印样式的全部可调项。字段顺序即 JSON / 落盘键序。
// 页边距以 mm 计、字号以 pt 计、段间距/标题间距以 px 计、行距为倍数。
type PrintStyle struct {
	PageSize       string  `json:"pageSize"`
	MarginTopMM    float64 `json:"marginTopMM"`
	MarginRightMM  float64 `json:"marginRightMM"`
	MarginBottomMM float64 `json:"marginBottomMM"`
	MarginLeftMM   float64 `json:"marginLeftMM"`

	BodyFont           string  `json:"bodyFont"`
	BodySizePT         float64 `json:"bodySizePT"`
	LineHeight         float64 `json:"lineHeight"`
	ParagraphSpacingPX float64 `json:"paragraphSpacingPX"`

	TitleFont           string  `json:"titleFont"`
	TitleSizePT         float64 `json:"titleSizePT"`
	TitleBold           bool    `json:"titleBold"`
	TitleSpacingAfterPX float64 `json:"titleSpacingAfterPX"`

	SectionFont            string  `json:"sectionFont"`
	SectionSizePT          float64 `json:"sectionSizePT"`
	SectionBold            bool    `json:"sectionBold"`
	SectionSpacingBeforePX float64 `json:"sectionSpacingBeforePX"`
	SectionSpacingAfterPX  float64 `json:"sectionSpacingAfterPX"`

	SubsectionFont            string  `json:"subsectionFont"`
	SubsectionSizePT          float64 `json:"subsectionSizePT"`
	SubsectionBold            bool    `json:"subsectionBold"`
	SubsectionSpacingBeforePX float64 `json:"subsectionSpacingBeforePX"`
	SubsectionSpacingAfterPX  float64 `json:"subsectionSpacingAfterPX"`
}

// DefaultPrintStyle 对应旧 printCSS：B5、上下 25.4mm、右 25mm、左 35mm，宋体 12pt，行距 1.6。
var DefaultPrintStyle = PrintStyle{
	PageSize:       "B5",
	MarginTopMM:    25.4,
	MarginRightMM:  25,
	MarginBottomMM: 25.4,
	MarginLeftMM:   35,

	BodyFont:           "simsun",
	BodySizePT:         12,
	LineHeight:         1.6,
	ParagraphSpacingPX: 5,

	TitleFont:           "simsun",
	TitleSizePT:         16,
	TitleBold:           true,
	TitleSpacingAfterPX: 6,

	SectionFont:            "simsun",
	SectionSizePT:          12,
	SectionBold:            true,
	SectionSpacingBeforePX: 18,
	SectionSpacingAfterPX:  6,

	SubsectionFont:            "simsun",
	SubsectionSizePT:          12,
	SubsectionBold:            true,
	SubsectionSpacingBeforePX: 12,
	SubsectionSpacingAfterPX:  4,
}

// Format 是一套有名字的试卷导出格式。内置格式只读，自定义格式落在数据目录里。
type Format struct {
	ID      string     `json:"id"`
	Name    string     `json:"name"`
	Builtin bool       `json:"builtin"`
	Style   PrintStyle `json:"style"`
}

// BuiltinFormat 是当前默认格式的名称化记录：黄河科技学院。
var BuiltinFormat = Format{
	ID:      BuiltinFormatID,
	Name:    "黄河科技学院",
	Builtin: true,
	Style:   DefaultPrintStyle,
}

const maxFormatNameRunes = 40

// NormalizeFormatName 清洗并校验格式名称：去首尾空白、长度 1–40 字、不含控制字符。
func NormalizeFormatName(name string) (string, error) {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" {
		return "", fmt.Errorf("格式名称不能为空")
	}
	if utf8.RuneCountInString(trimmed) > maxFormatNameRunes {
		return "", fmt.Errorf("格式名称过长（最多 %d 字）", maxFormatNameRunes)
	}
	for _, r := range trimmed {
		if r < 32 || r == 127 {
			return "", fmt.Errorf("格式名称不能包含控制字符")
		}
	}
	return trimmed, nil
}

func formatCSSNumber(value float64) string {
	return strconv.FormatFloat(value, 'f', -1, 64)
}

func boldWeight(bold bool) string {
	if bold {
		return "700"
	}
	return "400"
}

// NormalizePrintStyle 校验并规整一套样式：纸张/字体必须在白名单内，数值落在合理范围并保留两位小数。
// 错误文案直接给界面用，所以用中文指出具体字段。
func NormalizePrintStyle(style PrintStyle) (PrintStyle, error) {
	style.PageSize = strings.TrimSpace(style.PageSize)
	if _, ok := pageWidthMM[style.PageSize]; !ok {
		return style, fmt.Errorf("纸张只能选择 %s", strings.Join(PageSizes, "、"))
	}

	checkNumber := func(label string, value, min, max float64) (float64, error) {
		if math.IsNaN(value) || math.IsInf(value, 0) || value < min || value > max {
			return value, fmt.Errorf("%s应在 %s–%s 之间", label,
				formatCSSNumber(min), formatCSSNumber(max))
		}
		return math.Round(value*100) / 100, nil
	}

	var err error
	if style.MarginTopMM, err = checkNumber("上边距（mm）", style.MarginTopMM, 0, 100); err != nil {
		return style, err
	}
	if style.MarginRightMM, err = checkNumber("右边距（mm）", style.MarginRightMM, 0, 100); err != nil {
		return style, err
	}
	if style.MarginBottomMM, err = checkNumber("下边距（mm）", style.MarginBottomMM, 0, 100); err != nil {
		return style, err
	}
	if style.MarginLeftMM, err = checkNumber("左边距（mm）", style.MarginLeftMM, 0, 100); err != nil {
		return style, err
	}

	fonts := []struct {
		label string
		value string
	}{
		{"标题字体", style.TitleFont},
		{"大题标题字体", style.SectionFont},
		{"小标题字体", style.SubsectionFont},
		{"正文字体", style.BodyFont},
	}
	for _, item := range fonts {
		if fontStack(item.value) == "" {
			return style, fmt.Errorf("不支持的%s：%s", item.label, item.value)
		}
	}

	if style.BodySizePT, err = checkNumber("正文字号（pt）", style.BodySizePT, 6, 48); err != nil {
		return style, err
	}
	if style.LineHeight, err = checkNumber("行间距", style.LineHeight, 1, 3); err != nil {
		return style, err
	}
	if style.ParagraphSpacingPX, err = checkNumber("段间距（px）", style.ParagraphSpacingPX, 0, 60); err != nil {
		return style, err
	}

	if style.TitleSizePT, err = checkNumber("标题字号（pt）", style.TitleSizePT, 8, 72); err != nil {
		return style, err
	}
	if style.TitleSpacingAfterPX, err = checkNumber("标题段后间距（px）", style.TitleSpacingAfterPX, 0, 120); err != nil {
		return style, err
	}
	if style.SectionSizePT, err = checkNumber("大题标题字号（pt）", style.SectionSizePT, 6, 48); err != nil {
		return style, err
	}
	if style.SectionSpacingBeforePX, err = checkNumber("大题标题段前间距（px）", style.SectionSpacingBeforePX, 0, 120); err != nil {
		return style, err
	}
	if style.SectionSpacingAfterPX, err = checkNumber("大题标题段后间距（px）", style.SectionSpacingAfterPX, 0, 120); err != nil {
		return style, err
	}
	if style.SubsectionSizePT, err = checkNumber("小标题字号（pt）", style.SubsectionSizePT, 6, 48); err != nil {
		return style, err
	}
	if style.SubsectionSpacingBeforePX, err = checkNumber("小标题段前间距（px）", style.SubsectionSpacingBeforePX, 0, 120); err != nil {
		return style, err
	}
	if style.SubsectionSpacingAfterPX, err = checkNumber("小标题段后间距（px）", style.SubsectionSpacingAfterPX, 0, 120); err != nil {
		return style, err
	}
	return style, nil
}

// DecodePrintStyle 解析并校验请求里的 style 对象。未知字段直接拒绝：拼错键名（如 lineHieght）
// 如果被静默忽略，用户会以为调过了但打印出来没变。
func DecodePrintStyle(raw json.RawMessage) (PrintStyle, error) {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || string(trimmed) == "null" {
		return PrintStyle{}, fmt.Errorf("缺少导出格式样式（style）")
	}

	decoder := json.NewDecoder(bytes.NewReader(trimmed))
	decoder.DisallowUnknownFields()
	var style PrintStyle
	if err := decoder.Decode(&style); err != nil {
		return PrintStyle{}, fmt.Errorf("导出格式样式格式不正确：字段缺失或类型不符")
	}
	return NormalizePrintStyle(style)
}

// CSSForStyle 按导出格式生成自包含打印页的样式表。
// 内置默认样式直接返回旧常量，保证「黄河科技学院」格式的 HTML 与升级前逐字节一致。
func CSSForStyle(style PrintStyle) string {
	if style == DefaultPrintStyle {
		return printCSS
	}

	stackOr := func(id string) string {
		if stack := fontStack(id); stack != "" {
			return stack
		}
		return fontStack("simsun")
	}
	width := pageWidthMM[style.PageSize]
	if width == 0 {
		width = pageWidthMM["B5"]
	}
	num := formatCSSNumber
	margins := num(style.MarginTopMM) + "mm " + num(style.MarginRightMM) + "mm " +
		num(style.MarginBottomMM) + "mm " + num(style.MarginLeftMM) + "mm"

	return strings.Join([]string{
		"@page { size: " + style.PageSize + "; margin: " + margins + "; }",
		"* { box-sizing: border-box; }",
		`body { margin: 0; background: #f2f3f5; color: #1f2328; font-family: ` + stackOr(style.BodyFont) + `; }`,
		".toolbar { position: sticky; top: 0; display: flex; justify-content: flex-end; gap: 8px; padding: 8px 16px; background: #f2f3f5; }",
		".toolbar button { font: inherit; font-size: 14px; padding: 6px 14px; border: 1px solid #c8ccd4; border-radius: 6px; background: #fff; cursor: pointer; }",
		".sheet { max-width: " + num(width) + "mm; margin: 0 auto 24px; padding: " + margins +
			"; background: #fff; box-shadow: 0 1px 6px rgba(0,0,0,.12); font-size: " + num(style.BodySizePT) +
			"pt; line-height: " + num(style.LineHeight) + "; }",
		"h1 { margin: 0 0 " + num(style.TitleSpacingAfterPX) + "px; font-family: " + stackOr(style.TitleFont) +
			"; font-size: " + num(style.TitleSizePT) + "pt; font-weight: " + boldWeight(style.TitleBold) +
			"; text-align: center; letter-spacing: .5px; }",
		"h2 { margin: " + num(style.SectionSpacingBeforePX) + "px 0 " + num(style.SectionSpacingAfterPX) +
			"px; font-family: " + stackOr(style.SectionFont) + "; font-size: " + num(style.SectionSizePT) +
			"pt; font-weight: " + boldWeight(style.SectionBold) + "; }",
		"h3 { margin: " + num(style.SubsectionSpacingBeforePX) + "px 0 " + num(style.SubsectionSpacingAfterPX) +
			"px; font-family: " + stackOr(style.SubsectionFont) + "; font-size: " + num(style.SubsectionSizePT) +
			"pt; font-weight: " + boldWeight(style.SubsectionBold) + "; }",
		"p { margin: " + num(style.ParagraphSpacingPX) + "px 0; word-break: break-word; }",
		"p.q { padding-left: 2.4em; text-indent: -2.4em; }",
		"p.opt { padding-left: 2.4em; }",
		`.m { font-family: "Cambria Math", "Times New Roman", serif; }`,
		".m sup, .m sub { font-size: .72em; }",
		".answer { page-break-before: always; margin-top: 24px; padding-top: 12px; border-top: 1px dashed #c8ccd4; }",
		"@media print { .toolbar { display: none; } .sheet { max-width: none; margin: 0; padding: 0; box-shadow: none; } }",
	}, "\n")
}
