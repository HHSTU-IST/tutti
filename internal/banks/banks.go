// Package banks 是 web/banks.ts 在 Go 侧的对应实现：课程目录、组卷、判分，
// 以及「进行中的练习」落盘引用的削薄与复原。
//
// 与 internal/engine 一样，它的正确性不靠源码评审，靠 scripts/engine-golden.ts 导出的
// 真实题库基准逐字节比对（见 contract_test.go）：这里产出的 JSON 文本就是接口响应体的字节。
package banks

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"

	mrand "math/rand/v2"

	"github.com/HHSTU-IST/tutti/internal/bank"
	"github.com/HHSTU-IST/tutti/internal/engine"
	"github.com/HHSTU-IST/tutti/internal/jsjson"
	"github.com/HHSTU-IST/tutti/internal/jsrand"
	"github.com/HHSTU-IST/tutti/internal/jsstr"
)

// Types 与 banks.TYPES 一致：顺序既是抽题时的遍历顺序，也是卷面上大题的排列顺序。
var Types = []string{"single", "judge", "fill", "essay"}

// AllTopics 是「全部专题混合练习」的伪键，题库里没有这一项。
const AllTopics = "__all__"

// Service 是课程服务的进程内实例：目录、题库缓存与题库指纹缓存。
type Service struct {
	src     bank.Source
	courses []bank.Course
	course  map[string]*bank.Course
	repos   map[string]*bank.Bank
	stamps  map[string]string
	// Rand 是选项打乱的随机数源；契约测试两侧统一钉成 jsrand.ZeroRand。
	Rand jsrand.Rand
}

// New 读题库来源建服务。目录只在启动时建一次，与 Node 侧 require 时建 catalog 同构。
// 开发态传 bank.Dir(仓库根)，成品里传内嵌资产（见 cmd/tutti-server 与 internal/assets）。
func New(src bank.Source) (*Service, error) {
	catalog, err := bank.BuildCatalog(src)
	if err != nil {
		return nil, err
	}

	service := &Service{
		src:     src,
		courses: catalog,
		course:  make(map[string]*bank.Course, len(catalog)),
		repos:   map[string]*bank.Bank{},
		stamps:  map[string]string{},
		Rand:    mrand.Float64,
	}
	for index := range service.courses {
		course := &service.courses[index]
		service.course[course.ID] = course
	}
	return service, nil
}

// Courses 是目录本体。
func (s *Service) Courses() []bank.Course { return s.courses }

// Source 是建服务时那份题库来源，出卷与导出要用同一口径读模板与考试配置。
func (s *Service) Source() bank.Source { return s.src }

// Course 按课程码取目录条目，取不到返回 nil（对应 getCourse 的 `|| null`）。
func (s *Service) Course(courseID string) *bank.Course { return s.course[courseID] }

// CatalogJSON 输出 banks.catalog 那份 JSON 文本：目录条目不含题库本体，另补题量汇总。
func (s *Service) CatalogJSON() string {
	catalog := jsjson.NewArr()

	for _, course := range s.courses {
		topicCount, questionTotal := bank.Summarize(course.Topics)
		catalog.Push(jsjson.NewObj().
			SetString("id", course.ID).
			SetString("title", course.Title).
			Set("topics", TopicsJSON(course.Topics)).
			SetInt("topicCount", topicCount).
			SetInt("questionTotal", questionTotal))
	}

	return jsjson.Encode(catalog)
}

// TopicsJSON 输出目录里的专题，键序与 web/catalog.ts 的 countTopic 一致。
func TopicsJSON(topics []bank.TopicMeta) *jsjson.Arr {
	nodes := jsjson.NewArr()
	for _, topic := range topics {
		nodes.Push(topicNode(topic))
	}
	return nodes
}

// TopicsWithAllJSON 是专题接口的形状：一条「全部专题（混合）」打头、计数取全课程之和，
// 后面原样接各专题。对应 server.ts 里那个字面量 concat(course.topics)；
// 每条专题的键序与 web/catalog.ts 的 countTopic 一致。
func TopicsWithAllJSON(topics []bank.TopicMeta) *jsjson.Arr {
	var single, judge, fill, essay int
	for _, topic := range topics {
		single += topic.Single
		judge += topic.Judge
		fill += topic.Fill
		essay += topic.Essay
	}

	nodes := jsjson.NewArr(jsjson.NewObj().
		SetString("key", AllTopics).
		SetString("name", "全部专题（混合）").
		SetInt("single", single).
		SetInt("judge", judge).
		SetInt("fill", fill).
		SetInt("essay", essay))
	for _, topic := range topics {
		nodes.Push(topicNode(topic))
	}
	return nodes
}

func topicNode(topic bank.TopicMeta) *jsjson.Obj {
	return jsjson.NewObj().
		SetString("key", topic.Key).
		SetString("name", topic.Name).
		SetInt("single", topic.Single).
		SetInt("judge", topic.Judge).
		SetInt("fill", topic.Fill).
		SetInt("essay", topic.Essay)
}

// bank 按需读题库并缓存，对应 getBank：读不出来时报错，不把坏题库当成空题库
// （磁盘部署拷漏文件是真会发生的，静默空列表会让人以为课程是空的）。
func (s *Service) bank(courseID string) (*bank.Bank, error) {
	if s.Course(courseID) == nil {
		return nil, fmt.Errorf("未登记课程 %q", courseID)
	}
	if repo, ok := s.repos[courseID]; ok {
		return repo, nil
	}

	repo, err := bank.Load(s.src, courseID)
	if err != nil {
		return nil, err
	}
	s.repos[courseID] = repo
	return repo, nil
}

// Stamp 取题库指纹，对应 topicBankStamp：同进程内算一次并缓存。
func (s *Service) Stamp(courseID string) string {
	if stamp, ok := s.stamps[courseID]; ok {
		return stamp
	}
	stamp := bank.Stamp(s.src, courseID)
	s.stamps[courseID] = stamp
	return stamp
}

// Item 对应 buildItem 的产物：一次练习里的一道题，答案与解析都在上面，由服务端持有。
type Item struct {
	QID            string
	CourseID       string
	CourseTitle    string
	TopicKey       string
	Type           string
	TypeName       string
	TopicName      string
	Difficulty     string
	Question       string
	Options        []engine.Option
	OptionOrder    []int
	HasOptionOrder bool
	CorrectAnswer  string
	Explain        string
}

// JSON 输出服务端口径的完整题目对象（含答案与解析），键序与 buildItem 的字面量一致。
func (i *Item) JSON() *jsjson.Obj {
	obj := jsjson.NewObj().
		SetString("qid", i.QID).
		SetString("courseId", i.CourseID).
		SetString("courseTitle", i.CourseTitle).
		SetString("topicKey", i.TopicKey).
		SetString("type", i.Type).
		SetString("typeName", i.TypeName).
		SetString("topicName", i.TopicName).
		SetString("difficulty", i.Difficulty).
		SetString("question", i.Question).
		Set("options", optionNodes(i.Options))

	if i.HasOptionOrder {
		obj.Set("optionOrder", orderNode(i.OptionOrder))
	} else {
		// 引擎只在单选分支写 optionOrder，JS 里它是 undefined，序列化时该键整个不出现。
		obj.Set("optionOrder", jsjson.Missing{})
	}

	return obj.SetString("correctAnswer", i.CorrectAnswer).SetString("explain", i.Explain)
}

// ClientJSON 对应 toClientQuestion：下发给浏览器的题目，答案与解析都不在里面。
func (i *Item) ClientJSON() *jsjson.Obj {
	return jsjson.NewObj().
		SetString("qid", i.QID).
		SetString("type", i.Type).
		SetString("typeName", i.TypeName).
		SetString("topicName", i.TopicName).
		SetString("difficulty", i.Difficulty).
		SetString("question", i.Question).
		Set("options", optionNodes(i.Options))
}

// ClientJSONList 输出整份练习的下发题目。
func ClientJSONList(items []*Item) *jsjson.Arr {
	nodes := jsjson.NewArr()
	for _, item := range items {
		nodes.Push(item.ClientJSON())
	}
	return nodes
}

func optionNodes(options []engine.Option) *jsjson.Arr {
	nodes := jsjson.NewArr()
	for _, option := range options {
		nodes.Push(jsjson.NewObj().SetString("value", option.Value).SetString("text", option.Text))
	}
	return nodes
}

func orderNode(order []int) *jsjson.Arr {
	nodes := jsjson.NewArr()
	for _, index := range order {
		nodes.Push(jsjson.Int(index))
	}
	return nodes
}

// Quiz 对应 createQuiz / restoreQuiz 的返回体。
//
// 三个头字段保留 JSON 原文：restoreQuiz 的输出是 `reference.courseId || null` 这种
// 「原样回显、假值才兜底」的写法，磁盘上写的是什么类型，响应里就是什么类型。
type Quiz struct {
	CourseID json.RawMessage
	TopicKey json.RawMessage
	Kind     json.RawMessage
	Items    []*Item
}

// JSON 是 createQuiz 的产物：{courseId, topicKey, items}，没有 kind。
func (q *Quiz) JSON() *jsjson.Obj {
	return jsjson.NewObj().
		Set("courseId", jsjson.Raw(q.CourseID)).
		Set("topicKey", jsjson.Raw(q.TopicKey)).
		Set("items", itemNodes(q.Items))
}

// RestoredJSON 是 restoreQuiz 的产物：{courseId, topicKey, kind, items}。
func (q *Quiz) RestoredJSON() *jsjson.Obj {
	return jsjson.NewObj().
		Set("courseId", headNode(q.CourseID, jsjson.Nil{})).
		Set("topicKey", headNode(q.TopicKey, jsjson.Str(""))).
		Set("kind", headNode(q.Kind, jsjson.Nil{})).
		Set("items", itemNodes(q.Items))
}

// headNode 按 JS 的 `value || 兜底` 处理引用头字段。
func headNode(raw json.RawMessage, fallback jsjson.Node) jsjson.Node {
	if !jsjson.Truthy(raw) {
		return fallback
	}
	return jsjson.Raw(raw)
}

func itemNodes(items []*Item) *jsjson.Arr {
	nodes := jsjson.NewArr()
	for _, item := range items {
		nodes.Push(item.JSON())
	}
	return nodes
}

// poolEntry 是候选池里的一项：题目本体加它在题库里的定位。
type poolEntry struct {
	question *bank.Question
	qid      string
	qtype    string
	topicKey string
	index    int
}

// collectPool 按「专题 × 题型」铺出候选池，qid 形如 `专题:题型:题库下标`。
func (s *Service) collectPool(courseID, topicKey string, types []string) ([]poolEntry, error) {
	repo, err := s.bank(courseID)
	if err != nil {
		return nil, err
	}
	course := s.Course(courseID)
	if course == nil {
		return nil, fmt.Errorf("未登记课程 %q", courseID)
	}

	topicKeys := []string{topicKey}
	if topicKey == AllTopics {
		topicKeys = course.TopicKeys()
	}

	pool := []poolEntry{}
	for _, key := range topicKeys {
		for _, qtype := range types {
			for index, question := range repo.Questions(key, qtype) {
				// index 是题在题库里的真实下标，错题本靠它定位原题。
				pool = append(pool, poolEntry{
					question: question,
					qid:      key + ":" + qtype + ":" + strconv.Itoa(index),
					qtype:    qtype,
					topicKey: key,
					index:    index,
				})
			}
		}
	}
	return pool, nil
}

// buildItem 把题库原题规整成一次练习/错题本共用的题目对象。
// optionOrder 传值时按它复原上次那套选项顺序，不传则照旧随机打乱。
func (s *Service) buildItem(courseID, topicKey, qtype string, question *bank.Question, index int, optionOrder []int) *Item {
	course := s.Course(courseID)
	normalized := engine.Normalize(question, qtype, topicNameOf(course, topicKey), optionOrder, s.Rand)

	return &Item{
		QID:            topicKey + ":" + qtype + ":" + strconv.Itoa(index),
		CourseID:       courseID,
		CourseTitle:    courseTitleOf(course, courseID),
		TopicKey:       topicKey,
		Type:           qtype,
		TypeName:       normalized.TypeName,
		TopicName:      normalized.TopicName,
		Difficulty:     normalized.Difficulty,
		Question:       engine.QuestionText(normalized.Question, qtype),
		Options:        normalized.Options,
		OptionOrder:    normalized.OptionOrder,
		HasOptionOrder: normalized.HasOptionOrder,
		CorrectAnswer:  normalized.CorrectAnswer,
		Explain:        question.ExplainText(),
	}
}

// topicNameOf 对应 resolveTopicName：课程或专题找不到时退回键本身。
func topicNameOf(course *bank.Course, topicKey string) string {
	if course == nil {
		return topicKey
	}
	return course.TopicName(topicKey)
}

// courseTitleOf 对应 `getCourse(courseId)?.title || courseId`。
func courseTitleOf(course *bank.Course, courseID string) string {
	if course == nil || course.Title == "" {
		return courseID
	}
	return course.Title
}

// CreateQuiz 生成一次练习：正确答案与解析不随题目下发，由服务端按会话持有；
// 需要跨进程/重启接着答时，落盘的也只是题目定位（见 Reference）。
func (s *Service) CreateQuiz(courseID, topicKey string, count int, types []string) (*Quiz, error) {
	if s.Course(courseID) == nil {
		return nil, nil
	}

	useTypes := make([]string, 0, len(Types))
	source := types
	if len(source) == 0 {
		source = Types
	}
	for _, qtype := range source {
		if hasType(qtype) {
			useTypes = append(useTypes, qtype)
		}
	}

	pool, err := s.collectPool(courseID, topicKey, useTypes)
	if err != nil {
		return nil, err
	}
	if len(pool) == 0 {
		return nil, nil
	}

	// Math.max(1, Math.min(count, pool.length))：题量不足时照抽现有的，下限兜到 1。
	target := count
	if target > len(pool) {
		target = len(pool)
	}
	if target < 1 {
		target = 1
	}

	entries := make([]any, 0, len(pool))
	for _, entry := range pool {
		entries = append(entries, entry)
	}
	picked := jsrand.PickRandomMany(entries, target, s.Rand)

	quiz := &Quiz{CourseID: stringNode(courseID), TopicKey: stringNode(topicKey)}
	for _, pickedEntry := range picked {
		entry := pickedEntry.(poolEntry)
		quiz.Items = append(quiz.Items, s.buildItem(courseID, entry.topicKey, entry.qtype, entry.question, entry.index, nil))
	}
	return quiz, nil
}

// hasType 对应 TYPES.includes(type)。
func hasType(qtype string) bool {
	for _, known := range Types {
		if known == qtype {
			return true
		}
	}
	return false
}

// stringNode 把 Go 字符串编成 JSON 原文，供 Quiz 的头字段原样回显。
func stringNode(text string) json.RawMessage {
	return json.RawMessage(jsjson.Encode(jsjson.Str(text)))
}

// qidPattern 形如 `专题:题型:下标`。专题键不含冒号，但用惰性匹配加从右切，避免以后键名变化时误切。
// Go 的 $ 只认文本末尾（不认结尾换行），与非 multiline 的 JS $ 一致。
var qidPattern = regexp.MustCompile(`^(.+):(single|judge|fill|essay):(\d+)$`)

// ResolveQid 按课程码加 qid 回到题库里取原题，重建一份和组卷时同构的题目对象。
// 导入错题本与错题重练都走这里：只信题库真源，不信客户端带来的题干/答案文本。
// qid 取解码后的任意 JSON 值：磁盘上的引用可能被改坏，JS 侧统一过 String(qid || "")。
func (s *Service) ResolveQid(courseID string, qid any) (*Item, error) {
	return s.resolveQid(courseID, jsjson.Text(qid), nil)
}

// resolveQid 是 ResolveQid 与 Restore 共用的那条路径，optionOrder 只有复原进行中的练习会传。
func (s *Service) resolveQid(courseID, qidText string, optionOrder []int) (*Item, error) {
	course := s.Course(courseID)
	if course == nil {
		return nil, nil
	}

	match := qidPattern.FindStringSubmatch(qidText)
	if match == nil {
		return nil, nil
	}

	topicKey := match[1]
	qtype := match[2]

	index, err := strconv.Atoi(match[3])
	if err != nil || index < 0 {
		// 下标长到 int 装不下时必然越界，JS 侧同样取不到题。
		return nil, nil
	}
	// 专题必须是该课程登记过的真专题（__all__ 只是混合练习的伪键，题库里没有这一项）。
	if !course.HasTopic(topicKey) {
		return nil, nil
	}

	repo, err := s.bank(courseID)
	if err != nil {
		return nil, err
	}
	list := repo.Questions(topicKey, qtype)
	if index >= len(list) {
		return nil, nil
	}

	return s.buildItem(courseID, topicKey, qtype, list[index], index, optionOrder), nil
}

// Reference 把练习削成「题目定位」：每题只剩 qid 与单选选项顺序，外加每门课的题库指纹。
// 答案、解析、题干一概不进磁盘——复原时按 qid 现算，磁盘上没有任何能直接抄走的答案。
func (s *Service) Reference(quiz *Quiz) *jsjson.Obj {
	if quiz == nil || len(quiz.Items) == 0 {
		return nil
	}

	stamps := jsjson.NewObj()
	references := jsjson.NewArr()

	for _, item := range quiz.Items {
		courseID := item.CourseID
		if courseID == "" {
			courseID = jsjson.TextRaw(quiz.CourseID)
		}
		if !stamps.Has(courseID) {
			stamps.SetString(courseID, s.Stamp(courseID))
		}

		entry := jsjson.NewObj().SetString("courseId", courseID).SetString("qid", item.QID)
		if item.HasOptionOrder {
			entry.Set("optionOrder", orderNode(item.OptionOrder))
		} else {
			entry.Set("optionOrder", jsjson.Missing{})
		}
		references.Push(entry)
	}

	return jsjson.NewObj().
		Set("courseId", headNode(quiz.CourseID, jsjson.Nil{})).
		Set("topicKey", headNode(quiz.TopicKey, jsjson.Str(""))).
		Set("kind", headNode(quiz.Kind, jsjson.Nil{})).
		Set("stamps", stamps).
		Set("items", references)
}

// Restore 反向操作：按引用重建整份练习。任何一道题对不上（题库动过、题被删、指纹不符）
// 都整份作废，让调用方重新组卷——宁可重开一份，也不能拿另一道题的答案判这一道题。
// ok 为 false 即 Node 侧返回 null。
func (s *Service) Restore(raw json.RawMessage) (quiz *Quiz, ok bool) {
	if !jsjson.Truthy(raw) {
		return nil, false
	}

	var persisted struct {
		CourseID json.RawMessage   `json:"courseId"`
		TopicKey json.RawMessage   `json:"topicKey"`
		Kind     json.RawMessage   `json:"kind"`
		Stamps   json.RawMessage   `json:"stamps"`
		Items    []json.RawMessage `json:"items"`
	}
	// items 不是数组、引用不是对象，在 JS 侧同样是 `Array.isArray` 一句挡掉。
	if err := json.Unmarshal(raw, &persisted); err != nil || len(persisted.Items) == 0 {
		return nil, false
	}

	stamps := map[string]string{}
	if len(persisted.Stamps) > 0 {
		var decoded map[string]any
		// stamps 不是对象时（被改成字符串或数组）JS 取属性得 undefined，一律判不符。
		if err := json.Unmarshal(persisted.Stamps, &decoded); err == nil {
			for courseID, value := range decoded {
				if text, isText := value.(string); isText {
					stamps[courseID] = text
				}
			}
		}
	}

	quiz = &Quiz{CourseID: persisted.CourseID, TopicKey: persisted.TopicKey, Kind: persisted.Kind}
	for _, entryRaw := range persisted.Items {
		var entry struct {
			CourseID    json.RawMessage `json:"courseId"`
			QID         json.RawMessage `json:"qid"`
			OptionOrder json.RawMessage `json:"optionOrder"`
		}
		if err := json.Unmarshal(entryRaw, &entry); err != nil {
			return nil, false
		}

		courseID := jsjson.TextRaw(entry.CourseID)
		if courseID == "" {
			courseID = jsjson.TextRaw(quiz.CourseID)
		}
		stamp, has := stamps[courseID]
		if courseID == "" || !has || stamp == "" || stamp != s.Stamp(courseID) {
			return nil, false
		}

		item, err := s.resolveQid(courseID, jsjson.TextRaw(entry.QID), engine.ParseOptionOrder(entry.OptionOrder))
		if err != nil {
			return nil, false
		}
		if item == nil {
			return nil, false
		}
		quiz.Items = append(quiz.Items, item)
	}

	return quiz, true
}

// Grade 是判题结果。
type Grade struct {
	Correct      bool
	CorrectText  string
	CorrectValue string
}

// JSON 输出判题结果，键序与 gradeAnswer 的三个返回分支一致。
func (g Grade) JSON() *jsjson.Obj {
	return jsjson.NewObj().
		SetBool("correct", g.Correct).
		SetString("correctText", g.CorrectText).
		SetString("correctValue", g.CorrectValue)
}

// GradeAnswer 判题在服务端完成：填空比对文本，单选/判断比对选项值；
// 解答题没有客观答案，由学员看过参考答案后自评（right 为掌握，其余为未掌握；
// 取值合法性由路由先过 engine.IsEssaySelfMark，这里只算对错）。
func GradeAnswer(item *Item, submitted any) Grade {
	if item.Type == "fill" {
		expected := item.CorrectAnswer
		return Grade{
			Correct:     normalizeText(submitted) == normalizeText(expected),
			CorrectText: expected,
		}
	}

	if item.Type == "essay" {
		return Grade{
			Correct:     jsstr.Lower(jsstr.Trim(jsjson.Text(submitted))) == engine.EssaySelfRight,
			CorrectText: item.CorrectAnswer,
		}
	}

	correctText := item.CorrectAnswer
	for _, option := range item.Options {
		if option.Value == item.CorrectAnswer {
			correctText = optionLabel(option)
			break
		}
	}

	return Grade{
		Correct:      jsstr.Upper(jsstr.Trim(jsjson.Text(submitted))) == item.CorrectAnswer,
		CorrectText:  correctText,
		CorrectValue: item.CorrectAnswer,
	}
}

// optionLabel 是答案回显：只有标号的图选项（文本就是 A/B/C/D）只显示标号，避免「B. B」这种重复。
func optionLabel(option engine.Option) string {
	if option.Text == option.Value {
		return option.Value
	}
	return option.Value + ". " + option.Text
}

// normalizeText 对应 normalizeText：填空比对用，空白不算差异，大小写也不算。
func normalizeText(value any) string {
	return jsstr.Lower(jsstr.StripSpaces(jsstr.Trim(jsjson.Text(value))))
}
