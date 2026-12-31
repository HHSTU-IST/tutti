package bank

import (
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"
)

// repoRoot 从包目录回到仓库根（internal/bank -> ../..），与 internal/exam 里的同名辅助一致。
func repoRoot(t *testing.T) string {
	t.Helper()

	here, err := os.Getwd()
	if err != nil {
		t.Fatalf("取工作目录失败: %v", err)
	}
	root := filepath.Clean(filepath.Join(here, "..", ".."))
	if _, err := os.Stat(filepath.Join(root, "data")); err != nil {
		t.Skipf("看起来不在仓库里（找不到 data 目录）：%s", root)
	}
	return root
}

// TestListCourseIDs 钉住目录的取数口径：只认登记过的课程码，且必须排序。
// 未登记的旧题库（改名前的 topic-ml.ts 一类）留在 data 里时不能混进目录。
func TestListCourseIDs(t *testing.T) {
	root := repoRoot(t)
	src := Dir(root)

	ids, err := ListCourseIDs(src)
	if err != nil {
		t.Fatalf("列课程码失败: %v", err)
	}
	if len(ids) == 0 {
		t.Fatal("一门课都没扫出来")
	}
	if !sort.StringsAreSorted(ids) {
		t.Errorf("课程码没排序: %v", ids)
	}

	known, err := AccessIDs(src)
	if err != nil {
		t.Fatalf("读登记表失败: %v", err)
	}
	knownSet := map[string]bool{}
	for _, id := range known {
		knownSet[id] = true
	}

	entries, err := os.ReadDir(filepath.Join(root, "data"))
	if err != nil {
		t.Fatalf("读题库目录失败: %v", err)
	}
	for _, entry := range entries {
		name := entry.Name()
		if !topicFilePattern.MatchString(name) {
			continue
		}
		id := strings.TrimSuffix(strings.TrimPrefix(name, "topic-"), ".ts")
		if knownSet[id] {
			continue
		}
		if sort.SearchStrings(ids, id) < len(ids) && ids[sort.SearchStrings(ids, id)] == id {
			t.Errorf("%s 未登记却出现在课程码里", id)
		}
	}
}

// TestBuildCatalogShape 检查目录条目与题库一致：标题非空、专题有题量、零题量的专题不进目录。
func TestBuildCatalogShape(t *testing.T) {
	root := repoRoot(t)
	src := Dir(root)

	catalog, err := BuildCatalog(src)
	if err != nil {
		t.Fatalf("建目录失败: %v", err)
	}
	ids, err := ListCourseIDs(src)
	if err != nil {
		t.Fatalf("列课程码失败: %v", err)
	}
	if len(catalog) != len(ids) {
		t.Fatalf("目录课程数 %d 与课程码数 %d 不符", len(catalog), len(ids))
	}

	for _, course := range catalog {
		if strings.TrimSpace(course.Title) == "" {
			t.Errorf("%s 没有标题", course.ID)
		}
		if len(course.Topics) == 0 {
			t.Errorf("%s 目录里没有专题", course.ID)
		}

		topicCount, questionTotal := Summarize(course.Topics)
		if topicCount != len(course.Topics) {
			t.Errorf("%s 的 topicCount 为 %d，实际专题 %d 个", course.ID, topicCount, len(course.Topics))
		}
		if questionTotal <= 0 {
			t.Errorf("%s 的 questionTotal 为 %d", course.ID, questionTotal)
		}

		repo, err := Load(src, course.ID)
		if err != nil {
			t.Fatalf("加载 %s 题库失败: %v", course.ID, err)
		}
		if got := repo.TitleFor(course.ID); got != course.Title {
			t.Errorf("%s 标题为 %q，题库里是 %q", course.ID, course.Title, got)
		}
		for _, topic := range course.Topics {
			if topic.Total() == 0 {
				t.Errorf("%s/%s 零题量却进了目录", course.ID, topic.Key)
			}
			if topic.Name == "" {
				t.Errorf("%s/%s 没有显示名", course.ID, topic.Key)
			}
			if !repo.HasTopicBank(topic.Key) {
				t.Errorf("%s/%s 在题库里不是题库结构", course.ID, topic.Key)
			}
			if len(repo.Questions(topic.Key, "single")) != topic.Single {
				t.Errorf("%s/%s 单选题量对不上", course.ID, topic.Key)
			}
		}
	}
}

var stampPattern = regexp.MustCompile(`^[0-9]+(\.[0-9]+)?:[0-9]+$`)

// TestStampShape 钉住指纹的文本形状（`mtimeMs:size`）与失效分支。
// 与 Node 的逐字符一致性在 internal/banks 的引擎契约测试里比，那里本来就要跑 Node 出基准。
func TestStampShape(t *testing.T) {
	root := repoRoot(t)
	src := Dir(root)

	for _, id := range []string{"py", "408-al", "ai-cv"} {
		stamp := Stamp(src, id)
		if !stampPattern.MatchString(stamp) {
			t.Errorf("%s 的指纹 %q 不是 mtimeMs:size 的形状", id, stamp)
		}
	}

	if got := Stamp(src, "../access"); got != "" {
		t.Errorf("非法课程码应给空指纹，实际 %q", got)
	}
	if got := Stamp(src, "no-such-course"); got != "" {
		t.Errorf("题库不存在应给空指纹，实际 %q", got)
	}
}

// TestIsTopicBankFiltersNonTopics 验证顶层数组不会被当成专题。
func TestIsTopicBankFiltersNonTopics(t *testing.T) {
	root := repoRoot(t)
	src := Dir(root)

	repo, err := Load(src, "py")
	if err != nil {
		t.Fatalf("加载 py 题库失败: %v", err)
	}
	if repo.HasTopicBank("combined") {
		t.Error("py 的顶层数组 combined 被当成了题库专题")
	}
	if _, ok := repo.Topics["combined"]; ok {
		t.Error("combined 被登记进了专题表")
	}
	if !repo.HasTopicBank(repo.TopicOrder[0]) {
		t.Errorf("%s 应是题库专题", repo.TopicOrder[0])
	}
}
