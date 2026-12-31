// Package quizstore 是 web/quiz-store.ts 的对应实现：进行中的练习按会话 id 落盘。
//
// 存盘的是「题目定位」而不是题目内容：每题只有 qid（专题:题型:下标）与单选选项顺序，
// 题干、正确答案、解析都在判题时按 qid 回到题库现算（见 internal/banks 的 Restore）。
// 所以这里落盘的东西抄不走答案，多实例/重启之后却能接着答同一份练习。
package quizstore

import (
	"encoding/json"
	"errors"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/HHSTU-IST/tutti/internal/jsfs"
	"github.com/HHSTU-IST/tutti/internal/jsjson"
)

const (
	// ReferenceVersion 是引用格式版本：字段语义变了（比如 qid 规则调整）就加一号，
	// 旧文件按作废处理而不是硬读。
	ReferenceVersion = 1
	// QuizTTLMS 与会话同寿命：会话 12 小时过期，练习引用再活得久一点也没人认领。
	// 保持无类型常量：毫秒数既要当 int64 用（节流、TTL 比较），也要和 Number() 解出的 float64 相加。
	QuizTTLMS = 12 * 60 * 60 * 1000
	// pruneIntervalMS 是过期扫描的节流，与 auth 扫会话目录同一节奏；
	// 独立一份是因为清理的是另一个目录。
	pruneIntervalMS = 10 * 60 * 1000
)

// tokenPattern 卡死会话 id 的格式：它会被拼进文件名，先挡掉 ../../ 这类路径穿越写法（与 auth 同一判据）。
var tokenPattern = regexp.MustCompile(`^[a-f0-9]{32,128}$`)

// Store 是一份练习引用存储。now 注入只为让单测能推进 TTL，不靠 sleep。
type Store struct {
	dir string
	now func() int64

	mu            sync.Mutex
	writeDisabled bool
	lastPruneAt   int64
}

// New 按 TUTTI_QUIZ_DIR → DATA_DIR/quiz-progress 定位目录，对应模块级的 QUIZ_DIR。
func New(dataDir string) *Store {
	dir := strings.TrimSpace(os.Getenv("TUTTI_QUIZ_DIR"))
	if dir == "" {
		dir = filepath.Join(dataDir, "quiz-progress")
	}
	return &Store{dir: dir, now: func() int64 { return time.Now().UnixMilli() }}
}

func isValidToken(token string) bool { return tokenPattern.MatchString(token) }

func (s *Store) filePath(token string) string {
	return filepath.Join(s.dir, token+".json")
}

// Save 写一份引用：一个会话一个文件、写完改名落盘，并发请求与别的实例都读不到半截 JSON。
//
// 落盘是紧凑单行 JSON（不是两空格缩进）：这文件只给机器读；savedAt / version 排在最前，
// 与 Node 侧 Object.assign({savedAt, version}, reference) 的键序一致，两边共用一个目录时字节相同。
func (s *Store) Save(token string, reference *jsjson.Obj) bool {
	// 对应 `!isValidToken(token) || !reference || !Array.isArray(reference.items)`：
	// 引用里的 items 必须是数组，空数组也照写（读侧再按「没题就作废」处理）。
	if !isValidToken(token) || reference == nil {
		return false
	}
	if !jsjson.IsArray(reference.Get("items")) {
		return false
	}

	payload := jsjson.NewObj().
		SetInt("savedAt", int(s.now())).
		SetInt("version", ReferenceVersion).
		Merge(reference)

	if err := jsfs.WriteAtomic(s.filePath(token), jsjson.Encode(payload)+"\n", jsfs.PidSuffix()); err != nil {
		s.degrade(err)
		return false
	}
	return true
}

// degrade 只出声一次：只读挂载、磁盘满都不该让答题失败——本进程内存里那份还在，
// 照常答题，只是不跨实例、不跨重启。
func (s *Store) degrade(err error) {
	s.mu.Lock()
	quiet := s.writeDisabled
	s.writeDisabled = true
	s.mu.Unlock()

	if !quiet {
		log.Printf("练习进度写入失败，本次运行只在进程内存里保留进行中的练习（重启或多实例切换会重开）：%v", err)
	}
}

// Remove 删掉一份引用；删不掉也只是多留一个没人认领的文件，过期清理会再试。
func (s *Store) Remove(token string) {
	if !isValidToken(token) {
		return
	}
	jsfs.RemoveQuietly(s.filePath(token))
}

// Load 读一份引用，返回文件原文（交给 banks.Restore 复原）。
// 不合格的一律顺手删掉并按「没有」处理：版本对不上、过期、items 不是非空数组，都是坏引用。
func (s *Store) Load(token string) json.RawMessage {
	if !isValidToken(token) {
		return nil
	}

	raw, err := os.ReadFile(s.filePath(token))
	if err != nil {
		// ENOENT 是常态（多数会话没有盘上引用），不该触发删除动作。
		if !errors.Is(err, os.ErrNotExist) {
			s.Remove(token)
		}
		return nil
	}

	if !usable(raw, s.now()) {
		s.Remove(token)
		return nil
	}
	return raw
}

// usable 对应 Node 的四个门槛：version 数字相等、savedAt 加 TTL 还没过、items 是非空数组。
// record 为 null 时 Number(undefined) 是 NaN，比较一律 false，与这里「解不出对象就判否」等价。
func usable(raw []byte, now int64) bool {
	var record map[string]json.RawMessage
	if err := json.Unmarshal(raw, &record); err != nil {
		return false
	}

	if jsjson.NumberRaw(record["version"]) != ReferenceVersion {
		return false
	}
	if jsjson.NumberRaw(record["savedAt"])+float64(QuizTTLMS) <= float64(now) {
		return false
	}

	items, isArray := record["items"]
	if !isArray {
		return false
	}
	var list []json.RawMessage
	if err := json.Unmarshal(items, &list); err != nil {
		return false
	}
	return len(list) > 0
}

// PruneExpired 清理过期与坏文件，节流到每 10 分钟扫一次目录：过期文件由任意实例顺手清理，
// 不需要专门的定时器。
func (s *Store) PruneExpired(now int64) int {
	s.mu.Lock()
	if now-s.lastPruneAt < pruneIntervalMS {
		s.mu.Unlock()
		return 0
	}
	s.lastPruneAt = now
	s.mu.Unlock()

	names, err := os.ReadDir(s.dir)
	if err != nil {
		return 0
	}

	removed := 0
	for _, entry := range names {
		name := entry.Name()
		if entry.IsDir() || !strings.HasSuffix(name, ".json") {
			continue
		}

		file := filepath.Join(s.dir, name)
		if raw, err := os.ReadFile(file); err == nil && usable(raw, now) {
			continue
		}

		jsfs.RemoveQuietly(file)
		removed++
	}
	return removed
}

// Info 对应 storeInfo()：目录、TTL 与是否已降级为「只在内存里」。
func (s *Store) Info() (dir string, ttlMS int64, degraded bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.dir, QuizTTLMS, s.writeDisabled
}
