package exam

import (
	"regexp"
	"strings"

	"github.com/HHSTU-IST/tutti/internal/jsstr"
)

// 自包含打印 HTML：与 web/exam-export.ts 的 renderPrintableHtml 逐字节一致。
//
// 这段是纯字符串逻辑——不挂 Markdown 库、不接 MathJax，产物要能在没网的机房电脑上
// 双击打开直接打印。Go 侧复刻它的唯一理由是让单文件发行版不依赖 Node 也能出可打印卷，
// 所以两侧的差异都是 bug：契约测试拿同一份卷面比整份 HTML 的每个字节。
//
// JS 的 \s 与 .trim() 认全角空格、不换行空格、零宽不换行空格，RE2 的 \s 不认；
// 题库里确实有全角空格，所以判空白一律走 internal/jsstr，那儿是两侧共用的唯一一份。

var htmlEscaper = strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", `"`, "&quot;")

// EscapeHTML 只转 & < > " 四个，与 Node 侧同一套（单引号不转，卷面里不需要）。
func EscapeHTML(text string) string {
	return htmlEscaper.Replace(text)
}

// 数学式降级显示：把常见 LaTeX 命令换成人能直接读的字符。不追求完备渲染，
// 目标是「$O(n\log n)$」「$\sqrt{x+1}$」不至于印成反斜杠串。键序无关，查表即可。
var mathSymbols = map[string]string{
	"alpha":          "α",
	"approx":         "≈",
	"beta":           "β",
	"cdot":           "·",
	"cdots":          "…",
	"circ":           "∘",
	"cong":           "≅",
	"cap":            "∩",
	"cup":            "∪",
	"delta":          "δ",
	"degree":         "°",
	"div":            "÷",
	"epsilon":        "ε",
	"equiv":          "≡",
	"exp":            "exp",
	"ge":             "≥",
	"geq":            "≥",
	"gt":             "&gt;",
	"in":             "∈",
	"infty":          "∞",
	"int":            "∫",
	"lambda":         "λ",
	"ldots":          "…",
	"le":             "≤",
	"leq":            "≤",
	"leftarrow":      "←",
	"Leftrightarrow": "↔",
	"log":            "log",
	"lt":             "&lt;",
	"ln":             "ln",
	"mapsto":         "↦",
	"max":            "max",
	"mid":            "∣",
	"min":            "min",
	"mp":             "∓",
	"mu":             "μ",
	"nabla":          "∇",
	"ne":             "≠",
	"neq":            "≠",
	"notin":          "∉",
	"oplus":          "⊕",
	"otimes":         "⊗",
	"partial":        "∂",
	"pi":             "π",
	"pm":             "±",
	"propto":         "∝",
	"Rightarrow":     "⇒",
	"rightarrow":     "→",
	"sigma":          "σ",
	"sim":            "∼",
	"star":           "★",
	"subset":         "⊂",
	"subseteq":       "⊆",
	"sum":            "∑",
	"theta":          "θ",
	"times":          "×",
	"to":             "→",
	"angle":          "∠",
	"perp":           "⊥",
}

const jsSpaceStar = jsstr.SpaceClass + "*"

var (
	reFrac     = regexp.MustCompile(`\\(?:frac|dfrac|tfrac)` + jsSpaceStar + `\{([^{}]*)\}` + jsSpaceStar + `\{([^{}]*)\}`)
	reSqrt     = regexp.MustCompile(`\\sqrt` + jsSpaceStar + `\{([^{}]*)\}`)
	reTeXWrap  = regexp.MustCompile(`\\(?:text|mathrm|mathbf|mathit|operatorname)` + jsSpaceStar + `\{([^{}]*)\}`)
	reSupBrace = regexp.MustCompile(`\^` + jsSpaceStar + `\{([^{}]*)\}`)
	reSupChar  = regexp.MustCompile(`\^([0-9A-Za-z])`)
	reSubBrace = regexp.MustCompile(`_` + jsSpaceStar + `\{([^{}]*)\}`)
	reSubChar  = regexp.MustCompile(`_([0-9A-Za-z])`)
	reLetter   = regexp.MustCompile(`\\([A-Za-z]+)`)
	reBraces   = strings.NewReplacer("{", "", "}", "")
)

// wrapMathPart：带正负号的分式分子/分母要补括号，否则 a+1/b-1 读起来是另一个式子。
func wrapMathPart(part string) string {
	text := jsstr.Trim(part)
	if strings.ContainsAny(text, "-+") {
		return "(" + text + ")"
	}
	return text
}

func renderMathBody(source string) string {
	text := source

	// 先啃带花括号的复合命令，再处理裸符号，否则 \frac{a+1}{b} 会被后面的规则拆散。
	text = reFrac.ReplaceAllStringFunc(text, func(match string) string {
		parts := reFrac.FindStringSubmatch(match)
		return wrapMathPart(parts[1]) + "/" + wrapMathPart(parts[2])
	})
	text = reSqrt.ReplaceAllString(text, "√(${1})")
	text = reTeXWrap.ReplaceAllString(text, "${1}")
	text = reSupBrace.ReplaceAllString(text, "<sup>${1}</sup>")
	text = reSupChar.ReplaceAllString(text, "<sup>${1}</sup>")
	text = reSubBrace.ReplaceAllString(text, "<sub>${1}</sub>")
	text = reSubChar.ReplaceAllString(text, "<sub>${1}</sub>")
	text = reLetter.ReplaceAllStringFunc(text, func(match string) string {
		command := match[1:]
		if symbol, ok := mathSymbols[command]; ok {
			return symbol
		}
		return command
	})
	text = strings.ReplaceAll(text, `\,`, " ")
	return reBraces.Replace(text)
}

var (
	reDollarDouble = regexp.MustCompile(`\$\$([^$]+)\$\$`)
	reDollarSingle = regexp.MustCompile(`\$([^$\n]+)\$`)
)

func mathSpan(body string) string {
	return `<span class="m">` + renderMathBody(body) + `</span>`
}

func renderInline(text string) string {
	escaped := EscapeHTML(text)
	escaped = reDollarDouble.ReplaceAllStringFunc(escaped, func(match string) string {
		return mathSpan(match[2 : len(match)-2])
	})
	return reDollarSingle.ReplaceAllStringFunc(escaped, func(match string) string {
		return mathSpan(match[1 : len(match)-1])
	})
}

var (
	reQuestionLine = regexp.MustCompile(`^[0-9]+[.、]` + jsstr.SpaceClass + `?`)
	reOptionLine   = regexp.MustCompile(`^\([A-Za-z]\)`)
	reBlockSep     = regexp.MustCompile("\n{2,}")
)

// RenderMarkdownBlocks 把 makePaper 写出的那几种行（标题 / 题干 / 选项 / 答案分组）
// 翻成段落。认得比 Markdown 规范窄是刻意的：这里只需要认自己生成的那点结构。
func RenderMarkdownBlocks(markdown string) string {
	blocks := []string{}

	for _, block := range reBlockSep.Split(markdown, -1) {
		trimmed := jsstr.Trim(block)
		if trimmed == "" {
			continue
		}

		if html := renderMarkdownBlock(trimmed); html != "" {
			blocks = append(blocks, html)
		}
	}

	return strings.Join(blocks, "\n")
}

func renderMarkdownBlock(trimmed string) string {
	if rest, ok := strings.CutPrefix(trimmed, "### "); ok {
		return "<h3>" + renderInline(rest) + "</h3>"
	}
	if rest, ok := strings.CutPrefix(trimmed, "## "); ok {
		return "<h2>" + renderInline(rest) + "</h2>"
	}
	if rest, ok := strings.CutPrefix(trimmed, "# "); ok {
		return "<h1>" + renderInline(rest) + "</h1>"
	}

	// 题干与选项都是「顶格的短行」：题干挂 .q 做悬挂缩进，选项行跟着缩进对齐题号后的文字。
	className := ""
	firstLine := strings.Split(trimmed, "\n")[0]
	switch {
	case reQuestionLine.MatchString(firstLine):
		className = "q"
	case reOptionLine.MatchString(firstLine):
		className = "opt"
	}

	lines := strings.Split(trimmed, "\n")
	for index, line := range lines {
		lines[index] = renderInline(line)
	}
	body := strings.Join(lines, "<br>")

	if className == "" {
		return "<p>" + body + "</p>"
	}
	return `<p class="` + className + `">` + body + "</p>"
}

// printCSS 的纸张与页边距对齐 docs/design.md 的 Word 格式要求
// （B5 JIS，上下 1 inch、右 2.5 cm、左 3.5 cm），这样直接打印 HTML 与走 pandoc 的
// Word 版分页感受一致。逐字符照抄 Node 侧，别「顺手整理」——那是卷面外观的一部分。
const printCSS = "@page { size: B5; margin: 25.4mm 25mm 25.4mm 35mm; }\n" +
	"* { box-sizing: border-box; }\n" +
	"body { margin: 0; background: #f2f3f5; color: #1f2328; font-family: \"SimSun\", \"Songti SC\", \"Noto Serif CJK SC\", serif; }\n" +
	".toolbar { position: sticky; top: 0; display: flex; justify-content: flex-end; gap: 8px; padding: 8px 16px; background: #f2f3f5; }\n" +
	".toolbar button { font: inherit; font-size: 14px; padding: 6px 14px; border: 1px solid #c8ccd4; border-radius: 6px; background: #fff; cursor: pointer; }\n" +
	".sheet { max-width: 182mm; margin: 0 auto 24px; padding: 25.4mm 25mm 25.4mm 35mm; background: #fff; box-shadow: 0 1px 6px rgba(0,0,0,.12); font-size: 12pt; line-height: 1.6; }\n" +
	"h1 { margin: 0 0 6px; font-size: 16pt; text-align: center; letter-spacing: .5px; }\n" +
	"h2 { margin: 18px 0 6px; font-size: 12pt; }\n" +
	"h3 { margin: 12px 0 4px; font-size: 12pt; }\n" +
	"p { margin: 5px 0; word-break: break-word; }\n" +
	"p.q { padding-left: 2.4em; text-indent: -2.4em; }\n" +
	"p.opt { padding-left: 2.4em; }\n" +
	".m { font-family: \"Cambria Math\", \"Times New Roman\", serif; }\n" +
	".m sup, .m sub { font-size: .72em; }\n" +
	".answer { page-break-before: always; margin-top: 24px; padding-top: 12px; border-top: 1px dashed #c8ccd4; }\n" +
	"@media print { .toolbar { display: none; } .sheet { max-width: none; margin: 0; padding: 0; box-shadow: none; } }"

// RenderPrintableHTML 出一份试卷的自包含打印页：试卷在前，答案卷另起一页。
// 等价于按内置「黄河科技学院」格式出页，保留这个入口给 CLI 与契约基准。
func RenderPrintableHTML(paper, answer, title string) string {
	return RenderPrintableHTMLWithFormat(paper, answer, title, DefaultPrintStyle)
}

// RenderPrintableHTMLWithFormat 按指定导出格式出一份打印页。
func RenderPrintableHTMLWithFormat(paper, answer, title string, style PrintStyle) string {
	return renderPrintableDocument(paper, answer, title, style, true)
}

const previewPaperMarkdown = "# 黄河科技学院2026-2027学年第一学期期末考试\n" +
	"\n" +
	"# 《课程名称》试题（A卷）\n" +
	"\n" +
	"试卷代码：010822405\n" +
	"\n" +
	"适用对象：2024级普本专业\n" +
	"\n" +
	"## 注意事项\n" +
	"\n" +
	"1. 本试卷与答题纸分开，请将答案写在答题纸上。\n" +
	"\n" +
	"## 一、单项选择题（每小题 2 分，共 20 分）\n" +
	"\n" +
	"1. 下列关于数据结构与算法的说法中，正确的是（　）\n" +
	"\n" +
	"(A)算法是程序的灵魂 (B)数据结构只研究存储 (C)算法不依赖数据结构 (D)两者互不相关\n" +
	"\n" +
	"## 二、简答题（每小题 10 分，共 20 分）\n" +
	"\n" +
	"1. 简述算法与数据结构的关系。"

const previewAnswerMarkdown = "## 一、单项选择题\n" +
	"\n" +
	"1. A\n" +
	"\n" +
	"## 二、简答题\n" +
	"\n" +
	"### 1. 算法与数据结构的关系\n" +
	"\n" +
	"算法是解决问题的步骤，数据结构是组织数据的方式，二者相互依存。"

// RenderPreviewHTML 给格式助手做实时预览：用同一套 CSS 渲染一段固定的示例卷面，
// 不显示打印工具栏。预览与实际导出的差异只剩卷面文字本身。
func RenderPreviewHTML(style PrintStyle) string {
	return renderPrintableDocument(previewPaperMarkdown, previewAnswerMarkdown, "导出格式预览", style, false)
}

func renderPrintableDocument(paper, answer, title string, style PrintStyle, withToolbar bool) string {
	if title == "" {
		title = "试卷"
	}
	safeTitle := EscapeHTML(title)

	lines := []string{
		"<!DOCTYPE html>",
		`<html lang="zh-CN">`,
		"<head>",
		`<meta charset="utf-8">`,
		`<meta name="viewport" content="width=device-width, initial-scale=1">`,
		"<title>" + safeTitle + "</title>",
		"<style>\n" + CSSForStyle(style) + "\n</style>",
		"</head>",
		"<body>",
	}
	if withToolbar {
		lines = append(lines, `<div class="toolbar"><button type="button" onclick="window.print()">打印 / 存为 PDF</button></div>`)
	}
	lines = append(lines,
		`<main class="sheet">`,
		RenderMarkdownBlocks(paper),
		`<section class="answer">`+"\n"+RenderMarkdownBlocks(answer)+"\n</section>",
		"</main>",
		"</body>",
		"</html>",
		"",
	)
	return strings.Join(lines, "\n")
}
