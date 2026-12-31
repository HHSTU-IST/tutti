package wrongbook

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"testing"

	"github.com/HHSTU-IST/tutti/internal/banks"
	"github.com/HHSTU-IST/tutti/internal/engine"
	"github.com/HHSTU-IST/tutti/internal/jsjson"
)

// 契约：错题本是一个账号一份磁盘文件，升级中途与多实例混跑时历史 Node 版和 Go 版会读写同一批文件，
// 所以「一条脏记录收口成什么样」「落盘字节长什么样」都必须与 Node 版一致，不能各写各的。
// 与 web/wrong-book.ts 的实时差分比对随该文件删除（服务端已整体切到 Go），
// 基线固化在同目录 golden_test.go（捕获自删除前的真实 Node 模块）。

// baseNow 带毫秒余数：updatedAt 是 Date.now() 的整数毫秒，取整秒测不出格式差异。
const baseNow = int64(1766400000456)

// itemJSON 是测试用的题目，字段名与 banks 侧的题面对象一致（wrong-book 只按属性读）。
type itemJSON struct {
	CourseID    string `json:"courseId"`
	CourseTitle string `json:"courseTitle"`
	QID         string `json:"qid"`
	TopicKey    string `json:"topicKey"`
	TopicName   string `json:"topicName"`
	Type        string `json:"type"`
	TypeName    string `json:"typeName"`
	Difficulty  string `json:"difficulty"`
	Question    string `json:"question"`
	Options     []struct {
		Value string `json:"value"`
		Text  string `json:"text"`
	} `json:"options"`
	CorrectAnswer string `json:"correctAnswer"`
	Explain       string `json:"explain"`
}

func (i itemJSON) item() *banks.Item {
	options := make([]engine.Option, 0, len(i.Options))
	for _, option := range i.Options {
		options = append(options, engine.Option{Value: option.Value, Text: option.Text})
	}
	return &banks.Item{
		CourseID:      i.CourseID,
		CourseTitle:   i.CourseTitle,
		QID:           i.QID,
		TopicKey:      i.TopicKey,
		TopicName:     i.TopicName,
		Type:          i.Type,
		TypeName:      i.TypeName,
		Difficulty:    i.Difficulty,
		Question:      i.Question,
		Options:       options,
		CorrectAnswer: i.CorrectAnswer,
		Explain:       i.Explain,
	}
}

type gradeJSON struct {
	Correct      bool   `json:"correct"`
	CorrectText  string `json:"correctText"`
	CorrectValue string `json:"correctValue"`
}

type op struct {
	Op        string            `json:"op"`
	User      string            `json:"user"`
	Item      *itemJSON         `json:"item"`
	Submitted json.RawMessage   `json:"submitted"`
	Result    *gradeJSON        `json:"result"`
	Raws      []json.RawMessage `json:"raws"`
	Raw       json.RawMessage   `json:"raw"`
	ID        string            `json:"id"`
	Now       int64             `json:"now"`
}

// goRun 在数据目录上跑一串操作，返回结果日志与结束时的文件快照（与 golden 的形态一致）。
func goRun(t *testing.T, dataDir string, plan []op) ([]string, map[string]string) {
	t.Helper()

	now := int64(0)
	store := New(dataDir)
	store.now = func() int64 { return now }

	log := []string{}
	for _, step := range plan {
		now = step.Now
		switch step.Op {
		case "record":
			merged, err := store.RecordWrong(step.User, answerEntry(t, step, now))
			if err != nil {
				t.Fatalf("recordWrong 失败: %v", err)
			}
			log = append(log, jsjson.Encode(merged.JSON()))
		case "import":
			incoming := make([]*Entry, 0, len(step.Raws))
			for _, raw := range step.Raws {
				incoming = append(incoming, EntryFromImport(step.Item.item(), raw, now))
			}
			result, err := store.MergeEntries(step.User, incoming)
			if err != nil {
				t.Fatalf("MergeEntries 失败: %v", err)
			}
			log = append(log, mergeText(result))
		case "merge":
			incoming := make([]*Entry, 0, len(step.Raws))
			for _, raw := range step.Raws {
				var entry Entry
				if err := json.Unmarshal(raw, &entry); err != nil {
					incoming = append(incoming, nil)
					continue
				}
				incoming = append(incoming, &entry)
			}
			result, err := store.MergeEntries(step.User, incoming)
			if err != nil {
				t.Fatalf("MergeEntries 失败: %v", err)
			}
			log = append(log, mergeText(result))
		case "remove":
			removed, err := store.RemoveEntry(step.User, step.ID)
			if err != nil {
				t.Fatalf("RemoveEntry 失败: %v", err)
			}
			log = append(log, strconv.FormatBool(removed))
		case "clear":
			cleared, err := store.ClearEntries(step.User)
			if err != nil {
				t.Fatalf("ClearEntries 失败: %v", err)
			}
			log = append(log, strconv.Itoa(cleared))
		case "read":
			entries := store.ReadEntries(step.User)
			list := jsjson.NewArr()
			for _, entry := range entries {
				list.Push(entry.JSON())
			}
			log = append(log, jsjson.Encode(list))
		case "sanitize":
			entry, ok := SanitizeEntry(step.Raw, now)
			if !ok {
				log = append(log, "null")
				continue
			}
			log = append(log, jsjson.Encode(entry.JSON()))
		case "importEntry":
			log = append(log, jsjson.Encode(EntryFromImport(step.Item.item(), step.Raw, now).JSON()))
		case "answerEntry":
			log = append(log, jsjson.Encode(answerEntry(t, step, now).JSON()))
		default:
			t.Fatalf("用例里有未知操作 %q", step.Op)
		}
	}
	return log, snapshot(t, filepath.Join(dataDir, "wrong-book"))
}

// answerEntry 按 Node 的调用姿势拼出「判题答错」那条记录。
func answerEntry(t *testing.T, step op, now int64) *Entry {
	t.Helper()

	if step.Item == nil {
		t.Fatalf("用例缺少 item")
	}

	var submitted any
	if len(step.Submitted) > 0 {
		if err := json.Unmarshal(step.Submitted, &submitted); err != nil {
			t.Fatalf("用例里的提交值不是合法 JSON: %v", err)
		}
	}

	result := banks.Grade{}
	if step.Result != nil {
		result = banks.Grade{Correct: step.Result.Correct, CorrectText: step.Result.CorrectText, CorrectValue: step.Result.CorrectValue}
	}
	return EntryFromAnswer(step.Item.item(), submitted, result, now)
}

func mergeText(result MergeResult) string {
	return `{"added":` + strconv.Itoa(result.Added) +
		`,"merged":` + strconv.Itoa(result.Merged) +
		`,"dropped":` + strconv.Itoa(result.Dropped) + `}`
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

// runGolden 在全新数据目录上跑计划，与 golden 基线逐项比日志、逐文件比字节。
func runGolden(t *testing.T, name string, plan []op) {
	t.Helper()
	runGoldenIn(t, name, t.TempDir(), plan)
}

// runGoldenIn 同上，但用调用方预置好文件的目录（脏文件用例要先塞坏 JSON）。
func runGoldenIn(t *testing.T, name, dataDir string, plan []op) {
	t.Helper()

	want, ok := goldenBook[name]
	if !ok {
		t.Fatalf("golden 基线里没有用例 %q", name)
	}

	gotLog, gotFiles := goRun(t, dataDir, plan)

	if len(gotLog) != len(want.log) {
		t.Errorf("%s：check 结果条数不同 Go %d，基线 %d", name, len(gotLog), len(want.log))
	}
	for index := range want.log {
		if index < len(gotLog) && gotLog[index] != want.log[index] {
			t.Errorf("%s：第 %d 条结果不同\nGot:  %s\nWant: %s", name, index+1, gotLog[index], want.log[index])
		}
	}
	if len(gotFiles) != len(want.files) {
		t.Errorf("%s：目录里剩 %d 个文件，基线剩 %d 个（Got %v / Want %v）",
			name, len(gotFiles), len(want.files), sortedKeys(gotFiles), sortedKeys(want.files))
	}
	for key, wantContent := range want.files {
		if gotFiles[key] != wantContent {
			t.Errorf("%s：%s 内容不同\nGot:  %q\nWant: %q", name, key, gotFiles[key], wantContent)
		}
	}
	for _, key := range sortedKeys(gotFiles) {
		if _, ok := want.files[key]; !ok {
			t.Errorf("%s：多留了一个文件 %s（基线没有）", name, key)
		}
	}
}

func sortedKeys(files map[string]string) []string {
	keys := make([]string, 0, len(files))
	for key := range files {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

// chooseItem 是一道选项文本里带 emoji 的单选题（限长按 UTF-16 码元数算，这里顺带钉住）。
const chooseItem = `{"courseId":"408","courseTitle":"操作系统","qid":"os:choose:7","topicKey":"proc","topicName":"进程管理","type":"choose","typeName":"单选题","difficulty":"中等","question":"下列哪项是进程调度单位？","options":[{"value":"A","text":"程序😀"},{"value":"B","text":"线程"},{"value":"C","text":"文件"},{"value":"D","text":"寄存器"}],"correctAnswer":"B","explain":"进程是资源分配单位。"}`

const fillItem = `{"courseId":"408","courseTitle":"","qid":"os:fill:1","topicKey":"mem","topicName":"","type":"fill","typeName":"填空题","difficulty":"","question":"虚拟页式存储管理中，页面置换算法 FIFO 的全称是____。","options":[],"correctAnswer":"先进先出","explain":""}`

const essayItem = `{"courseId":"408","qid":"os:essay:2","topicKey":"io","type":"essay","typeName":"解答题","question":"简述抖动现象。","options":[],"correctAnswer":"缺页率过高导致反复换页。","explain":"解析见教材。"}`

func itemOf(t *testing.T, text string) *itemJSON {
	t.Helper()

	var item itemJSON
	if err := json.Unmarshal([]byte(text), &item); err != nil {
		t.Fatalf("用例里的题面不是合法 JSON: %v", err)
	}
	return &item
}

func TestWrongBookGolden(t *testing.T) {
	choose := itemOf(t, chooseItem)
	fill := itemOf(t, fillItem)
	essay := itemOf(t, essayItem)

	t.Run("首次记录与重复记录", func(t *testing.T) {
		runGolden(t, "记录错题", []op{
			{Op: "record", User: "stu01", Item: choose, Submitted: json.RawMessage(`"B"`),
				Result: &gradeJSON{Correct: false, CorrectText: "B. 线程", CorrectValue: "B"}, Now: baseNow},
			{Op: "record", User: "stu01", Item: choose, Submitted: json.RawMessage(`"A"`),
				Result: &gradeJSON{Correct: false, CorrectText: "B. 线程", CorrectValue: "B"}, Now: baseNow + 5000},
			{Op: "record", User: "stu01", Item: fill, Submitted: json.RawMessage(`"  先近后出  "`),
				Result: &gradeJSON{Correct: false, CorrectText: "先进先出"}, Now: baseNow + 9000},
			{Op: "read", User: "stu01", Now: baseNow + 9000},
		})
	})

	t.Run("四种题型的答错展示", func(t *testing.T) {
		runGolden(t, "答错展示", []op{
			{Op: "answerEntry", Item: choose, Submitted: json.RawMessage(`"C"`),
				Result: &gradeJSON{CorrectText: "B. 线程", CorrectValue: "B"}, Now: baseNow},
			{Op: "answerEntry", Item: choose, Submitted: json.RawMessage(`"Z"`),
				Result: &gradeJSON{CorrectText: "B. 线程", CorrectValue: "B"}, Now: baseNow},
			{Op: "answerEntry", Item: choose, Submitted: json.RawMessage(`7`),
				Result: &gradeJSON{CorrectText: "B. 线程", CorrectValue: "B"}, Now: baseNow},
			{Op: "answerEntry", Item: fill, Submitted: json.RawMessage(`null`),
				Result: &gradeJSON{CorrectText: "先进先出"}, Now: baseNow},
			{Op: "answerEntry", Item: essay, Submitted: json.RawMessage(`"不对"`),
				Result: &gradeJSON{}, Now: baseNow},
			{Op: "answerEntry", Item: essay, Submitted: json.RawMessage(`"不对"`),
				Result: &gradeJSON{CorrectText: "缺页率过高导致反复换页。"}, Now: baseNow},
		})
	})

	t.Run("导入脏条目", func(t *testing.T) {
		longText := `"` + strings.Repeat("长", 150) + `😀尾巴` + `"`
		runGolden(t, "导入脏条目", []op{
			{Op: "import", User: "stu02", Item: choose, Raws: []json.RawMessage{
				json.RawMessage(`{"wrongCount":3,"firstWrongAt":` + strconv.FormatInt(baseNow-9000, 10) +
					`,"lastWrongAt":` + strconv.FormatInt(baseNow+1000, 10) + `,"lastWrongValue":"A"}`),
				json.RawMessage(`{"wrongCount":99999,"firstWrongAt":` + strconv.FormatInt(baseNow+999999, 10) +
					`,"lastWrongAt":-5}`),
				json.RawMessage(`{"wrongCount":"7","firstWrongAt":"1e3","lastWrongAt":null}`),
				json.RawMessage(`{"wrongCount":0,"firstWrongAt":true,"lastWrongAt":"abc","lastWrongText":` + longText + `}`),
				json.RawMessage(`[]`),
				json.RawMessage(`null`),
			}},
			{Op: "read", User: "stu02", Now: baseNow + 2000},
			// 再导一遍同一份：同题计数取较大值而非累加，最近时间不会倒退。
			{Op: "import", User: "stu02", Item: choose, Raws: []json.RawMessage{
				json.RawMessage(`{"wrongCount":3,"firstWrongAt":` + strconv.FormatInt(baseNow-9000, 10) +
					`,"lastWrongAt":` + strconv.FormatInt(baseNow+1000, 10) + `,"lastWrongValue":"A"}`),
			}},
			{Op: "read", User: "stu02", Now: baseNow + 3000},
		})
	})

	t.Run("导入条目形状", func(t *testing.T) {
		runGolden(t, "导入条目形状", []op{
			{Op: "importEntry", Item: choose, Raw: json.RawMessage(`{"lastWrongValue":"D"}`), Now: baseNow},
			{Op: "importEntry", Item: fill, Raw: json.RawMessage(`{"lastWrongText":"  先近后出  "}`), Now: baseNow},
			{Op: "importEntry", Item: fill, Raw: json.RawMessage(`{"lastWrongValue":5,"lastWrongText":"填空"}`), Now: baseNow},
			{Op: "importEntry", Item: essay, Raw: json.RawMessage(`{}`), Now: baseNow},
			{Op: "importEntry", Item: essay, Raw: json.RawMessage(`{"lastWrongText":"   "}`), Now: baseNow},
			{Op: "importEntry", Item: choose, Raw: json.RawMessage(`"不是对象"`), Now: baseNow},
		})
	})

	t.Run("删与清", func(t *testing.T) {
		runGolden(t, "删与清", []op{
			{Op: "record", User: "stu03", Item: choose, Submitted: json.RawMessage(`"A"`),
				Result: &gradeJSON{CorrectText: "B. 线程", CorrectValue: "B"}, Now: baseNow},
			{Op: "record", User: "stu03", Item: fill, Submitted: json.RawMessage(`"x"`),
				Result: &gradeJSON{CorrectText: "先进先出"}, Now: baseNow + 4000},
			{Op: "remove", User: "stu03", ID: "408:os:choose:7", Now: baseNow + 5000},
			{Op: "remove", User: "stu03", ID: "408:不存在", Now: baseNow + 6000},
			{Op: "clear", User: "stu03", Now: baseNow + 7000},
			{Op: "clear", User: "stu03", Now: baseNow + 8000},
			{Op: "read", User: "stu03", Now: baseNow + 9000},
		})
	})

	t.Run("空导入不写盘", func(t *testing.T) {
		runGolden(t, "空导入", []op{
			{Op: "import", User: "stu04", Item: choose, Raws: []json.RawMessage{}},
			{Op: "read", User: "stu04", Now: baseNow},
		})
	})

	t.Run("合并计数与同分排序", func(t *testing.T) {
		// 两条同 lastWrongAt：Node 的 Map 插入序 + 稳定排序决定先后，Go 也必须按插入序排。
		runGolden(t, "合并排序", []op{
			{Op: "merge", User: "stu05", Raws: []json.RawMessage{
				json.RawMessage(canonicalEntry("408:a", baseNow, 2)),
				json.RawMessage(canonicalEntry("408:b", baseNow, 5)),
				json.RawMessage(`null`),
				json.RawMessage(`{"qid":"x"}`),
			}},
			{Op: "merge", User: "stu05", Raws: []json.RawMessage{
				json.RawMessage(canonicalEntry("408:a", baseNow-1000, 9)),
				json.RawMessage(canonicalEntry("408:c", baseNow, 1)),
			}},
			{Op: "read", User: "stu05", Now: baseNow},
		})
	})

	t.Run("脏文件按空错题本处理", func(t *testing.T) {
		cases := map[string]string{
			"不是 JSON":     `{ "entries": [`,
			"标量":          `123`,
			"entries 非数组": `{"entries": {"a": 1}}`,
			"条目缺关键字段":     "{\"entries\":[null,\"x\",{\"id\":\"a\"},{\"id\":\"a\",\"qid\":\"q\"},{\"id\":\"a\",\"courseId\":\"c\",\"qid\":\"q\"}]}",
			"选项里混脏值":      "{\"entries\":[{\"id\":\"a\",\"courseId\":\"c\",\"qid\":\"q\",\"options\":[null,[],\"s\",{\"value\":\"ABCDEF\",\"text\":\"长\"},5]}]}",
		}

		for _, name := range []string{"不是 JSON", "标量", "entries 非数组", "条目缺关键字段", "选项里混脏值"} {
			dataDir := t.TempDir()
			if err := os.WriteFile(filepath.Join(bookDir(t, dataDir), userFileName(t, "stu06")),
				[]byte(cases[name]), 0o600); err != nil {
				t.Fatalf("预置错题本失败: %v", err)
			}
			runGoldenIn(t, name, dataDir, []op{{Op: "read", User: "stu06", Now: baseNow}})
		}
	})
}

// canonicalEntry 是一份「已被收口」的错题记录，键序与 sanitizeEntry 一致，用于直接喂合并接口。
func canonicalEntry(id string, at, count int64) string {
	return `{"id":"` + id + `","qid":"` + id + `","courseId":"408","courseTitle":"操作系统","topicKey":"proc",` +
		`"topicName":"进程管理","type":"choose","typeName":"单选题","difficulty":"中等","question":"题干","options":[],` +
		`"correctValue":"B","correctText":"B. 线程","explain":"解析","lastWrongValue":"A","lastWrongText":"A. 程序",` +
		`"wrongCount":` + strconv.FormatInt(count, 10) +
		`,"firstWrongAt":` + strconv.FormatInt(at, 10) +
		`,"lastWrongAt":` + strconv.FormatInt(at, 10) + `}`
}

func bookDir(t *testing.T, dataDir string) string {
	t.Helper()

	dir := filepath.Join(dataDir, "wrong-book")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("建错题本目录失败: %v", err)
	}
	return dir
}

// userFileName 与 Node 侧算法一致：sha256(用户名) 十六进制前 32 位。
func userFileName(t *testing.T, username string) string {
	t.Helper()

	store := New(t.TempDir())
	return filepath.Base(store.userFile(username))
}

// TestSanitizeEntryGolden 逐条钉住收口结果，含限长与非法值兜底（基线来自真实 Node 模块）。
func TestSanitizeEntryGolden(t *testing.T) {
	long := strings.Repeat("题", 300)
	raws := []string{
		`null`, `"s"`, `5`, `[]`, `{}`,
		`{"id":"i","courseId":"c","qid":"q"}`,
		`{"id":"` + strings.Repeat("I", 400) + `","courseId":"` + strings.Repeat("C", 200) +
			`","qid":"` + strings.Repeat("Q", 300) + `"}`,
		`{"id":"i","courseId":"c","qid":"q","wrongCount":-3}`,
		`{"id":"i","courseId":"c","qid":"q","wrongCount":1.9}`,
		`{"id":"i","courseId":"c","qid":"q","wrongCount":"1e400"}`,
		`{"id":"i","courseId":"c","qid":"q","firstWrongAt":-1,"lastWrongAt":1e30}`,
		`{"id":"i","courseId":"c","qid":"q","lastWrongValue":"  答案   "}`,
		`{"id":"i","courseId":"c","qid":"q","lastWrongValue":123,"lastWrongText":"  展示文本  "}`,
		`{"id":"i","courseId":"c","qid":"q","question":"` + long + `","explain":null}`,
		`{"id":"i","courseId":"c","qid":"q","courseTitle":"","topicKey":123}`,
		`{"id":"i","courseId":"c","qid":"q","lastWrongText":"` + strings.Repeat("😀", 130) + `"}`,
	}

	want := goldenBook["sanitize"].log
	if len(raws) != len(want) {
		t.Fatalf("用例与基线条数不同：%d / %d", len(raws), len(want))
	}

	for index, raw := range raws {
		entry, ok := SanitizeEntry(json.RawMessage(raw), baseNow)
		got := "null"
		if ok {
			got = jsjson.Encode(entry.JSON())
		}
		if got != want[index] {
			t.Errorf("sanitizeEntry(%s) 不同\nGot:  %s\nWant: %s", raw, got, want[index])
		}
	}
}

// TestGoReadsNodeWrittenFile Go 读得懂 Node 写下的文件：升级期间两个进程共用一个数据目录是常态。
// 基线文件（golden 的 shared 条目）由真实 Node 版写下。
func TestGoReadsNodeWrittenFile(t *testing.T) {
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "wrong-book"), 0o755); err != nil {
		t.Fatalf("建目录失败: %v", err)
	}
	for name, content := range goldenBook["shared"].files {
		if err := os.WriteFile(filepath.Join(dir, "wrong-book", name), []byte(content), 0o600); err != nil {
			t.Fatalf("预置 Node 文件失败: %v", err)
		}
	}

	store := New(dir)
	store.now = func() int64 { return baseNow }
	entries := store.ReadEntries("shared")
	if len(entries) != 1 {
		t.Fatalf("读 Node 写的文件应得 1 条，实得 %d 条", len(entries))
	}
	if entries[0].ID != "408:os:choose:7" || entries[0].WrongCount != 1 {
		t.Errorf("读出来的条目不对：%+v", entries[0])
	}

	// 反过来也要成立：同一操作在 Go 写下的是同款字节（回滚场景同样共读共写）。
	runGolden(t, "shared", []op{
		{Op: "record", User: "shared", Item: itemOf(t, chooseItem), Submitted: json.RawMessage(`"A"`),
			Result: &gradeJSON{CorrectText: "B. 线程", CorrectValue: "B"}, Now: baseNow},
	})
}

// TestUserFileUsesHashedName 文件名不含原始用户名：特殊字符与路径穿越写法都进不了路径。
func TestUserFileUsesHashedName(t *testing.T) {
	store := New(filepath.Join(t.TempDir(), "data"))
	for _, username := range []string{"../../etc/passwd", "stu", "", "张三"} {
		name := filepath.Base(store.userFile(username))
		if len(name) != 37 || !strings.HasSuffix(name, ".json") || !isHex(name[:32]) {
			t.Errorf("用户名 %q 的文件名不是 32 位十六进制：%q", username, name)
		}
		if username != "" && strings.Contains(name, username) {
			t.Errorf("文件名里漏出了原始用户名 %q：%q", username, name)
		}
	}
	if store.userFile("stu") == store.userFile("STU") {
		t.Error("大小写不同的用户名不该撞到同一个文件")
	}
}

func isHex(text string) bool {
	for _, r := range text {
		if (r < '0' || r > '9') && (r < 'a' || r > 'f') {
			return false
		}
	}
	return true
}
