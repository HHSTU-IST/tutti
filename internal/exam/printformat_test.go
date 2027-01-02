package exam

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestBuiltinFormatIsLegacyLayout(t *testing.T) {
	if BuiltinFormat.Name != "黄河科技学院" {
		t.Fatalf("内置格式名称 = %q，应为 黄河科技学院", BuiltinFormat.Name)
	}
	if !BuiltinFormat.Builtin || BuiltinFormat.ID != BuiltinFormatID {
		t.Fatalf("内置格式标记不对：%+v", BuiltinFormat)
	}
	if BuiltinFormat.Style != DefaultPrintStyle {
		t.Fatal("内置格式样式应等于默认打印样式")
	}
	if got := CSSForStyle(DefaultPrintStyle); got != printCSS {
		t.Fatal("默认格式的 CSS 应与旧 printCSS 逐字节一致")
	}
	if got, want := RenderPrintableHTML("# 标题", "# 答案", "T"), RenderPrintableHTMLWithFormat("# 标题", "# 答案", "T", DefaultPrintStyle); got != want {
		t.Fatal("默认格式入口应等价于 RenderPrintableHTML")
	}
}

func TestNormalizePrintStyle(t *testing.T) {
	style := DefaultPrintStyle
	style.PageSize = "A4"
	style.TitleFont = "simhei"
	style.TitleSizePT = 20.555
	style.TitleBold = false
	style.BodySizePT = 14
	style.LineHeight = 1.85
	style.ParagraphSpacingPX = 8
	normalized, err := NormalizePrintStyle(style)
	if err != nil {
		t.Fatalf("合法样式被拒: %v", err)
	}
	if normalized.TitleSizePT != 20.56 {
		t.Errorf("字号应保留两位小数，得到 %v", normalized.TitleSizePT)
	}
	if normalized.PageSize != "A4" || normalized.TitleFont != "simhei" || normalized.TitleBold {
		t.Errorf("合法字段被改动: %+v", normalized)
	}

	bad := []struct {
		name   string
		mutate func(*PrintStyle)
		want   string
	}{
		{"纸张不在白名单", func(s *PrintStyle) { s.PageSize = "A999" }, "纸张只能选择"},
		{"页边距越界", func(s *PrintStyle) { s.MarginLeftMM = -1 }, "左边距（mm）"},
		{"页边距过大", func(s *PrintStyle) { s.MarginTopMM = 120 }, "上边距（mm）"},
		{"字体未知", func(s *PrintStyle) { s.BodyFont = "comic" }, "不支持的正文字体"},
		{"字号过小", func(s *PrintStyle) { s.TitleSizePT = 4 }, "标题字号（pt）"},
		{"行距过大", func(s *PrintStyle) { s.LineHeight = 5 }, "行间距"},
		{"段间距为负", func(s *PrintStyle) { s.ParagraphSpacingPX = -2 }, "段间距（px）"},
	}
	for _, testCase := range bad {
		t.Run(testCase.name, func(t *testing.T) {
			candidate := DefaultPrintStyle
			testCase.mutate(&candidate)
			_, err := NormalizePrintStyle(candidate)
			if err == nil || !strings.Contains(err.Error(), testCase.want) {
				t.Fatalf("应报含「%s」的错误，得到：%v", testCase.want, err)
			}
		})
	}
}

func TestDecodePrintStyleRejectsUnknownAndMissing(t *testing.T) {
	for _, raw := range []string{"", "null", `{}`, `{"pageSize":"B5","typo":1}`} {
		if _, err := DecodePrintStyle(json.RawMessage(raw)); err == nil {
			t.Errorf("非法输入 %q 应被拒绝", raw)
		}
	}

	valid, err := json.Marshal(DefaultPrintStyle)
	if err != nil {
		t.Fatal(err)
	}
	style, err := DecodePrintStyle(valid)
	if err != nil {
		t.Fatalf("默认样式应可解析: %v", err)
	}
	if style != DefaultPrintStyle {
		t.Errorf("解析结果与默认样式不一致:\n%+v\n%+v", style, DefaultPrintStyle)
	}
}

func TestCSSForStyleUsesSelectedValues(t *testing.T) {
	style := DefaultPrintStyle
	style.PageSize = "A4"
	style.MarginTopMM = 20
	style.MarginRightMM = 21
	style.MarginBottomMM = 22
	style.MarginLeftMM = 23
	style.TitleFont = "simhei"
	style.TitleSizePT = 22
	style.TitleBold = false
	style.BodyFont = "kaiti"
	style.BodySizePT = 14
	style.LineHeight = 1.8
	style.ParagraphSpacingPX = 9
	style.SectionSizePT = 13
	style.SectionSpacingBeforePX = 10
	style.SectionSpacingAfterPX = 4
	style.SubsectionFont = "fangsong"
	style.SubsectionSizePT = 11
	style.SubsectionBold = false
	style.SubsectionSpacingBeforePX = 6
	style.SubsectionSpacingAfterPX = 2

	normalized, err := NormalizePrintStyle(style)
	if err != nil {
		t.Fatal(err)
	}
	css := CSSForStyle(normalized)
	checks := []string{
		"@page { size: A4; margin: 20mm 21mm 22mm 23mm; }",
		`font-family: "KaiTi", "Kaiti SC", "STKaiti", serif;`,
		"font-size: 14pt; line-height: 1.8;",
		`h1 { margin: 0 0 6px; font-family: "SimHei", "Heiti SC", "Noto Sans CJK SC", sans-serif; font-size: 22pt; font-weight: 400;`,
		"h2 { margin: 10px 0 4px;",
		"font-size: 13pt;",
		`h3 { margin: 6px 0 2px; font-family: "FangSong", "STFangsong", serif; font-size: 11pt; font-weight: 400; }`,
		"p { margin: 9px 0; word-break: break-word; }",
		"max-width: 210mm;",
	}
	for _, want := range checks {
		if !strings.Contains(css, want) {
			t.Errorf("CSS 缺少 %q\n%s", want, css)
		}
	}
	if css == printCSS {
		t.Error("自定义样式不应与默认 CSS 相同")
	}
}

func TestRenderPreviewHTML(t *testing.T) {
	page := RenderPreviewHTML(DefaultPrintStyle)
	if !strings.Contains(page, "<title>导出格式预览</title>") {
		t.Error("预览页标题不对")
	}
	if strings.Contains(page, `class="toolbar"`) {
		t.Error("预览页不应带打印工具栏")
	}
	if !strings.Contains(page, "<h1>黄河科技学院2026-2027学年第一学期期末考试</h1>") ||
		!strings.Contains(page, `class="q"`) || !strings.Contains(page, `<section class="answer">`) {
		t.Errorf("预览页缺少示例卷面结构:\n%s", page[:min(len(page), 400)])
	}

	style := DefaultPrintStyle
	style.TitleSizePT = 20
	style.PageSize = "A4"
	custom := RenderPreviewHTML(style)
	if !strings.Contains(custom, "font-size: 20pt") || !strings.Contains(custom, "size: A4") {
		t.Error("自定义预览未应用新样式")
	}
}
