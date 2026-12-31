// Package jsfs 放 Node 侧那套落盘原语在 Go 里的对应实现。
//
// 单独成包是因为写文件的姿势在四处重复（运行状态、会话、练习引用、错题本），
// 而「tmp + rename、失败也要把 tmp 删掉」这一条只要有一处偷懒，就会出现半截 JSON
// 或永远没人管的孤儿临时文件。同 internal/jsstr、internal/jsrand 一样：一个原语只留一份。
package jsfs

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"

	"github.com/HHSTU-IST/tutti/internal/jsjson"
)

// WriteJSONIndent 按 JSON.stringify(record, null, 2) + 换行落一份盘，走 tmp + rename。
//
// 会话、练习引用是紧凑单行（调用方用 jsjson.Encode 自己拼），账号表、错题本、运行状态是两空格缩进，
// 后三者都是「给人看、也给人手改」的文件，所以缩进必须与 Node 版一致：Go 版读写 Node 版写下的文件，
// 缩进差一个空格就等于把别人的数据文件整篇重排了一遍。
func WriteJSONIndent(path string, node jsjson.Node, tmpSuffix string) error {
	return WriteAtomic(path, jsjson.EncodeIndent(node, "  ")+"\n", tmpSuffix)
}

// CanWrite 用「真的建一个探针文件再删掉」判目录可写。
//
// Node 侧是 fs.accessSync(dir, W_OK)，只看目录属性；探针法在只读挂载、配额已满这些
// accessSync 判不准的场景下更可靠。两边一致的点是目录不存在时都判否（accessSync 抛 ENOENT）。
func CanWrite(dir string) bool {
	probe := filepath.Join(dir, fmt.Sprintf(".write-probe-%d", os.Getpid()))
	if err := os.WriteFile(probe, nil, 0o600); err != nil {
		return false
	}
	_ = os.Remove(probe)
	return true
}

// EnsureDir 建目录，对应 fs.mkdirSync(dir, {recursive: true})。
func EnsureDir(dir string) error {
	return os.MkdirAll(dir, 0o755)
}

// WriteAtomic 先写 tmp 再改名落盘：并发请求与别的实例都不会读到半截 JSON。
//
// tmpSuffix 是调用方的临时文件后缀（Node 侧是 `${pid}.tmp` 或 `${pid}.${随机}.tmp`），
// 保留它是为了让「同时有两个进程在写同一个文件」时不会互相截断对方的 tmp。
// 改名成功后删 tmp 是空操作，改名失败（磁盘满、目标被占）时它把半截文件收走——
// 过期清理只扫 *.json，留下 .tmp 就成了永远没人管的孤儿。
func WriteAtomic(path, content, tmpSuffix string) error {
	if err := EnsureDir(filepath.Dir(path)); err != nil {
		return err
	}

	tmp := path + "." + tmpSuffix
	if err := os.WriteFile(tmp, []byte(content), 0o600); err != nil {
		return err
	}
	if err := os.Rename(tmp, path); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	_ = os.Remove(tmp)
	return nil
}

// RemoveQuietly 对应 fs.rmSync(file, {force: true})：删不掉也不吭声。
func RemoveQuietly(path string) {
	_ = os.Remove(path)
}

// PidSuffix 是 Node 侧 `${process.pid}.tmp` 那种临时文件后缀。
func PidSuffix() string {
	return fmt.Sprintf("%d.tmp", os.Getpid())
}

// PidRandomSuffix 对应 `${process.pid}.${Math.random().toString(36).slice(2)}.tmp`：
// 同一进程里也可能有两个请求同时写同一份文件（错题本、运行状态），随机后缀避免两个写者踩到同一个 tmp。
func PidRandomSuffix() string {
	var salt [6]byte
	if _, err := rand.Read(salt[:]); err != nil {
		return PidSuffix()
	}
	return fmt.Sprintf("%d.%s.tmp", os.Getpid(), hex.EncodeToString(salt[:]))
}
