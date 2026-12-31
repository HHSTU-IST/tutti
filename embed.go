// 仓库根只放这一件事：把发布版要用的资产编进二进制。
//
// go:embed 的图案不能取上级目录，所以这些资产必须从仓库根声明，再由 internal/assets 包一层
// key 映射（public/<file> → web/<file>）给服务端与题库加载器使用。
package tutti

import "embed"

// Assets 是内置资产快照：题库与图片、出卷模板、网页三件套。
//
// 只嵌这几样是有意的：templates/ 下那两份 .docx 与 latex-replace.json 只服务 Node 侧的
// Word 导出链路，不进 Go 二进制；data/ 里的 catalog.ts、tsconfig.json 也不取，
// 用 all: 前缀是为了把 data/images 的子目录一起带上（题库图片按课程码命名，题目直接引用）。
//
//go:embed all:data/topic-*.ts all:data/access.ts all:data/images
//go:embed templates/exam-template.md templates/examif.json
//go:embed web/index.html web/app.js web/style.css
var Assets embed.FS
