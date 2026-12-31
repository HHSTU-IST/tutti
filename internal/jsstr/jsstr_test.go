package jsstr

import "testing"

func TestTrimAndSpaceClass(t *testing.T) {
	// JS 的 .trim() 与正则里的 \s 认这些码点，RE2 的 \s 不认。
	// 写成转义而不是字面字符：它们在编辑器里全都长得一样，改错了看不出来。
	// 把 Trim 换成 strings.TrimSpace 会在这里红出来。
	jsBlanks := []string{
		"\t", "\n", "\v", "\f", "\r", " ",
		"\u00a0", "\u1680", "\u2000", "\u200a", "\u2028", "\u2029",
		"\u202f", "\u205f", "\u3000", "\ufeff",
	}
	for _, space := range jsBlanks {
		runeValue := []rune(space)[0]
		if !IsSpace(runeValue) {
			t.Errorf("U+%04X 应算 JS 空白", runeValue)
		}
		if got := Trim(space + "题目" + space); got != "题目" {
			t.Errorf("Trim 没去掉 U+%04X：得到 %q", runeValue, got)
		}
	}

	// 相邻的空白串整体换成一个空格，判据与 JS 的 /\s+/g 一致。
	if got := CollapseSpaces("甲\u3000\u00a0乙"); got != "甲 乙" {
		t.Errorf("CollapseSpaces 得到 %q，应为 %q", got, "甲 乙")
	}

	// 零宽空格、词连接符不是空白（JS 也不认）；全角逗号更不是。
	for _, notBlank := range []string{"\u200b", "\u2060", "\uff0c", "a"} {
		if IsSpace([]rune(notBlank)[0]) {
			t.Errorf("%q 不该算 JS 空白", notBlank)
		}
	}
}
