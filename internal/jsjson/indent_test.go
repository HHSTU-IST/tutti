package jsjson

import (
	"os"
	"os/exec"
	"testing"
)

// TestEncodeIndentMatchesNodeStringify 钉住落盘格式：账号表、错题本、运行状态都是
// JSON.stringify(x, null, 2) + 换行，Node 版与 Go 版共用同一份磁盘文件，缩进差一个空格就是改了别人的数据。
func TestEncodeIndentMatchesNodeStringify(t *testing.T) {
	cases := []struct {
		name string
		node Node
	}{
		{
			name: "标量",
			node: NewObj().SetInt("version", 1).SetString("username", "小明").
				SetBool("isAdmin", false).Set("expiresAt", Nil{}),
		},
		{
			name: "嵌套与空容器",
			node: NewObj().
				Set("entries", NewArr().
					Push(NewObj().SetString("id", "408:single:1").Set("options", NewArr().
						Push(NewObj().SetString("value", "A").SetString("text", "甲")).
						Push(NewObj().SetString("value", "B").SetString("text", "乙")))).
					Push(NewObj().SetString("id", "408:judge:0").Set("options", NewArr()))).
				Set("meta", NewObj()).
				Set("numbers", NewArr().Push(Num(1.5)).Push(Num(-0)).Push(Bool(true))),
		},
		{
			name: "转义",
			node: NewObj().SetString("question", "含\"引号\"、换行\n与制表\t以及中文😀").
				SetString("control", "\u0001\u0002\u001f"),
		},
	}

	for _, c := range cases {
		compact := Encode(c.node)
		want := nodeStringifyIndent2(t, compact)
		got := EncodeIndent(c.node, "  ") + "\n"
		if got != want {
			t.Errorf("%s：缩进输出与 node 不一致\nGo:\n%s\nNode:\n%s", c.name, got, want)
		}
	}
}

func nodeStringifyIndent2(t *testing.T, compactJSON string) string {
	t.Helper()

	node, err := exec.LookPath("node")
	if err != nil {
		t.Skip("没装 node，跳过与 JSON.stringify 缩进模式的比对")
	}

	cmd := exec.Command(node, "-e", `process.stdout.write(JSON.stringify(JSON.parse(process.env.TUTTI_SAMPLE), null, 2) + "\n")`)
	cmd.Env = append(os.Environ(), "TUTTI_SAMPLE="+compactJSON)
	out, err := cmd.Output()
	if err != nil {
		t.Fatalf("跑 node 缩进序列化失败: %v\n样本: %s", err, compactJSON)
	}
	return string(out)
}
