// Package wrongbook 是 web/wrong-book.ts 的对应实现：按账号落盘的错题本。
//
// 一账号一个文件，文件名是用户名哈希而不是原始用户名（不把特殊字符与路径穿越拼进路径）。
// 与账号权限同口径：读取本身不做课程过滤，那是路由层按当前会话的开通情况做的
// （收课后再开课，历史错题还在原文件里，不会被删也不会被提前看到）。
//
// 落盘是 JSON.stringify(record, null, 2) + 换行：这份文件人也会看、也会手改，
// Go 版必须与 Node 版逐字节同格式，两边共用一个数据目录时才算没改过对方的数据。
package wrongbook

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"log"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/HHSTU-IST/tutti/internal/banks"
	"github.com/HHSTU-IST/tutti/internal/jsfs"
	"github.com/HHSTU-IST/tutti/internal/jsjson"
	"github.com/HHSTU-IST/tutti/internal/jsstr"
)

const (
	// FileVersion 是错题本文件格式版本，导入时据此判断「文件版本过新」。
	FileVersion = 1
	// MaxEntries 是单账号错题上限：题库总量约两千题，留足余量又能防止异常导入把文件撑大。
	MaxEntries = 5000
	// MaxImportEntries 是一次导入请求的条目上限（请求体大小另由 HTTP 层的 body 上限把住）。
	MaxImportEntries = 5000
	// MaxWrongCount 是单题错误次数上限：导入文件里的计数不可信，收口到一个合理范围。
	MaxWrongCount = 9999
	// MaxAnswerText 是学员提交的答案与「上次答错」展示文本的限长。
	MaxAnswerText = 200
)

// Store 是一份错题本存储，落在数据目录的 wrong-book/ 下。
// now 注入只为让单测能推进时间戳，不靠 sleep。
type Store struct {
	dir string
	now func() int64
}

// New 定位错题本目录，对应模块级 WRONG_BOOK_DIR。
func New(dataDir string) *Store {
	return &Store{
		dir: filepath.Join(dataDir, "wrong-book"),
		now: func() int64 { return time.Now().UnixMilli() },
	}
}

// Dir 是错题本目录，部署自检与启动日志要展示它。
func (s *Store) Dir() string { return s.dir }

// Entry 是一道错题。字段顺序就是落盘与下发的键顺序：
// sanitizeEntry 的返回与 baseEntry 起手的那份展开序一致，所以一个结构体够用。
type Entry struct {
	ID             string
	QID            string
	CourseID       string
	CourseTitle    string
	TopicKey       string
	TopicName      string
	Type           string
	TypeName       string
	Difficulty     string
	Question       string
	Options        []Option
	CorrectValue   string
	CorrectText    string
	Explain        string
	LastWrongValue string
	LastWrongText  string
	WrongCount     int64
	FirstWrongAt   int64
	LastWrongAt    int64
}

// Option 是当时那套选项里的一个：字母与本次组卷打乱后的选项顺序绑定，
// 所以一份错题记录必须把 options 连同 correctValue 一起存，不能只存字母。
type Option struct {
	Value string `json:"value"`
	Text  string `json:"text"`
}

// JSON 输出题目对象，键序与 Node 侧一致。
func (e *Entry) JSON() *jsjson.Obj {
	options := jsjson.NewArr()
	for _, option := range e.Options {
		options.Push(jsjson.NewObj().SetString("value", option.Value).SetString("text", option.Text))
	}

	return jsjson.NewObj().
		SetString("id", e.ID).
		SetString("qid", e.QID).
		SetString("courseId", e.CourseID).
		SetString("courseTitle", e.CourseTitle).
		SetString("topicKey", e.TopicKey).
		SetString("topicName", e.TopicName).
		SetString("type", e.Type).
		SetString("typeName", e.TypeName).
		SetString("difficulty", e.Difficulty).
		SetString("question", e.Question).
		Set("options", options).
		SetString("correctValue", e.CorrectValue).
		SetString("correctText", e.CorrectText).
		SetString("explain", e.Explain).
		SetString("lastWrongValue", e.LastWrongValue).
		SetString("lastWrongText", e.LastWrongText).
		Set("wrongCount", jsjson.Int(int(e.WrongCount))).
		Set("firstWrongAt", jsjson.Int(int(e.FirstWrongAt))).
		Set("lastWrongAt", jsjson.Int(int(e.LastWrongAt)))
}

// userFile 把用户名压成 32 位十六进制文件名，对应 userFile()。
func (s *Store) userFile(username string) string {
	sum := sha256.Sum256([]byte(username))
	return filepath.Join(s.dir, hex.EncodeToString(sum[:])[:32]+".json")
}

// clampCount 把磁盘/导入文件里的计数收口到 1..MaxWrongCount。
// Math.floor(NaN) 是 NaN、Infinity 也不是有限数，两者都落回 1。
func clampCount(raw json.RawMessage) int64 {
	number := math.Floor(jsjson.NumberRaw(raw))
	if math.IsNaN(number) || math.IsInf(number, 0) || number < 1 {
		return 1
	}
	return minInt64(int64(number), MaxWrongCount)
}

// toTime 只接受有限正数，并收口到「不晚于现在」：导入文件里的未来时间会打乱排序。
func toTime(raw json.RawMessage, fallback, now int64) int64 {
	number := jsjson.NumberRaw(raw)
	if math.IsNaN(number) || math.IsInf(number, 0) || number <= 0 {
		return fallback
	}
	return minInt64(int64(math.Floor(number)), now)
}

// textValue 取一个只用于展示的文本字段：JS 里不是字符串就用兜底值，
// 是字符串则按码元数限长（见 jsstr.SliceEnd）。
func textValue(raw json.RawMessage, fallback string, max int) string {
	var text string
	if err := json.Unmarshal(raw, &text); err != nil {
		return fallback
	}
	return jsstr.SliceEnd(text, max)
}

// answerText 取磁盘/导入条目里的答案文本：先按 JS 的 trim 收空白，再限长。
func answerText(raw json.RawMessage) string {
	var text string
	if err := json.Unmarshal(raw, &text); err != nil {
		return ""
	}
	return jsstr.SliceEnd(jsstr.Trim(text), MaxAnswerText)
}

// answerTextAny 是 answerText 对「已解码字段」的版本：判题那次提交的值在 HTTP 层
// 已经解成 any（与 GradeAnswer 共用同一份），不必为它再序列化一次。
func answerTextAny(value any) string {
	text, ok := value.(string)
	if !ok {
		return ""
	}
	return jsstr.SliceEnd(jsstr.Trim(text), MaxAnswerText)
}

func correctTextOf(item *banks.Item) string {
	if item.Type == "fill" || item.Type == "essay" {
		return item.CorrectAnswer
	}
	for _, option := range item.Options {
		if option.Value == item.CorrectAnswer {
			return option.Value + ". " + option.Text
		}
	}
	return item.CorrectAnswer
}

// baseEntry 是题目真源里那部分字段：题干、选项与答案都取自题库（含本次组卷打乱后的选项顺序）。
func baseEntry(item *banks.Item) Entry {
	options := make([]Option, 0, len(item.Options))
	for _, option := range item.Options {
		options = append(options, Option{Value: option.Value, Text: option.Text})
	}

	courseTitle := item.CourseTitle
	if courseTitle == "" {
		courseTitle = item.CourseID
	}

	explain := item.Explain
	if explain == "" {
		explain = "暂无解析"
	}

	// 解答题没有「选项值」可存，correctValue 留空，答案只在 correctText 里。
	correctValue := ""
	if item.Type != "essay" {
		correctValue = item.CorrectAnswer
	}

	return Entry{
		ID:           item.CourseID + ":" + item.QID,
		QID:          item.QID,
		CourseID:     item.CourseID,
		CourseTitle:  courseTitle,
		TopicKey:     item.TopicKey,
		TopicName:    item.TopicName,
		Type:         item.Type,
		TypeName:     item.TypeName,
		Difficulty:   item.Difficulty,
		Question:     item.Question,
		Options:      options,
		CorrectValue: correctValue,
		CorrectText:  correctTextOf(item),
		Explain:      explain,
	}
}

// EntryFromAnswer 在判题返回「答错」时构造错题记录。
//
// 判题结果里的 correctValue / correctText 只在非空时作数（解答题的判题结果不带 correctValue），
// 空则回落到题库真源，与 Node 的 `result.x ? String(result.x) : 真源` 同口径。
func EntryFromAnswer(item *banks.Item, submitted any, result banks.Grade, now int64) *Entry {
	entry := baseEntry(item)
	entry.LastWrongValue, entry.LastWrongText = wrongAnswerOf(item, submitted)

	entry.CorrectValue = item.CorrectAnswer
	if result.CorrectValue != "" {
		entry.CorrectValue = result.CorrectValue
	}
	entry.CorrectText = correctTextOf(item)
	if result.CorrectText != "" {
		entry.CorrectText = result.CorrectText
	}

	entry.WrongCount = 1
	entry.FirstWrongAt = now
	entry.LastWrongAt = now
	return &entry
}

// wrongAnswerOf 算「上次答错」的展示值：填空留原文；解答是自评，没有可留存的选项值，
// 展示成一句可读的自评结果；单选/判断命中选项就带字母，没命中就原样回显学员输入。
func wrongAnswerOf(item *banks.Item, submitted any) (string, string) {
	value := answerTextAny(submitted)

	if item.Type == "fill" {
		return value, value
	}
	if item.Type == "essay" {
		return "", "自评未掌握"
	}

	for _, option := range item.Options {
		if option.Value == value {
			return option.Value, option.Value + ". " + option.Text
		}
	}
	return "", value
}

// EntryFromImport 从导入条目重建错题：只采信文件里的计数、时间与「上次答错」的展示信息，
// 题干、选项、正确答案与解析一律用题库真源重建，避免被改坏的文件把伪造内容写进错题本。
func EntryFromImport(item *banks.Item, raw json.RawMessage, now int64) *Entry {
	entry := baseEntry(item)
	source := objectFields(raw)

	switch item.Type {
	case "fill":
		value := answerText(firstString(source, "lastWrongValue", "lastWrongText"))
		entry.LastWrongValue = value
		entry.LastWrongText = value
	case "essay":
		entry.LastWrongText = orFallback(answerText(source["lastWrongText"]), "自评未掌握")
	default:
		value := answerText(source["lastWrongValue"])
		matched := false
		for _, option := range item.Options {
			if option.Value != value {
				continue
			}
			entry.LastWrongValue = option.Value
			entry.LastWrongText = option.Value + ". " + option.Text
			matched = true
			break
		}
		if !matched {
			entry.LastWrongText = answerText(source["lastWrongText"])
		}
	}

	entry.FirstWrongAt = toTime(source["firstWrongAt"], now, now)
	entry.LastWrongAt = maxInt64(entry.FirstWrongAt, toTime(source["lastWrongAt"], now, now))
	entry.WrongCount = clampCount(source["wrongCount"])
	return &entry
}

// firstString 对应 `typeof source.a === "string" ? source.a : source.b`：
// 只有前者确是字符串时才采信它，否则退回后者（后者也可能不是字符串，交给 answerText 判）。
func firstString(source map[string]json.RawMessage, first, second string) json.RawMessage {
	var text string
	if raw, ok := source[first]; ok && json.Unmarshal(raw, &text) == nil {
		return raw
	}
	return source[second]
}

// SanitizeEntry 收口磁盘上读到的一条记录：缺 id/courseId/qid 任何一项都按废条目丢掉。
func SanitizeEntry(raw json.RawMessage, now int64) (*Entry, bool) {
	// 与 Node 的 `!raw || typeof raw !== "object"` 同判据：null 与标量直接拒；
	// 数组能过这一关，但读不出 id，结果同样是丢。
	if !isObject(raw) {
		return nil, false
	}

	source := objectFields(raw)
	id := textValue(source["id"], "", 300)
	courseID := textValue(source["courseId"], "", 100)
	qid := textValue(source["qid"], "", 200)
	if id == "" || courseID == "" || qid == "" {
		return nil, false
	}

	entry := &Entry{
		ID:             id,
		QID:            qid,
		CourseID:       courseID,
		CourseTitle:    textValue(source["courseTitle"], courseID, 200),
		TopicKey:       textValue(source["topicKey"], "", 100),
		TopicName:      textValue(source["topicName"], "", 200),
		Type:           textValue(source["type"], "", 20),
		TypeName:       textValue(source["typeName"], "", 40),
		Difficulty:     textValue(source["difficulty"], "", 20),
		Question:       textValue(source["question"], "", 20000),
		CorrectValue:   textValue(source["correctValue"], "", 20),
		CorrectText:    textValue(source["correctText"], "", 5000),
		Explain:        textValue(source["explain"], "", 20000),
		LastWrongValue: answerText(source["lastWrongValue"]),
		LastWrongText:  textValue(source["lastWrongText"], "", MaxAnswerText),
		WrongCount:     clampCount(source["wrongCount"]),
		Options:        []Option{},
	}

	for _, option := range arrayFields(source["options"]) {
		if !isObject(option) {
			continue
		}
		fields := objectFields(option)
		entry.Options = append(entry.Options, Option{
			Value: textValue(fields["value"], "", 4),
			Text:  textValue(fields["text"], "", 2000),
		})
	}

	entry.FirstWrongAt = toTime(source["firstWrongAt"], now, now)
	entry.LastWrongAt = maxInt64(entry.FirstWrongAt, toTime(source["lastWrongAt"], now, now))
	return entry, true
}

// ReadEntries 读一个账号的错题本，坏文件按空错题本处理（出声一次，不让页面打不开）。
func (s *Store) ReadEntries(username string) []*Entry {
	raw, err := os.ReadFile(s.userFile(username))
	if err != nil {
		if !os.IsNotExist(err) {
			log.Printf("错题本文件读取失败，按空错题本处理：%v", err)
		}
		return []*Entry{}
	}

	// 先只判「是不是合法 JSON」：JSON.parse("123") 不报错，只是读不出 entries 字段，
	// 那种文件按空错题本处理且不出声；只有真读不出来的才值得 warn。
	var doc json.RawMessage
	if err := json.Unmarshal(raw, &doc); err != nil {
		log.Printf("错题本文件读取失败，按空错题本处理：%v", err)
		return []*Entry{}
	}

	record := objectFields(doc)
	now := s.now()
	entries := []*Entry{}
	for _, item := range arrayFields(record["entries"]) {
		if entry, ok := SanitizeEntry(item, now); ok {
			entries = append(entries, entry)
		}
	}
	return entries
}

// writeEntries 落盘：version / username / updatedAt / entries 四键，两空格缩进加结尾换行。
func (s *Store) writeEntries(username string, entries []*Entry, now int64) error {
	list := jsjson.NewArr()
	for _, entry := range entries {
		list.Push(entry.JSON())
	}

	record := jsjson.NewObj().
		SetInt("version", FileVersion).
		SetString("username", username).
		Set("updatedAt", jsjson.Int(int(now))).
		Set("entries", list)

	return jsfs.WriteJSONIndent(s.userFile(username), record, jsfs.PidRandomSuffix())
}

// RecordWrong 记一道错题：同题（同课程 + 同专题 + 同题型 + 同题库下标）只保留一条，
// 计数累加并提到最前。返回落盘的那条（新计数与新时间戳都在上面，响应体要用）。
func (s *Store) RecordWrong(username string, entry *Entry) (*Entry, error) {
	now := entry.LastWrongAt
	if now == 0 {
		now = s.now()
	}

	entries := s.ReadEntries(username)
	var merged Entry
	found := false
	kept := make([]*Entry, 0, len(entries))
	for _, existing := range entries {
		if existing.ID != entry.ID {
			kept = append(kept, existing)
			continue
		}
		if found {
			continue
		}
		// 对应 entries.find(...)：文件里万一有重复 id，只跟第一条合并，其余照样丢掉。
		found = true
		merged = *entry
		merged.WrongCount = minInt64(MaxWrongCount, existing.WrongCount+1)
		merged.FirstWrongAt = firstTruthy(existing.FirstWrongAt, firstTruthy(entry.FirstWrongAt, now))
		merged.LastWrongAt = firstTruthy(entry.LastWrongAt, now)
	}
	if !found {
		merged = *entry
		merged.FirstWrongAt = firstTruthy(entry.FirstWrongAt, now)
		merged.LastWrongAt = firstTruthy(entry.LastWrongAt, now)
	}

	next := append([]*Entry{&merged}, kept...)
	if len(next) > MaxEntries {
		next = next[:MaxEntries]
	}
	return &merged, s.writeEntries(username, next, now)
}

// RemoveEntry 删掉一道错题，返回是否真删了东西。
func (s *Store) RemoveEntry(username, id string) (bool, error) {
	entries := s.ReadEntries(username)

	kept := make([]*Entry, 0, len(entries))
	for _, entry := range entries {
		if entry.ID != id {
			kept = append(kept, entry)
		}
	}
	if len(kept) == len(entries) {
		return false, nil
	}
	return true, s.writeEntries(username, kept, s.now())
}

// ClearEntries 清空错题本，返回清掉的条数。文件删不掉就写一份空表覆盖，效果等价。
func (s *Store) ClearEntries(username string) (int, error) {
	entries := s.ReadEntries(username)
	if err := os.Remove(s.userFile(username)); err != nil && !os.IsNotExist(err) {
		return len(entries), s.writeEntries(username, []*Entry{}, s.now())
	}
	return len(entries), nil
}

// MergeResult 是一次导入的清点结果。
type MergeResult struct {
	Added   int
	Merged  int
	Dropped int
}

// MergeEntries 合并导入：同题错误次数取较大值（重复导入同一份文件不会翻倍），
// 首次时间取较早、最近时间取较晚，展示信息跟随较新的那条记录。
//
// 表必须保持插入序：Node 用的是 Map，最终排序又是「稳定 + 按 lastWrongAt 降序」，
// 换成 Go 的 map 迭代会让同分错题的先后随哈希变化，同一份导入两次就能写出不同文件。
func (s *Store) MergeEntries(username string, incoming []*Entry) (MergeResult, error) {
	result := MergeResult{}
	if len(incoming) == 0 {
		return result, nil
	}

	order := []string{}
	byID := map[string]*Entry{}
	for _, entry := range s.ReadEntries(username) {
		order = append(order, entry.ID)
		byID[entry.ID] = entry
	}

	for _, item := range incoming {
		if item == nil || item.ID == "" {
			result.Dropped++
			continue
		}

		existing, ok := byID[item.ID]
		if !ok {
			order = append(order, item.ID)
			byID[item.ID] = item
			result.Added++
			continue
		}

		newer := existing
		if item.LastWrongAt >= existing.LastWrongAt {
			newer = item
		}
		merged := *existing
		merged.Options = newer.Options
		merged.CorrectValue = newer.CorrectValue
		merged.CorrectText = newer.CorrectText
		merged.Explain = newer.Explain
		merged.LastWrongValue = newer.LastWrongValue
		merged.LastWrongText = newer.LastWrongText
		merged.WrongCount = maxInt64(existing.WrongCount, item.WrongCount)
		merged.FirstWrongAt = minInt64(existing.FirstWrongAt, item.FirstWrongAt)
		merged.LastWrongAt = maxInt64(existing.LastWrongAt, item.LastWrongAt)
		byID[item.ID] = &merged
		result.Merged++
	}

	entries := make([]*Entry, 0, len(order))
	for _, id := range order {
		entries = append(entries, byID[id])
	}
	// 稳定排序：与 Array.prototype.sort 同口径，lastWrongAt 相同者保持插入序。
	sort.SliceStable(entries, func(i, j int) bool { return entries[i].LastWrongAt > entries[j].LastWrongAt })
	if len(entries) > MaxEntries {
		entries = entries[:MaxEntries]
	}

	return result, s.writeEntries(username, entries, s.now())
}

// isObject 对应 JS 的 `value && typeof value === "object"`：对象与数组都算，null 与标量不算。
func isObject(raw json.RawMessage) bool {
	text := strings.TrimSpace(string(raw))
	if text == "" || text == "null" {
		return false
	}
	return text[0] == '{' || text[0] == '['
}

// objectFields 把一段 JSON 原文摊平成「键 → 原值」；不是对象时返回 nil，调用方按空对象处理。
//
// 数组也返回 nil：Node 侧 `[]` 确实是对象，但按属性读出来全是 undefined，
// 与这里「读不到字段」的结果一致（null 同理）。
func objectFields(raw json.RawMessage) map[string]json.RawMessage {
	fields := map[string]json.RawMessage{}
	if err := json.Unmarshal(raw, &fields); err != nil {
		return nil
	}
	return fields
}

// arrayFields 把一段 JSON 原文摊平成元素列表；不是数组时返回 nil（对应 Array.isArray 判否）。
func arrayFields(raw json.RawMessage) []json.RawMessage {
	var items []json.RawMessage
	if err := json.Unmarshal(raw, &items); err != nil {
		return nil
	}
	return items
}

func minInt64(a, b int64) int64 {
	if a < b {
		return a
	}
	return b
}

func maxInt64(a, b int64) int64 {
	if a > b {
		return a
	}
	return b
}

// firstTruthy 对应数值上的 `a || b`：这一带的数字都出自 toTime（正数或 0），0 即「没有」。
func firstTruthy(a, b int64) int64 {
	if a != 0 {
		return a
	}
	return b
}

func orFallback(text, fallback string) string {
	if text == "" {
		return fallback
	}
	return text
}
