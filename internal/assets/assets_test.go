package assets

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/HHSTU-IST/tutti/internal/bank"
	"github.com/HHSTU-IST/tutti/internal/jsjson"
)

// TestReadKeepsToWhitelist 钉住资产层的边界：只放前端三件套、题库与出卷模板，
// 其余 key（含目录穿越写法、服务端源码、Word 模板）一律取不到。
func TestReadKeepsToWhitelist(t *testing.T) {
	cases := []struct {
		key  string
		want bool
	}{
		{"public/index.html", true},
		{"public/app.js", true},
		{"public/style.css", true},
		{"/public/index.html", true},
		{`public\index.html`, true},
		{"public/app.ts", false},
		{"public/../package.json", false},
		{"public/server.ts", false},
		{"data/topic-py.ts", true},
		{"data/access.ts", true},
		{"data/catalog.ts", false},
		{"templates/exam-template.md", true},
		{"templates/examif.json", true},
		{"templates/final-answer.docx", false},
		{"internal/auth/auth.go", false},
		{"package.json", false},
		{"", false},
		{"..", false},
	}

	for _, item := range cases {
		_, ok := Read(item.key)
		if ok != item.want {
			t.Errorf("Read(%q) 命中=%v，期望 %v", item.key, ok, item.want)
		}
	}
}

// TestEmbeddedBankMatchesRepo 钉住「嵌入模式与仓库模式读到同一份题库」：
// 单文件版最怕打包漏课程——网页上只是少一张卡片，判题时才会炸。
func TestEmbeddedBankMatchesRepo(t *testing.T) {
	src := bank.Dir(repoRoot(t))

	repoIDs, err := bank.ListCourseIDs(src)
	if err != nil {
		t.Fatalf("读仓库目录失败: %v", err)
	}
	embeddedIDs, err := bank.ListCourseIDs(Bank())
	if err != nil {
		t.Fatalf("读内置资产失败: %v", err)
	}
	if strings.Join(repoIDs, ",") != strings.Join(embeddedIDs, ",") {
		t.Errorf("课程码不一致\n仓库:   %v\n内置: %v", repoIDs, embeddedIDs)
	}

	for _, id := range embeddedIDs {
		repoBank, err := bank.Load(src, id)
		if err != nil {
			t.Fatalf("仓库题库 %s 读失败: %v", id, err)
		}
		embeddedBank, err := bank.Load(Bank(), id)
		if err != nil {
			t.Fatalf("内置题库 %s 读失败: %v", id, err)
		}
		if repoBank.Config.Title != embeddedBank.Config.Title {
			t.Errorf("%s 课程标题不一致: %q / %q", id, repoBank.Config.Title, embeddedBank.Config.Title)
		}
		if stamp := bank.Stamp(Bank(), id); !strings.HasPrefix(stamp, "packaged:") {
			t.Errorf("%s 的内置指纹形如 packaged:<长度>，实际 %q", id, stamp)
		}
		if disk := bank.Stamp(src, id); disk == "" || strings.HasPrefix(disk, "packaged:") {
			t.Errorf("%s 的仓库指纹应是 mtime:size，实际 %q", id, disk)
		}
	}
}

// TestBuildInfoShape 确认诊断日志要读的键都在（少一个键，日志里就是一片空值）。
func TestBuildInfoShape(t *testing.T) {
	var record map[string]any
	if err := json.Unmarshal([]byte(jsjson.Encode(BuildInfo())), &record); err != nil {
		t.Fatalf("构建信息不是合法 JSON: %v\n%s", err, jsjson.Encode(BuildInfo()))
	}
	for _, key := range []string{"version", "builtAt", "goVersion", "platform", "arch"} {
		if _, ok := record[key]; !ok {
			t.Errorf("构建信息缺键 %s：%v", key, record)
		}
	}
}

// TestResolveOpenLogin 把开放模式的判定钉死：这一项决定「谁连上端口谁就是管理员」，
// 未设置时的兜底还随运行形态分叉——可执行版默认敞开、源码版默认收紧。
// 与 web/packaged.ts 的实时差分比对随该文件删除（服务端已整体切到 Go），
// 逐值判定按删除前与 Node resolveOpenLogin 比对通过的结果钉成下表。
func TestResolveOpenLogin(t *testing.T) {
	// 哨兵值代表「这个环境变量没设」：JS 侧就是 {}，不传 TUTTI_OPEN_LOGIN。
	const unset = "\x00unset"

	values := []string{"1", "0", "true", "false", "TRUE", "yes", "", "ture", unset}
	known := []bool{true, false, true, false, true, true, false, false, true}

	for _, executable := range []bool{true, false} {
		label := "src"
		if executable {
			label = "exe"
		}
		for index, value := range values {
			lookup := func(string) (string, bool) {
				if value == unset {
					return "", false
				}
				return value, true
			}
			want := known[index]
			// 唯一随运行形态分叉的是「没设」这一档。
			if value == unset && !executable {
				want = false
			}
			if got := ResolveOpenLogin(lookup, executable); got != want {
				t.Errorf("%s ResolveOpenLogin(%q) = %v，期望 %v", label, value, got, want)
			}
		}
	}
}

func repoRoot(t *testing.T) string {
	t.Helper()

	here, err := os.Getwd()
	if err != nil {
		t.Fatalf("取工作目录失败: %v", err)
	}
	root := filepath.Clean(filepath.Join(here, "..", ".."))
	if _, err := os.Stat(filepath.Join(root, "data")); err != nil {
		t.Skipf("看起来不在仓库里（找不到 data 目录）：%s", root)
	}
	return root
}
