package jsjson

import (
	"math"
	"os"
	"os/exec"
	"testing"

	"github.com/HHSTU-IST/tutti/internal/bank"
)

// numberText 把 float64 打成可比对的文本。JS 的 String(-0) 是 "0"，比对里看不出负零，
// 所以两边都额外用「是不是 -0」这一判据（Go 用 Signbit，node 用 Object.is）标出来。
func numberText(value float64) string {
	if value == 0 && math.Signbit(value) {
		return "-0"
	}
	return bank.JSNumber(value)
}

// TestNumberMatchesNode 把 Number() 的转换表钉在真实 JS 引擎上：
// 限流阈值、时间戳、错题计数都走 Number(任意 JSON 值)，两边判定不一致就会分叉。
func TestNumberMatchesNode(t *testing.T) {
	samples := []string{
		`""`, `" "`, `"0"`, `"-0"`, `"5"`, `"5.5"`, `".5"`, `"5."`, `"1e3"`, `"1E3"`,
		`"0x1F"`, `"0x"`, `"0x1p3"`, `"abc"`, `"NaN"`, `"Infinity"`, `"-Infinity"`,
		`"+Infinity"`, `"Inf"`, `"1_000"`, `"5 5"`, `"+7"`, `"-.5"`, `"1e"`, `"1e+"`,
		`" 42"`, `"007"`, `"1.2.3"`, `"0.0"`, `"−5"`, `"１２"`,
		`null`, `true`, `false`, `12`, `-3.5`, `[]`, `[5]`, `[1,2]`, `[[]]`, `{}`,
		`{"a":1}`, `["5"]`, `[" "]`, `["\t"]`,
	}

	for _, sample := range samples {
		want := nodeNumber(t, sample)
		got := numberText(NumberRaw([]byte(sample)))
		if got != want {
			t.Errorf("Number(%s) Go 得 %s，node 得 %s", sample, got, want)
		}
	}

	// 空原文代表「对象里没这个键」，对应 Number(undefined) = NaN，不是 0：
	// 会话文件缺 expiresAt 时 Node 按「永不过期」处理，按 0 算会把好文件当过期删掉。
	if got := numberText(NumberRaw(nil)); got != "NaN" {
		t.Errorf("缺字段应为 NaN，实际 %s", got)
	}
}

func nodeNumber(t *testing.T, rawJSON string) string {
	t.Helper()

	node, err := exec.LookPath("node")
	if err != nil {
		t.Skip("没装 node，跳过与 JS Number 的比对")
	}

	const script = `
const value = Number(JSON.parse(process.env.TUTTI_SAMPLE));
process.stdout.write(Object.is(value, -0) ? "-0" : String(value));
`
	// 样本走环境变量而不是 argv："-3.5" 这样的 argv 会被 node 当成命令行选项解析。
	cmd := exec.Command(node, "-e", script)
	cmd.Env = append(os.Environ(), "TUTTI_SAMPLE="+rawJSON)
	out, err := cmd.Output()
	if err != nil {
		t.Fatalf("跑 node 算 Number(%s) 失败: %v", rawJSON, err)
	}
	return string(out)
}
