package exam

import (
	"bytes"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"github.com/HHSTU-IST/tutti/internal/bank"
)

// MakePaperFileName 生成文件名主干：<课程码>-<年份>-<学期>-<卷别>。
func MakePaperFileName(spec *Spec, version string) string {
	return fmt.Sprintf("%s-%s-%s-%s",
		spec.CourseCode, bank.JSNumber(spec.YearRaw), bank.JSNumber(spec.TermRaw), version)
}

// Artifact 是一份产物的落盘位置与内容。
type Artifact struct {
	BaseName string
	OutPaper string
	// OutAnswer 是答案卷，与试卷共用同一个不冲突的序号主干（xxx.md / xxxk.md）。
	OutAnswer string
	// OutHTML 是自包含打印页，与试卷同主干：<base>.print.html。
	OutHTML string
	Title   string
	Result  *Result
	Version string
}

// isPathVacant 只在「确实不存在」时算空位。
//
// Node 侧用 lstatSync 而不是 existsSync 是有原因的：existsSync 会把 EACCES / ELOOP /
// 坏 symlink 也吞成 false，权限一坏就误报「这个序号还空着」，下一步直接把上一版试卷盖掉。
// Go 的 os.Lstat 同理：只有 fs.ErrNotExist 算空位，其余错误说明磁盘状态读不懂，硬失败。
func isPathVacant(target string) (bool, error) {
	_, err := os.Lstat(target)
	if err == nil {
		return false, nil
	}
	if errors.Is(err, fs.ErrNotExist) {
		return true, nil
	}
	return false, fmt.Errorf("无法判断 %s 是否空闲: %w", target, err)
}

// ResolveOutputPaths 给生成物挑一组不覆盖旧版的序号：试卷与答案卷共用同一个空号，
// 保持配对（否则 xxx.md 与 xxxk.md 会错开到不同序号）。
func ResolveOutputPaths(baseName, dir string, maxTries int) (string, string, error) {
	if maxTries <= 0 {
		maxTries = 1000
	}

	for i := 0; i < maxTries; i++ {
		candidate := baseName
		if i != 0 {
			candidate = fmt.Sprintf("%s_%d", baseName, i)
		}
		outPaper := filepath.Join(dir, candidate+".md")
		outAnswer := filepath.Join(dir, candidate+"k.md")

		paperVacant, err := isPathVacant(outPaper)
		if err != nil {
			return "", "", err
		}
		answerVacant, err := isPathVacant(outAnswer)
		if err != nil {
			return "", "", err
		}
		if paperVacant && answerVacant {
			return outPaper, outAnswer, nil
		}
	}

	return "", "", fmt.Errorf("outputs 里 %s 系列的可用序号已用尽", baseName)
}

// runRumdl 调 rumdl 从标准输入格式化 Markdown：格式化后的正文走 stdout，诊断走 stderr。
// 排版完全在内存里完成，每个产物只落盘一次。
func runRumdl(text string) (string, error) {
	bin := os.Getenv("RUMDL")
	if bin == "" {
		bin = "rumdl"
	}

	cmd := exec.Command(bin, "format", "-")
	cmd.Stdin = bytes.NewReader([]byte(text))
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	if err := cmd.Run(); err != nil {
		if errors.Is(err, exec.ErrNotFound) {
			return "", fmt.Errorf("%w：装一下 rumdl 或用 RUMDL 指定路径（排版这一步与 Node 版同一个工具）", ErrNoRumdl)
		}
		detail := stderr.String()
		if detail == "" {
			detail = stdout.String()
		}
		if detail == "" {
			detail = err.Error()
		}
		return "", fmt.Errorf("Markdown 格式化失败: %s", detail)
	}

	if len(bytes.TrimSpace(stdout.Bytes())) == 0 {
		return "", fmt.Errorf("Markdown 格式化未返回内容，请确认 rumdl 版本支持 `rumdl format -` 读取标准输入")
	}
	if detail := bytes.TrimSpace(stderr.Bytes()); len(detail) > 0 {
		fmt.Fprintln(os.Stderr, string(detail))
	}
	return stdout.String(), nil
}

// ErrNoRumdl 表示没装 rumdl：排版是外部工具，缺了就硬失败，而不是悄悄发一份没排版的卷子。
var ErrNoRumdl = errors.New("未找到 rumdl 可执行文件")

// WriteFormatted 排版后写盘。
func WriteFormatted(path, content string) error {
	formatted, err := FormatMarkdown(content)
	if err != nil {
		return err
	}
	return WritePlain(path, formatted)
}

// WritePlain 原样写盘：打印页已经是 HTML，再过一遍 rumdl 只会把标签当文本处理。
func WritePlain(path, content string) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return fmt.Errorf("创建输出目录失败: %w", err)
	}
	return os.WriteFile(path, []byte(content), 0o644)
}

// BuildArtifact 出某个卷别的卷子并挑好输出位置，尚未落盘。
func (g *Generator) BuildArtifact(spec *Spec, version, outDir string) (*Artifact, error) {
	current := *spec
	current.PaperVersion = version
	current.VersionRaw = version

	result, err := g.MakePaper(&current)
	if err != nil {
		return nil, err
	}

	baseName := MakePaperFileName(&current, version)
	outPaper, outAnswer, err := ResolveOutputPaths(baseName, outDir, 1000)
	if err != nil {
		return nil, err
	}

	return &Artifact{
		BaseName:  baseName,
		OutPaper:  outPaper,
		OutAnswer: outAnswer,
		// 三份产物共用 ResolveOutputPaths 挑出来的主干，序号不会各说各话。
		OutHTML: strings.TrimSuffix(outPaper, ".md") + ".print.html",
		// 与网页版一处口径：web/exam-export.ts 的 title 就是「课程名（卷别卷）」。
		Title:   fmt.Sprintf("%s（%s卷）", current.CourseName, version),
		Result:  result,
		Version: version,
	}, nil
}

// PrintableHTML 是这份产物的自包含打印页内容。单独走一个方法，是为了让「打印页与卷面同源」
// 这件事可被直接断言，而不必先把两个 Markdown 过一遍外部工具。
func (a *Artifact) PrintableHTML() string {
	return RenderPrintableHTML(a.Result.Paper, a.Result.Answer, a.Title)
}

// Publish 落盘试卷、答案卷与打印页并打印路径。
//
// .docx 不在这里做：Word 转换要 spawn pandoc 并重写 OOXML（scripts/generate-exam-docx.ts
// 一千五百行全是这件事），拷走就能用的单文件版不该为此拖上外部工具。
// 需要 Word 时命令行会提示后续那一步，而不是静默少产一个格式；
// 要直接打印或存 PDF，用同目录下的 .print.html。
func Publish(artifact *Artifact) error {
	if err := WriteFormatted(artifact.OutPaper, artifact.Result.Paper); err != nil {
		return fmt.Errorf("写试卷失败: %w", err)
	}
	if err := WriteFormatted(artifact.OutAnswer, artifact.Result.Answer); err != nil {
		return fmt.Errorf("写答案卷失败: %w", err)
	}
	if err := WritePlain(artifact.OutHTML, artifact.PrintableHTML()); err != nil {
		return fmt.Errorf("写打印页失败: %w", err)
	}

	fmt.Println(artifact.OutPaper)
	fmt.Println(artifact.OutAnswer)
	fmt.Println(artifact.OutHTML)
	return nil
}
