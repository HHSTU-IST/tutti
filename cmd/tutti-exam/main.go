// tutti-exam 出题命令行：读仓库里的题库与考试配置，产出试卷、答案卷 Markdown 与自包含打印页。
//
// 用法（在仓库根目录）：
//
//	go run ./cmd/tutti-exam -course 408-al
//	go run ./cmd/tutti-exam -course py -versions A python-programming
//
// 与 node scripts/generate-exam-<课程码>.ts 的差别只有两处：卷别默认同样出 A、B 两份，
// 并且每份卷多出一个可直接打印的 .print.html（与网页版「导出试卷」同一份 HTML，逐字节一致）。
// .docx 仍要跑 scripts/generate-exam-docx.ts——Word 转换依赖 pandoc，留在 Node 侧。
package main

import (
	"flag"
	"fmt"
	"github.com/HHSTU-IST/tutti/internal/bank"
	"os"
	"strings"

	"github.com/HHSTU-IST/tutti/internal/exam"
)

func main() {
	var (
		course   = flag.String("course", "", "课程码（"+strings.Join(exam.CourseCodes(), " / ")+"），必填")
		versions = flag.String("versions", "A,B", "卷别，逗号分隔，只认 A 与 B")
		outDir   = flag.String("out", "outputs", "产物目录")
		root     = flag.String("root", ".", "仓库根目录（要能找到 data/ 与 templates/）")
	)

	flag.Usage = func() {
		fmt.Fprintf(flag.CommandLine.Output(), "用法：%s -course <课程码> [examif键名]\n\n", os.Args[0])
		fmt.Fprintf(flag.CommandLine.Output(), "不给 examif 键名时按 courseCode 在 templates/examif.json 里找本课的记录。\n\n")
		flag.PrintDefaults()
	}
	flag.Parse()

	if err := run(*course, *versions, *outDir, *root, flag.Arg(0)); err != nil {
		fmt.Fprintln(os.Stderr, "出卷失败:", err)
		os.Exit(1)
	}
}

func run(course, versions, outDir, root, examifKey string) error {
	if course == "" {
		return fmt.Errorf("必须用 -course 指定课程码（%s）", strings.Join(exam.CourseCodes(), " / "))
	}

	fillPerTopic, ok := exam.CourseFillPerTopic[course]
	if !ok {
		return fmt.Errorf("未登记的组卷课程：%s（可选：%s）", course, strings.Join(exam.CourseCodes(), "、"))
	}

	generator, err := exam.New(bank.Dir(root), course, fillPerTopic)
	if err != nil {
		return err
	}

	spec, err := generator.LoadExamSpec(examifKey)
	if err != nil {
		return err
	}

	for _, raw := range strings.Split(versions, ",") {
		version, err := exam.NormalizeVersionRaw(strings.TrimSpace(raw))
		if err != nil {
			return err
		}

		artifact, err := generator.BuildArtifact(spec, version, outDir)
		if err != nil {
			return err
		}
		if err := exam.Publish(artifact); err != nil {
			return err
		}

		counts := artifact.Result.Counts
		fmt.Printf(
			"%s %s卷：单选%d 判断%d 填空%d 计算%d 简答%d\n",
			artifact.BaseName, version, counts.Single, counts.Judge, counts.Fill, counts.Calc, counts.Essay,
		)
	}

	fmt.Printf("要 Word 版仍走 Node 脚本：node scripts/generate-exam-docx.ts <试卷.md>\n")
	return nil
}
