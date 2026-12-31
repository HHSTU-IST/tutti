package exam

import (
	"strings"
	"testing"
)

// 打印页的分支用例。
//
// 契约测试（contract_test.go）比的是真实题库组出来的 14 份卷，那只能覆盖题库里恰好出现的写法。
// \sqrt{}、带符号的分式、未收录的 \command 这类分支在现行题库里一份都没有（跑夹具统计过：
// 14 份打印页里 "√(" 出现 0 次），所以这些行为在这里用合成输入钉住。
// 下面每条期望值都是从 Node 侧 renderPrintableHtml 的实际输出抄下来的，不是推测。

func TestRenderMathBodyEdgeCases(t *testing.T) {
	cases := []struct {
		source string
		want   string
	}{
		{`\sqrt{x+1}`, `√(x+1)`},
		{`\frac{a+1}{b-1}`, `(a+1)/(b-1)`},
		{`\frac{2}{3}`, `2/3`},
		{`\frac{-1}{2}`, `(-1)/2`},
		{`\frac{+1}{2}`, `(+1)/2`},
		{`\frac{a}{b+c}`, `a/(b+c)`},
		{`\frac{a+b}{c}`, `(a+b)/c`},
		{`\frac{-a}{-b}`, `(-a)/(-b)`},
		{`\frac{a-b+1}{c}`, `(a-b+1)/c`},
		{`\frac{d}{dx}\frac{x}{y+1}`, `d/dxx/(y+1)`},
		{`\frac {a+1} {b}`, `(a+1)/b`},
		{"\u005cfrac\u3000{a}\u3000{b}", `a/b`},
		{"\u005csqrt\u3000{x}", `√(x)`},
		// 全角空格也得算「命令与花括号之间的空白」：RE2 的 \s 不认 U+3000，
		// 上面两条同时钉住 jsSpaceClass 与题库里真实存在全角空格这件事。
		{`\frac{{a}}{{b}}`, `fracab`},
		{`\frac{a+1}`, `fraca+1`},
		{`\frac23`, `frac23`},
		{`\frac{2}{3}{4}`, `2/34`},
		{`\frac{a}{b}_{c}`, `a/b<sub>c</sub>`},
		{`\sqrt{\frac{p+1}{q}}`, `√((p+1)/q)`},
		{`\sqrt{x}^{2}`, `√(x)<sup>2</sup>`},
		{`\sqrt{a}\sqrt{b}`, `√(a)√(b)`},
		{`\sqrt2`, `sqrt2`},
		{`\sqrt{}`, `√()`},
		{`\text{max}`, `max`},
		{`\text{a+b}`, `a+b`},
		{`\mathrm{d}x`, `dx`},
		{`\text{{a}}`, `texta`},
		{`\text{}`, ``},
		// 未收录的命令：剥掉反斜杠留下字母，而不是原样印出 \foo。
		{`\foo{bar}`, `foobar`},
		{`\left(x\right)`, `left(xright)`},
		{`\begin{cases}a\\b\end{cases}`, `begincasesa\bendcases`},
		{`\Delta`, `Delta`},
		{`\oint`, `oint`},
		{`\alpha`, `α`},
		{`\infty`, `∞`},
		{`O(n\log n)`, `O(nlog n)`},
		{`\sum_{i=1}^{n} i`, `∑<sub>i=1</sub><sup>n</sup> i`},
		{`x_2^3`, `x<sub>2</sub><sup>3</sup>`},
		{`x^{n+1}`, `x<sup>n+1</sup>`},
		{`x^n`, `x<sup>n</sup>`},
		{`a^11`, `a<sup>1</sup>1`},
		{`a_12`, `a<sub>1</sub>2`},
		{`e^{x^{2}}`, `e^x<sup>2</sup>`},
		{"x\u3000^{2}", "x\u3000<sup>2</sup>"},
		{"x^{\u3000}", "x<sup>\u3000</sup>"},
		{`{}`, ``},
		{`^{ }`, "<sup> </sup>"},
		{`_{}`, `<sub></sub>`},
		// lt/gt 在表里存的是实体：数学段落在 HTML 里已转义过一次，这里给的是最终字节。
		{`\lt`, `&lt;`},
		{`\gt`, `&gt;`},
		{`\,`, " "},
		{`\!`, `\!`},
		{`\%x`, `\%x`},
		{`\alpha_`, `α_`},
	}

	for _, testCase := range cases {
		t.Run(strings.ToValidUTF8(testCase.source, "?"), func(t *testing.T) {
			if got := renderMathBody(testCase.source); got != testCase.want {
				t.Errorf("数学式渲染不同：\n  得到 %q\n  应为 %q", got, testCase.want)
			}
		})
	}
}

func TestRenderInlineDollarForms(t *testing.T) {
	cases := []struct {
		text string
		want string
	}{
		{`$O(n)$`, `<span class="m">O(n)</span>`},
		{`$$\sqrt{2}$$`, `<span class="m">√(2)</span>`},
		// 双美元先啃，剩下的单美元才按行内式处理。
		{`$$a$$ 与 $b$`, `<span class="m">a</span> 与 <span class="m">b</span>`},
		{`$未闭合`, `$未闭合`},
		{`a$ 与 $b`, `a<span class="m"> 与 </span>b`},
		// ${}$ 里第一个 $ 落在配对之外：单美元式从第二个 $ 起匹配。
		{`$${}$`, `$<span class="m"></span>`},
		{`$a$`, `<span class="m">a</span>`},
		// 单美元式不跨行，也不吃空内容。
		{"$a\nb$", "$a\nb$"},
		{`$$`, `$$`},
		{`<b>&"'</b>`, `&lt;b&gt;&amp;&quot;'&lt;/b&gt;`},
		{`\%\&x`, `\%\&amp;x`},
		{`不含公式的普通文本`, `不含公式的普通文本`},
	}

	for _, testCase := range cases {
		t.Run(strings.ToValidUTF8(testCase.text, "?"), func(t *testing.T) {
			if got := renderInline(testCase.text); got != testCase.want {
				t.Errorf("行内渲染不同：\n  得到 %q\n  应为 %q", got, testCase.want)
			}
		})
	}
}

func TestRenderMarkdownBlockShapes(t *testing.T) {
	cases := []struct {
		name  string
		block string
		want  string
	}{
		{"h1", `# 标题 <tag> & "引号"`, `<h1>标题 &lt;tag&gt; &amp; &quot;引号&quot;</h1>`},
		{"h2", "## 一、单项选择题", "<h2>一、单项选择题</h2>"},
		{"h3", "### 二、填空题", "<h3>二、填空题</h3>"},
		{"四号井不是标题", "#### 这不是标题", "<p>#### 这不是标题</p>"},
		{"井号后没空格", "#标题", "<p>#标题</p>"},
		{"点后接半角空格", "1. 题干", `<p class="q">1. 题干</p>`},
		{"点后接全角空格", "1.\u3000题干", "<p class=\"q\">1.\u3000题干</p>"},
		{"点后没有空格", "1.题干", `<p class="q">1.题干</p>`},
		{"顿号题号", "2、题干", `<p class="q">2、题干</p>`},
		{"两位数题号", "10. 题干", `<p class="q">10. 题干</p>`},
		// 只认「数字 + . 或 、」开头的行，别的都算普通段落。
		{"不以数字开头", "A. 选项", "<p>A. 选项</p>"},
		{"选项行", "(A) 甲", `<p class="opt">(A) 甲</p>`},
		{"选项小写", "(a) 甲", `<p class="opt">(a) 甲</p>`},
		{"不像选项的括号", "(AB) 甲", "<p>(AB) 甲</p>"},
		{"多行块用 br 连接", "1. 题干\n(A) 甲\n(B) 乙", `<p class="q">1. 题干<br>(A) 甲<br>(B) 乙</p>`},
		{"类名只看首行", "(A) 甲\n1. 下一行", `<p class="opt">(A) 甲<br>1. 下一行</p>`},
		{"块内每行都渲染公式", "1. $x^n$\n(A) $y$", `<p class="q">1. <span class="m">x<sup>n</sup></span><br>(A) <span class="m">y</span></p>`},
	}

	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			if got := renderMarkdownBlock(testCase.block); got != testCase.want {
				t.Errorf("分块渲染不同：\n  得到 %q\n  应为 %q", got, testCase.want)
			}
		})
	}
}

func TestRenderMarkdownBlocksSplitAndTrim(t *testing.T) {
	if got := RenderMarkdownBlocks("甲\n\n\n\n乙"); got != "<p>甲</p>\n<p>乙</p>" {
		t.Errorf("三个以上换行应视作一个分隔：得到 %q", got)
	}
	// 只含空白的块在 Node 侧 trim 成空串后丢弃；用 TrimSpace 会留下一个全角空格块。
	if got := RenderMarkdownBlocks("甲\n\n\u3000\u0020\n\n乙"); got != "<p>甲</p>\n<p>乙</p>" {
		t.Errorf("空白块应丢弃：得到 %q", got)
	}
	if got := RenderMarkdownBlocks("\u3000\u30001. 题干\u3000\u3000"); got != `<p class="q">1. 题干</p>` {
		t.Errorf("块首尾空白应被 jsstr.Trim 去掉：得到 %q", got)
	}
	if got := RenderMarkdownBlocks(""); got != "" {
		t.Errorf("空卷面应得空串：得到 %q", got)
	}
}

func TestRenderPrintableHTMLDocument(t *testing.T) {
	page := RenderPrintableHTML("# 卷首", "## 答案", `T<i>&"x`)

	if !strings.HasPrefix(page, "<!DOCTYPE html>\n<html lang=\"zh-CN\">\n") {
		t.Errorf("文档开头不对：%q", trimForLength(page, 48))
	}
	if !strings.Contains(page, "<title>T&lt;i&gt;&amp;&quot;x</title>") {
		t.Errorf("标题未转义：%q", page)
	}
	if !strings.Contains(page, `<section class="answer">`+"\n<h2>答案</h2>\n</section>") {
		t.Errorf("答案段结构不对：%q", page)
	}
	// Node 侧那 16 个数组元素以 "\n" 连接、末尾多一个空串，所以产物必然以换行收尾。
	if !strings.HasSuffix(page, "</html>\n") {
		t.Errorf("页面应以换行收尾：%q", trimForLength(page, 12))
	}
	if got := strings.Count(page, "\n<style>\n"); got != 1 {
		t.Errorf("样式块出现 %d 次，应为 1", got)
	}

	if !strings.Contains(RenderPrintableHTML("", "", ""), "<title>试卷</title>") {
		t.Error("空标题应退回「试卷」")
	}
	// 卷面为空时答案段仍在（Node 就是无条件输出那一段）。
	empty := RenderPrintableHTML("", "", "t")
	if !strings.Contains(empty, "<main class=\"sheet\">\n\n<section class=\"answer\">") {
		t.Errorf("空卷面结构不对：%q", trimForLength(empty, 200))
	}
}

func trimForLength(text string, limit int) string {
	if len(text) <= limit {
		return text
	}
	return text[len(text)-limit:]
}
