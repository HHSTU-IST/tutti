// 课程目录：与 web/catalog.ts 同构的「扫仓库建目录」这一层。
//
// Node 侧的目录由 data/topic-*.ts 与 data/access.ts 的键交集构成，课程标题、专题顺序、
// 专题名都取自题库 _config。Go 侧只读不写，所以不需要 packaged 资产那条分支——
// 二进制要么带 data 目录，要么在构建期把题库解出来，两种情况都还是「读磁盘上的题库文件」。
package bank

import (
	"fmt"
	"regexp"
	"sort"
	"strings"
)

// topicFilePattern 与 web/catalog.ts 的 /^topic-.*\.ts$/ 一致。
var topicFilePattern = regexp.MustCompile(`^topic-.*\.ts$`)

// accessKeyPattern 认 data/access.ts 的对象字面量行。那个文件被约定成
// 「一行一个课程码、值只有布尔」的登记表（scripts/topic-bank.test.ts 校验它与题库文件、
// registry 三者一致），所以按行匹配就够，不必为此写一个 TS 解析器。
var accessKeyPattern = regexp.MustCompile(`(?m)^\s*(?:"([^"]+)"|([A-Za-z0-9_$-]+))\s*:\s*(?:true|false)\b`)

// TopicMeta 是目录里一个专题的元数据：键、显示名与四种题型的题量。
type TopicMeta struct {
	Key    string
	Name   string
	Single int
	Judge  int
	Fill   int
	Essay  int
}

// Total 是 summarize 里那个四型相加的总和。
func (t TopicMeta) Total() int { return t.Single + t.Judge + t.Fill + t.Essay }

// Course 是目录里的一门课（不含题库本体，取题另走 Load / Questions）。
type Course struct {
	ID     string
	Title  string
	Topics []TopicMeta
}

// TopicNames 是目录里的专题顺序，collectPool 在「全部专题」时按它遍历。
func (c *Course) TopicKeys() []string {
	keys := make([]string, 0, len(c.Topics))
	for _, topic := range c.Topics {
		keys = append(keys, topic.Key)
	}
	return keys
}

// Summarize 对应 web/catalog.ts 的 summarize。
func Summarize(topics []TopicMeta) (topicCount int, questionTotal int) {
	for _, topic := range topics {
		questionTotal += topic.Total()
	}
	return len(topics), questionTotal
}

// AccessIDs 取 data/access.ts 里登记的课程码，顺序即文件书写序（对应 Object.keys 的插入序）。
func AccessIDs(src Source) ([]string, error) {
	raw, err := src.ReadFile("data/access.ts")
	if err != nil {
		return nil, fmt.Errorf("读取授权登记 data/access.ts 失败: %w", err)
	}

	seen := map[string]bool{}
	ids := []string{}
	for _, match := range accessKeyPattern.FindAllStringSubmatch(string(raw), -1) {
		id := match[1]
		if id == "" {
			id = match[2]
		}
		if id == "" || seen[id] {
			continue
		}
		seen[id] = true
		ids = append(ids, id)
	}

	if len(ids) == 0 {
		return nil, fmt.Errorf("data/access.ts 里没解析出任何课程码，登记表格式与约定不符")
	}
	return ids, nil
}

// ListCourseIDs 对应 web/catalog.ts 在仓库模式下的 listCourseIds：
// 扫 data 目录的 topic-*.ts，只保留登记过的课程码，再排序。
// 「解包覆盖、不删旧文件」会让改名前的旧题库留在目录里，不过滤就会一门课列成两张卡片。
func ListCourseIDs(src Source) ([]string, error) {
	known, err := AccessIDs(src)
	if err != nil {
		return nil, err
	}
	knownSet := make(map[string]bool, len(known))
	for _, id := range known {
		knownSet[id] = true
	}

	entries, err := src.ReadDir("data")
	if err != nil {
		return nil, fmt.Errorf("读取题库目录失败: %w", err)
	}

	ids := []string{}
	for _, entry := range entries {
		if !topicFilePattern.MatchString(entry.Name()) {
			continue
		}
		id := strings.TrimSuffix(strings.TrimPrefix(entry.Name(), "topic-"), ".ts")
		if knownSet[id] {
			ids = append(ids, id)
		}
	}
	sort.Strings(ids)
	return ids, nil
}

// BuildCatalog 扫仓库建整份目录，对应 buildCatalogFromRepo + banks.ts 里那层 map。
// 题库本体不进目录：Node 侧解构时把它摘掉，Go 侧按需 Load 并缓存，理由相同。
func BuildCatalog(src Source) ([]Course, error) {
	ids, err := ListCourseIDs(src)
	if err != nil {
		return nil, err
	}

	catalog := make([]Course, 0, len(ids))
	for _, id := range ids {
		repo, err := Load(src, id)
		if err != nil {
			return nil, err
		}
		course, err := repo.CatalogEntry(id)
		if err != nil {
			return nil, err
		}
		catalog = append(catalog, course)
	}
	return catalog, nil
}

// CatalogEntry 把已加载的题库收敛成目录条目：专题按 TopicOrder 过滤、零题量的专题丢弃。
func (b *Bank) CatalogEntry(id string) (Course, error) {
	course := Course{ID: id, Title: b.TitleFor(id)}

	for _, key := range b.TopicOrder {
		tp, ok := b.Topics[key]
		if !ok || !tp.isTopicBank() {
			continue
		}

		meta := TopicMeta{
			Key:    key,
			Name:   b.TopicNames[key],
			Single: len(tp.Single),
			Judge:  len(tp.Judge),
			Fill:   len(tp.Fill),
			Essay:  len(tp.Essay),
		}
		if meta.Total() == 0 {
			continue
		}
		if meta.Name == "" {
			// nameMap[key] || key
			meta.Name = key
		}
		course.Topics = append(course.Topics, meta)
	}

	return course, nil
}

// Stamp 复刻 scripts/load-topic-bank.ts 的 repoStamp：`${mtimeMs}:${size}`。
// 指纹读不到时返回空串，调用方按「引用作废」处理，与 Node 一致。
// 具体形式由来源决定：磁盘看 stat，内嵌资产看内容长度（见 Source.StampOf）。
func Stamp(src Source, code string) string {
	rel, ok := topicKey(code)
	if !ok {
		return ""
	}
	return src.StampOf(rel)
}

// TitleFor 对应 config.title || id.toUpperCase()。课程码由文件名的 [\w-] 规则约束，
// 所以 Go 的 ToUpper 与 JS 的 toUpperCase 在这里不会分叉。
func (b *Bank) TitleFor(id string) string {
	if b.Config.Title != "" {
		return b.Config.Title
	}
	return strings.ToUpper(id)
}

// HasTopicBank 判一个顶层键在 Node 侧算不算题库专题（isTopicBank）。
func (b *Bank) HasTopicBank(key string) bool {
	tp, ok := b.Topics[key]
	return ok && tp.isTopicBank()
}

// HasTopic 判专题是否登记在目录里（resolveQid 只认目录里的真专题）。
func (c *Course) HasTopic(key string) bool {
	for _, topic := range c.Topics {
		if topic.Key == key {
			return true
		}
	}
	return false
}

// TopicName 取专题显示名，对应 banks.ts 的 resolveTopicName：课程或专题找不到时退回键本身。
func (c *Course) TopicName(key string) string {
	for _, topic := range c.Topics {
		if topic.Key == key {
			return topic.Name
		}
	}
	return key
}

// Title 与 Node 的 `getCourse(courseId)?.title || courseId` 对应（课程不存在时由调用方传空串）。
func (c *Course) TitleOrDefault(fallback string) string {
	if c == nil || c.Title == "" {
		return fallback
	}
	return c.Title
}

// withoutConfig 把 _config 从键序里剔掉，对应 deriveTopicOrder 的 fallback 过滤。
func withoutConfig(keys []string) []string {
	kept := make([]string, 0, len(keys))
	for _, key := range keys {
		if key != "_config" {
			kept = append(kept, key)
		}
	}
	return kept
}
