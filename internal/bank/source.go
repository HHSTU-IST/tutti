// 题库来源：开发态读仓库目录，成品里读二进制内嵌的那一份（go:embed）。
//
// 为什么要有这一层：单文件分发时磁盘上根本没有 data/ 与 templates/，沿路径拼出来的
// os.ReadFile 会全部落空——课程列表变空、首页 404，而且只在成品上复现。把「读文件」收成
// 三个方法，两种形态就走同一条加载代码，嵌入模式也能被测试真的跑一遍（用 fstest.MapFS 造一份）。
package bank

import (
	"io/fs"
	"os"
	"path/filepath"
	"strconv"

	"github.com/HHSTU-IST/tutti/internal/jsstr"
)

// Source 是按相对键（正斜杠，如 data/topic-py.ts）取资产的只读来源。
type Source interface {
	ReadFile(rel string) ([]byte, error)
	Stat(rel string) (fs.FileInfo, error)
	ReadDir(rel string) ([]fs.DirEntry, error)

	// Label 给报错文案用：磁盘模式是那个目录，嵌入模式是「内置资产」。
	Label() string
	// StampOf 返回题库文件的指纹，读不到给空串（调用方按「引用作废」处理）。
	// 磁盘模式用 mtime:size，与 Node 的 repoStamp 逐字符一致；嵌入模式的内容不可变，
	// 取长度即可，与 Node 单文件版的 packaged:<长度> 同构（长度按 UTF-16 码元数，同 JS 的 .length）。
	StampOf(rel string) string
}

// DirSource 是仓库目录模式。
type DirSource struct {
	Root string
}

// Dir 指向一个仓库根目录，等价于此前各处传进来的 root 字符串。
func Dir(root string) *DirSource { return &DirSource{Root: root} }

func (s *DirSource) path(rel string) string {
	return filepath.Join(s.Root, filepath.FromSlash(rel))
}

func (s *DirSource) ReadFile(rel string) ([]byte, error) { return os.ReadFile(s.path(rel)) }

func (s *DirSource) Stat(rel string) (fs.FileInfo, error) { return os.Stat(s.path(rel)) }

func (s *DirSource) ReadDir(rel string) ([]fs.DirEntry, error) { return os.ReadDir(s.path(rel)) }

func (s *DirSource) Label() string { return s.Root }

func (s *DirSource) StampOf(rel string) string {
	info, err := s.Stat(rel)
	if err != nil {
		return ""
	}

	mod := info.ModTime()
	mtimeMs := float64(mod.Unix())*1e3 + float64(mod.Nanosecond())/1e6
	return JSNumber(mtimeMs) + ":" + strconv.FormatInt(info.Size(), 10)
}

// EmbedSource 是内嵌资产模式：fsys 的根相当于仓库根。
type EmbedSource struct {
	FS fs.FS
	// Name 出现在报错里，比如「内置资产」。
	Name string
}

// FromFS 包一个只读文件系统（go:embed 出来的 embed.FS 即可）。
func FromFS(fsys fs.FS, name string) *EmbedSource {
	if name == "" {
		name = "内置资产"
	}
	return &EmbedSource{FS: fsys, Name: name}
}

func (s *EmbedSource) ReadFile(rel string) ([]byte, error) { return fs.ReadFile(s.FS, rel) }

func (s *EmbedSource) Stat(rel string) (fs.FileInfo, error) { return fs.Stat(s.FS, rel) }

func (s *EmbedSource) ReadDir(rel string) ([]fs.DirEntry, error) { return fs.ReadDir(s.FS, rel) }

func (s *EmbedSource) Label() string { return s.Name }

// StampOf 取内容长度：嵌入的题库是构建期快照，不可能被就地改掉，长度足够区分版本。
func (s *EmbedSource) StampOf(rel string) string {
	raw, err := s.ReadFile(rel)
	if err != nil {
		return ""
	}
	return "packaged:" + strconv.Itoa(jsstr.UTF16Length(string(raw)))
}

// topicKey 拼题库文件的相对键；课程码规则先过一遍，别让 ../ 变成路径。
func topicKey(code string) (string, bool) {
	if !courseCodePattern.MatchString(code) {
		return "", false
	}
	return "data/topic-" + code + ".ts", true
}
