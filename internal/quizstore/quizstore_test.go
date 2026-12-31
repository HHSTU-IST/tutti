package quizstore

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/HHSTU-IST/tutti/internal/jsjson"
	"github.com/HHSTU-IST/tutti/internal/jsonorder"
)

// 契约：练习引用文件是历史 Node 版与 Go 版共用的磁盘数据（升级中途、多实例混跑都会遇到），
// 所以不仅要判「这份引用还能用」，落盘字节也要与 Node 版一致。
// 与 web/quiz-store.ts 的实时差分比对随该文件删除（服务端已整体切到 Go），
// 落盘字节与操作结果钉成下面的字面量（Node 版实测口径）。

// baseNow 带毫秒余数：savedAt 是 Date.now() 的整数毫秒，取整秒测不出格式差异。
const baseNow = int64(1766400000123)

const validToken = "0123456789abcdef0123456789abcdef"

// reference 是一份典型引用。savedAt / version 之外的键序由它决定，items 里带 optionOrder
// 才能把「数组套对象」这条格式路径也覆盖到。
const reference = `{"courseId":"408","topicKey":"__all__","kind":null,"stamps":{"408":"1798704048508.2014:511023"},"items":[{"courseId":"408","qid":"os:choose:7","optionOrder":[2,0,3,1]}]}`

// savedReference 是 Node 版 Object.assign({savedAt, version}, reference) 的落盘字节：
// savedAt / version 排最前，其余键按引用的书写序原样接续，紧凑单行 + 结尾换行。
const savedReference = `{"savedAt":1766400000123,"version":1,"courseId":"408","topicKey":"__all__","kind":null,"stamps":{"408":"1798704048508.2014:511023"},"items":[{"courseId":"408","qid":"os:choose:7","optionOrder":[2,0,3,1]}]}` + "\n"

func newStore(t *testing.T, dir string, now func() int64) *Store {
	t.Helper()

	store := New(dir)
	store.dir = dir // 绕过 TUTTI_QUIZ_DIR，让用例能把目录指到临时位置。
	store.now = now
	return store
}

// orderedReference 把用例里的引用原文按书写序装进 jsjson.Obj：
// 键序就是要落盘的键序，所以不能走 map[string]any（那会按字母重排）。
func orderedReference(t *testing.T, raw json.RawMessage) *jsjson.Obj {
	t.Helper()

	if len(raw) == 0 {
		return nil
	}

	members, err := jsonorder.Object(raw)
	if err != nil {
		t.Fatalf("用例里的引用不是合法 JSON 对象: %v", err)
	}

	obj := jsjson.NewObj()
	for _, member := range members {
		obj.Set(member.Key, jsjson.Raw(member.Raw))
	}
	return obj
}

func snapshot(t *testing.T, dir string) map[string]string {
	t.Helper()

	files := map[string]string{}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return files
	}
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".json") {
			continue
		}
		raw, err := os.ReadFile(filepath.Join(dir, entry.Name()))
		if err != nil {
			continue
		}
		files[entry.Name()] = string(raw)
	}
	return files
}

// TestSaveWritesNodeBytesAndLoadsBack 写入落的是 Node 版同款字节，读回与会话同寿命：
// TTL 内一格可读，到点即判作废并顺手删文件（<= 判定）。
func TestSaveWritesNodeBytesAndLoadsBack(t *testing.T) {
	for _, tc := range []struct {
		name    string
		loadNow int64
		want    string
	}{
		{"刚好没过期", baseNow + QuizTTLMS - 1, "object"},
		{"刚好过期", baseNow + QuizTTLMS, "null"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			dir := t.TempDir()
			now := baseNow
			store := newStore(t, dir, func() int64 { return now })

			if !store.Save(validToken, orderedReference(t, json.RawMessage(reference))) {
				t.Fatal("合法引用应写得进去")
			}
			if got := snapshot(t, dir); got[validToken+".json"] != savedReference {
				t.Errorf("落盘字节不同：\nGot:  %q\nWant: %q", got[validToken+".json"], savedReference)
			}

			now = tc.loadNow
			got := "null"
			if store.Load(validToken) != nil {
				got = "object"
			}
			if got != tc.want {
				t.Errorf("now=baseNow+%d 时读到 %s，期望 %s", tc.loadNow-baseNow, got, tc.want)
			}

			if tc.want == "null" {
				if _, err := os.Stat(filepath.Join(dir, validToken+".json")); !os.IsNotExist(err) {
					t.Error("判作废后应把文件删掉")
				}
			}
		})
	}
}

// TestPruneThrottle 过期清理的 10 分钟节流：第一次扫掉过期文件，后续两次落在节流里报 0 不扫盘。
func TestPruneThrottle(t *testing.T) {
	dir := t.TempDir()
	now := baseNow
	store := newStore(t, dir, func() int64 { return now })

	if !store.Save(validToken, orderedReference(t, json.RawMessage(reference))) {
		t.Fatal("写入失败")
	}
	now = baseNow + QuizTTLMS + 1
	if got := store.PruneExpired(now); got != 1 {
		t.Errorf("首次 prune 应扫掉 1 个过期文件，得到 %d", got)
	}

	// 重新写入（savedAt 回到 baseNow），随后两次 prune 都落在首次扫描的 10 分钟节流里。
	now = baseNow
	if !store.Save(validToken, orderedReference(t, json.RawMessage(reference))) {
		t.Fatal("重新写入失败")
	}
	for _, at := range []int64{baseNow + 60_000, baseNow + 61_000} {
		if got := store.PruneExpired(at); got != 0 {
			t.Errorf("节流窗口内 prune 应报 0，得到 %d", got)
		}
	}
	if got := snapshot(t, dir); got[validToken+".json"] != savedReference {
		t.Error("节流不该动到仍有效的引用文件")
	}
}

// TestInvalidInputNotSaved 非法 token 与缺 items 的引用都不落盘；Remove 对非法 token 也不动手。
func TestInvalidInputNotSaved(t *testing.T) {
	dir := t.TempDir()
	store := newStore(t, dir, func() int64 { return baseNow })

	if store.Save("../../etc/passwd", orderedReference(t, json.RawMessage(reference))) {
		t.Error("路径穿越 token 不该写入成功")
	}
	if store.Load("../../etc/passwd") != nil {
		t.Error("路径穿越 token 不该读得出内容")
	}
	if store.Save(validToken, orderedReference(t, json.RawMessage(`{"courseId":"408"}`))) {
		t.Error("items 不是数组的引用不该落盘")
	}
	store.Remove(validToken)
	store.Remove("../../etc/passwd")

	if got := snapshot(t, dir); len(got) != 0 {
		t.Errorf("目录里不该留下任何文件：%v", got)
	}
}

// TestSaveUsesQuizDirOverride TUTTI_QUIZ_DIR 优先于 DATA_DIR/quiz-progress，与历史 Node 版同口径。
func TestSaveUsesQuizDirOverride(t *testing.T) {
	override := filepath.Join(t.TempDir(), "custom")
	t.Setenv("TUTTI_QUIZ_DIR", override)

	dir, _, degraded := New(filepath.Join(t.TempDir(), "data")).Info()
	if dir != override {
		t.Errorf("TUTTI_QUIZ_DIR 没生效：得到 %q", dir)
	}
	if degraded {
		t.Error("新建的存储不该已经是降级态")
	}
}

// TestLoadDropsUnusableFile Go 读得懂 Node 写的文件，并按同一判据作废：
// 磁盘上出现什么都得按字段读，不能按字节猜。
func TestLoadDropsUnusableFile(t *testing.T) {
	dir := t.TempDir()
	store := New(dir)
	store.dir = dir

	file := filepath.Join(dir, validToken+".json")
	if err := os.WriteFile(file,
		[]byte("{\n  \"savedAt\": "+strconv.FormatInt(baseNow, 10)+",\n  \"version\": 2,\n  \"items\": []\n}\n"), 0o600); err != nil {
		t.Fatalf("预置文件失败: %v", err)
	}

	if store.Load(validToken) != nil {
		t.Error("version 不是 1 时应判作废")
	}
	if _, err := os.Stat(file); !os.IsNotExist(err) {
		t.Error("判作废后应把文件删掉")
	}
}
