package bank

import (
	"math"
	"testing"
)

// TestJSNumber 钉住卷面数字的写法：JS 的 String(number) 不给整数补 .0，
// 而 Go 的 %v 会给 float64 写成 45.0，卷面上就成了「共45.0分」。
// 后半段的断档表来自 Node 实跑（node -e 'console.log(String(v))'），
// 逐字节比对还要吃下题库指纹里那种「万亿量级带小数」的数，Go 的 'g' 格式在这里会翻车。
func TestJSNumber(t *testing.T) {
	cases := []struct {
		value float64
		want  string
	}{
		{45, "45"},
		{1.5, "1.5"},
		{0.5, "0.5"},
		{20, "20"},
		{0, "0"},
		{math.Copysign(0, -1), "0"},
		{-1, "-1"},
		{100, "100"},
		{30 * 1.5, "45"},
		{0.30000000000000004, "0.30000000000000004"}, // JS 的 0.1+0.2；Go 里写成常量加法会被精确折叠成 0.3
		{1.0 / 3.0, "0.3333333333333333"},
		{1e17, "100000000000000000"},
		{1e20, "100000000000000000000"},
		{1e21, "1e+21"},
		{1e22, "1e+22"},
		{1.5e21, "1.5e+21"},
		{123456789012345680000, "123456789012345680000"},
		{9007199254740992, "9007199254740992"},
		{9007199254740994, "9007199254740994"},
		{1735000000123.4, "1735000000123.4"},
		{1798691495862.3171, "1798691495862.3171"},
		{0.0001, "0.0001"},
		{1e-5, "0.00001"},
		{1e-6, "0.000001"},
		{1.5e-6, "0.0000015"},
		{5e-7, "5e-7"},
		{1e-7, "1e-7"},
		{-1e-7, "-1e-7"},
		{5e-324, "5e-324"},
		{2.2250738585072014e-308, "2.2250738585072014e-308"},
		{1.7976931348623157e308, "1.7976931348623157e+308"},
		{math.NaN(), "NaN"},
		{math.Inf(1), "Infinity"},
		{math.Inf(-1), "-Infinity"},
	}

	for _, item := range cases {
		if got := JSNumber(item.value); got != item.want {
			t.Errorf("JSNumber(%v) = %q，应为 %q", item.value, got, item.want)
		}
	}
}

// TestStrictJSONBody 验证题库外壳的剥离规则：头部注释与 module.exports / 收尾分号都要去掉。
func TestStrictJSONBody(t *testing.T) {
	text := "// 第一行说明\n// 第二行说明\nmodule.exports = { \"a\": [1, 2] };\n"

	body, err := StrictJSONBody(text)
	if err != nil {
		t.Fatalf("剥离失败: %v", err)
	}
	if body != `{ "a": [1, 2] }` {
		t.Errorf("正文不对，实际 %q", body)
	}

	if _, err := StrictJSONBody("const x = 1;"); err == nil {
		t.Error("没有 module.exports 的文件应按纯数据约定报错")
	}
}
