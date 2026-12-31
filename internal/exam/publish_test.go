package exam

import (
	"errors"
	"github.com/HHSTU-IST/tutti/internal/bank"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/HHSTU-IST/tutti/internal/jsrand"
)

// 打印页是命令行产物里唯一不借外部工具就能直接打印的一份，
// 所以它必须与另两份 Markdown 共用同一个序号主干——否则重复出同一门课时，
// 卷面是 py-2026-1-A_1.md 而打印页盖掉了上一版的 py-2026-1-A.print.html。
func TestArtifactPrintableHTMLSharesOneStem(t *testing.T) {
	root := repoRoot(t)

	generator, err := New(bank.Dir(root), "py", CourseFillPerTopic["py"])
	if err != nil {
		t.Fatalf("装配组卷器失败: %v", err)
	}
	generator.Rand = jsrand.ZeroRand

	spec, err := generator.LoadExamSpec("")
	if err != nil {
		t.Fatalf("解析考试配置失败: %v", err)
	}

	dir := t.TempDir()
	first, err := generator.BuildArtifact(spec, "A", dir)
	if err != nil {
		t.Fatalf("组卷失败: %v", err)
	}

	stems := map[string]string{
		"试卷":  strings.TrimSuffix(first.OutPaper, ".md"),
		"答案卷": strings.TrimSuffix(first.OutAnswer, "k.md"),
		"打印页": strings.TrimSuffix(first.OutHTML, ".print.html"),
	}
	for name, stem := range stems {
		if stem != stems["试卷"] {
			t.Errorf("%s 的主干是 %q，与试卷 %q 不同", name, stem, stems["试卷"])
		}
		if filepath.Dir(stem) != dir {
			t.Errorf("%s 没落在指定目录：期望 %s，实际 %s", name, dir, stem)
		}
	}

	wantTitle := spec.CourseName + "（A卷）"
	if first.Title != wantTitle {
		t.Errorf("打印页标题为 %q，应为 %q", first.Title, wantTitle)
	}
	if !strings.Contains(first.PrintableHTML(), "<title>"+EscapeHTML(wantTitle)+"</title>") {
		t.Error("打印页里找不到转义后的标题")
	}
	if got, want := first.PrintableHTML(), RenderPrintableHTML(first.Result.Paper, first.Result.Answer, first.Title); got != want {
		t.Error("PrintableHTML 与渲染函数结果不一致")
	}
	if !strings.HasPrefix(first.PrintableHTML(), "<!DOCTYPE html>") {
		t.Error("打印页应以 DOCTYPE 开头（不该被当成 Markdown 处理）")
	}
	if !strings.Contains(first.PrintableHTML(), `<section class="answer">`) {
		t.Error("打印页应包含另起一页的答案段")
	}

	// 同一份卷出第二次：三份产物要一起挪到下一个序号。
	for _, path := range []string{first.OutPaper, first.OutAnswer, first.OutHTML} {
		if err := os.WriteFile(path, []byte("占位"), 0o644); err != nil {
			t.Fatalf("写占位文件失败: %v", err)
		}
	}
	second, err := generator.BuildArtifact(spec, "A", dir)
	if err != nil {
		t.Fatalf("第二次组卷失败: %v", err)
	}
	if want := strings.TrimSuffix(first.OutPaper, ".md") + "_1.md"; second.OutPaper != want {
		t.Fatalf("第二次试卷路径为 %q，应为 %q", second.OutPaper, want)
	}
	if want := strings.TrimSuffix(second.OutPaper, ".md"); strings.TrimSuffix(second.OutHTML, ".print.html") != want {
		t.Errorf("第二次打印页没跟着挪序号：%q", second.OutHTML)
	}
}

func TestPublishWritesPaperAnswerAndPrintPage(t *testing.T) {
	root := repoRoot(t)

	generator, err := New(bank.Dir(root), "py", CourseFillPerTopic["py"])
	if err != nil {
		t.Fatalf("装配组卷器失败: %v", err)
	}
	generator.Rand = jsrand.ZeroRand

	spec, err := generator.LoadExamSpec("")
	if err != nil {
		t.Fatalf("解析考试配置失败: %v", err)
	}

	dir := t.TempDir()
	artifact, err := generator.BuildArtifact(spec, "B", dir)
	if err != nil {
		t.Fatalf("组卷失败: %v", err)
	}

	if err := Publish(artifact); err != nil {
		if errors.Is(err, ErrNoRumdl) {
			t.Skip("没装 rumdl，跳过发布产物检查（Markdown 那两份要排版，打印页不需要）")
		}
		t.Fatalf("发布失败: %v", err)
	}

	for _, path := range []string{artifact.OutPaper, artifact.OutAnswer, artifact.OutHTML} {
		raw, err := os.ReadFile(path)
		if err != nil {
			t.Fatalf("读产物失败: %v", err)
		}
		if len(raw) == 0 {
			t.Errorf("%s 是空文件", filepath.Base(path))
		}
	}

	if got := mustRead(t, artifact.OutHTML); got != artifact.PrintableHTML() {
		t.Errorf("落盘的打印页与内存里的不一致:\n%s", firstLineDiff(got, artifact.PrintableHTML()))
	}
}
