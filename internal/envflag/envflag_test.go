package envflag

import "testing"

// 契约：三态里「不认识」这一档最要紧——调用方靠它决定默认值与告警，
// 把它读成假就等于悄悄改了默认行为。
// 与 web/env-flag.ts 的实时差分比对随该文件删除（服务端已整体切到 Go），
// 下表逐值钉死（删除前用 Node parseEnvFlag 实测通过的取值/判定）。

func TestParseTriState(t *testing.T) {
	cases := []struct {
		raw   string
		value bool
		known bool
	}{
		{"", false, true},
		{" ", false, true},
		{"1", true, true},
		{"0", false, true},
		{"true", true, true},
		{"TRUE", true, true},
		{"False", false, true},
		{"yes", true, true},
		{"YES", true, true},
		{"on", true, true},
		{"off", false, true},
		{"no", false, true},
		{" 1 ", true, true},
		{"2", false, false},
		{"y", false, false},
		{"t", false, false},
		{"无", false, false},
		{"0.5", false, false},
		// 全角空格也算空白：JS 侧 trim 会裁掉 U+3000，裁完就是 "true"。
		{"　true", true, true},
		{"TrUe", true, true},
		{"-1", false, false},
	}

	for _, c := range cases {
		value, known := Parse(c.raw)
		if value != c.value || known != c.known {
			t.Errorf("Parse(%q) = (%v, %v)，期望 (%v, %v)", c.raw, value, known, c.value, c.known)
		}
	}
}
