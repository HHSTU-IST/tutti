package banks

import (
	"encoding/json"
	"github.com/HHSTU-IST/tutti/internal/bank"
	"os"
	"path/filepath"
	"testing"

	"github.com/HHSTU-IST/tutti/internal/engine"
	"github.com/HHSTU-IST/tutti/internal/golden"
	"github.com/HHSTU-IST/tutti/internal/jsjson"
	"github.com/HHSTU-IST/tutti/internal/jsrand"
)

// 引擎契约：web/banks.ts + services/quiz-engine.ts 在真实题库上的每一个产物，Go 侧必须逐字节复现。
//
// 这些 JSON 文本就是接口响应体的字节，所以比对到字节是必须的口径，而不是「差不多就行」。
// 夹具由 scripts/engine-golden.ts 现跑生成、不入库（理由见 internal/exam/contract_test.go），
// 连输入也一起导（sections / submit / resolve-input / topic-quiz-input / broken-orders），
// Go 侧只照输入跑自己的实现，绝不把样本表在两边各写一遍——否则比对只证明了抄得齐。
//
// 「服务端经过的引擎行为」这一范围由夹具自己界定：buildPracticeQueue、formatExplain、
// dedupeWrongQuestions、upsertWrongQuestion 只有小程序端在用，不移植也不比对。

// sectionSpec 对应夹具里的一条 SECTIONS：段名、题量、题型。
type sectionSpec struct {
	Key   string   `json:"key"`
	Count int      `json:"count"`
	Types []string `json:"types"`
}

// manifestEntry 对应夹具的 manifest.json 一条：该段实际写出了哪些文件。
// 比对完拿它反向清点——列了却没比的文件说明 Go 侧漏了一条链路。
type manifestEntry struct {
	CourseID string   `json:"courseId"`
	Key      string   `json:"key"`
	Items    int      `json:"items"`
	Files    []string `json:"files"`
}

// quizReference 是夹具里 reference 产物的形状，也是几个损坏变体的输入。
//
// 只按名字取字段，所以重序列化时键序与 Node 不同不影响 restoreQuiz 的结果；
// 头字段留 JSON 原文：restoreQuiz 对它们是「原样回显、假值才兜底」，磁盘上什么类型响应里就什么类型。
type quizReference struct {
	CourseID json.RawMessage   `json:"courseId"`
	TopicKey json.RawMessage   `json:"topicKey"`
	Kind     json.RawMessage   `json:"kind"`
	Stamps   map[string]string `json:"stamps"`
	Items    []json.RawMessage `json:"items"`
}

// referenceItem 是引用里的一道题定位。
type referenceItem struct {
	CourseID    json.RawMessage `json:"courseId"`
	QID         json.RawMessage `json:"qid"`
	OptionOrder json.RawMessage `json:"optionOrder"`
}

func contractService(t *testing.T, root string) *Service {
	t.Helper()

	service, err := New(bank.Dir(root))
	if err != nil {
		t.Fatalf("建立题库服务失败: %v", err)
	}
	// 与夹具同一确定性前提：Node 侧把 Math.random 钉成 0，Go 侧用 jsrand.ZeroRand。
	service.Rand = jsrand.ZeroRand
	return service
}

func readFixture(t *testing.T, dir, name string, dst any) {
	t.Helper()

	if err := json.Unmarshal([]byte(golden.Read(t, filepath.Join(dir, name))), dst); err != nil {
		t.Fatalf("夹具 %s 解析失败: %v", name, err)
	}
}

func fixtureExists(dir, name string) bool {
	_, err := os.Stat(filepath.Join(dir, name))
	return err == nil
}

// restoreAs 复原并直接编成响应体文本，对应 Node 侧 `restoreQuiz(x) || null`。
func restoreAs(service *Service, raw json.RawMessage) string {
	quiz, ok := service.Restore(raw)
	if !ok {
		return "null"
	}
	return jsjson.Encode(quiz.RestoredJSON())
}

// rebuildReference 按夹具的做法改一份引用：items 由调用方给（可注入坏顺序），stamps 传 nil 表示整个键删掉。
func rebuildReference(t *testing.T, ref quizReference, items *jsjson.Arr, stamps map[string]string) json.RawMessage {
	t.Helper()

	obj := jsjson.NewObj().
		Set("courseId", rawOrNil(ref.CourseID)).
		Set("topicKey", rawOrNil(ref.TopicKey)).
		Set("kind", rawOrNil(ref.Kind))

	if stamps != nil {
		node := jsjson.NewObj()
		for courseID, stamp := range stamps {
			node.SetString(courseID, stamp)
		}
		obj.Set("stamps", node)
	}

	return json.RawMessage(jsjson.Encode(obj.Set("items", items)))
}

// refItems 重建 items 数组；override 非 nil 时把每道题的 optionOrder 换成它，
// 对应夹具里的 `Object.assign(item, {optionOrder: order})`。
func refItems(t *testing.T, ref quizReference, override json.RawMessage) *jsjson.Arr {
	t.Helper()

	items := jsjson.NewArr()
	for _, raw := range ref.Items {
		var item referenceItem
		if err := json.Unmarshal(raw, &item); err != nil {
			t.Fatalf("夹具里的题目定位解析不了: %v", err)
		}
		order := item.OptionOrder
		if override != nil {
			order = override
		}
		items.Push(jsjson.NewObj().
			Set("courseId", rawOrNil(item.CourseID)).
			Set("qid", rawOrNil(item.QID)).
			Set("optionOrder", rawOrMissing(order)))
	}
	return items
}

func rawOrNil(raw json.RawMessage) jsjson.Node {
	if len(raw) == 0 {
		return jsjson.Nil{}
	}
	return jsjson.Raw(raw)
}

func rawOrMissing(raw json.RawMessage) jsjson.Node {
	if len(raw) == 0 {
		return jsjson.Missing{}
	}
	return jsjson.Raw(raw)
}

// TestQuizOutputsByteIdenticalToNode 比每一段练习的七份产物：组卷、下发、判分、引用、复原，
// 以及三种坏引用（乱序、指纹过期、没指纹）。
func TestQuizOutputsByteIdenticalToNode(t *testing.T) {
	root := golden.Repo(t)
	dir := golden.Fixture(t, "scripts/engine-golden.ts")
	service := contractService(t, root)

	covered := map[string]bool{}
	mark := func(names ...string) {
		for _, name := range names {
			covered[name] = true
		}
	}

	var courseIDs []string
	readFixture(t, dir, "course-ids.json", &courseIDs)
	var sections []sectionSpec
	readFixture(t, dir, "sections.json", &sections)
	var brokenOrders []json.RawMessage
	readFixture(t, dir, "broken-orders.json", &brokenOrders)
	mark("course-ids.json", "sections.json", "broken-orders.json")

	golden.MustFile(t, dir, "catalog.json", service.CatalogJSON())
	mark("catalog.json")

	for _, courseID := range courseIDs {
		if service.Course(courseID) == nil {
			t.Errorf("夹具登记的课程 %s 在 Go 侧目录里不存在", courseID)
			continue
		}

		t.Run(courseID, func(t *testing.T) {
			for _, section := range sections {
				t.Run(section.Key, func(t *testing.T) {
					mark(compareSection(t, dir, service, courseID, section, brokenOrders)...)
				})
			}
			mark(compareResolve(t, dir, service, courseID)...)
			mark(compareTopicQuiz(t, dir, service, courseID)...)
		})
	}

	mark(compareEngineSurface(t, dir)...)
	assertFixtureFullyCompared(t, dir, covered)
}

// compareSection 跑一段练习的全部链路，返回比过（或读过）的文件名。
func compareSection(t *testing.T, dir string, service *Service, courseID string, section sectionSpec, brokenOrders []json.RawMessage) []string {
	prefix := courseID + "-" + section.Key
	names := []string{prefix + ".quiz.json"}

	quiz, err := service.CreateQuiz(courseID, AllTopics, section.Count, section.Types)
	if err != nil {
		t.Fatalf("%s 组卷失败: %v", prefix, err)
	}

	// 夹具对「组不出题」的段直接跳过（py 没有解答题），Go 侧必须同样组不出，
	// 否则就是两边对题库的认知分叉了。
	if !fixtureExists(dir, prefix+".quiz.json") {
		if quiz != nil && len(quiz.Items) > 0 {
			t.Errorf("%s: 夹具里没有产物（Node 组不出这段），Go 却出了 %d 道题", prefix, len(quiz.Items))
		}
		return names
	}
	if quiz == nil || len(quiz.Items) == 0 {
		t.Fatalf("%s: 夹具里有产物，Go 却一道题都没组出来", prefix)
	}

	golden.MustFile(t, dir, prefix+".quiz.json", jsjson.Encode(quiz.JSON()))
	names = append(names, prefix+".client.json")
	golden.MustFile(t, dir, prefix+".client.json", jsjson.Encode(ClientJSONList(quiz.Items)))

	var submits [][]any
	readFixture(t, dir, prefix+".submit.json", &submits)
	if len(submits) != len(quiz.Items) {
		t.Fatalf("%s: 提交样本 %d 组，Go 侧却有 %d 道题", prefix, len(submits), len(quiz.Items))
	}
	names = append(names, prefix+".submit.json", prefix+".grade.json")
	grades := jsjson.NewArr()
	for index, item := range quiz.Items {
		row := jsjson.NewArr()
		for _, submitted := range submits[index] {
			row.Push(GradeAnswer(item, submitted).JSON())
		}
		grades.Push(row)
	}
	golden.MustFile(t, dir, prefix+".grade.json", jsjson.Encode(grades))

	reference := service.Reference(quiz)
	if reference == nil {
		t.Fatalf("%s: Go 侧削不出引用", prefix)
	}
	referenceText := jsjson.Encode(reference)
	golden.MustFile(t, dir, prefix+".reference.json", referenceText)
	names = append(names, prefix+".reference.json")

	// 指纹单独比一次：不一致时希望报「指纹」，而不是让人去 JSON 里找那串浮点数。
	var ref quizReference
	readFixture(t, dir, prefix+".reference.json", &ref)
	for id, stamp := range ref.Stamps {
		if got := service.Stamp(id); got != stamp {
			t.Errorf("%s: 题库指纹不同，课程 %s，Go %q，Node %q", prefix, id, got, stamp)
		}
	}

	names = append(names, prefix+".restored.json")
	golden.Must(t, prefix+".restored.json",
		golden.Read(t, filepath.Join(dir, prefix+".restored.json")),
		restoreAs(service, rebuildReference(t, ref, refItems(t, ref, nil), ref.Stamps)))

	names = append(names, prefix+".broken-order.json")
	broken := jsjson.NewArr()
	for _, order := range brokenOrders {
		broken.Push(jsjson.Raw(restoreAs(service, rebuildReference(t, ref, refItems(t, ref, order), ref.Stamps))))
	}
	golden.MustFile(t, dir, prefix+".broken-order.json", jsjson.Encode(broken))

	// 指纹过期与没指纹：磁盘上最常见两种坏引用，必须复原成 null 而不是错判。
	staleStamps := map[string]string{}
	for id := range ref.Stamps {
		staleStamps[id] = "0:0"
	}
	items := refItems(t, ref, nil)
	names = append(names, prefix+".stale.json", prefix+".nostamp.json")
	golden.Must(t, prefix+".stale.json", golden.Read(t, filepath.Join(dir, prefix+".stale.json")),
		restoreAs(service, rebuildReference(t, ref, items, staleStamps)))
	golden.Must(t, prefix+".nostamp.json", golden.Read(t, filepath.Join(dir, prefix+".nostamp.json")),
		restoreAs(service, rebuildReference(t, ref, items, nil)))

	return names
}

// compareResolve 比逐 qid 复原：合法与畸形的 qid 都来自夹具，包括 null 与越界下标。
func compareResolve(t *testing.T, dir string, service *Service, courseID string) []string {
	name := courseID + ".resolve-input.json"
	output := courseID + ".resolve.json"

	var qids []any
	readFixture(t, dir, name, &qids)

	results := jsjson.NewArr()
	for _, qid := range qids {
		item, err := service.ResolveQid(courseID, qid)
		if err != nil {
			t.Fatalf("复原 %v 失败: %v", qid, err)
		}
		if item == nil {
			results.Push(jsjson.Nil{})
			continue
		}
		results.Push(item.JSON())
	}

	golden.MustFile(t, dir, output, jsjson.Encode(results))
	return []string{name, output}
}

// compareTopicQuiz 比「限定题型 + 单专题」的入口：专题子集与题量都取自夹具输入。
func compareTopicQuiz(t *testing.T, dir string, service *Service, courseID string) []string {
	inputName := courseID + ".topic-quiz-input.json"
	outputName := courseID + ".topic-quiz.json"

	var spec struct {
		Topics []string `json:"topics"`
		Count  int      `json:"count"`
		Types  []string `json:"types"`
	}
	readFixture(t, dir, inputName, &spec)

	quizzes := jsjson.NewArr()
	for _, topicKey := range spec.Topics {
		quiz, err := service.CreateQuiz(courseID, topicKey, spec.Count, spec.Types)
		if err != nil {
			t.Fatalf("专题 %s 组卷失败: %v", topicKey, err)
		}
		if quiz == nil {
			quizzes.Push(jsjson.Nil{})
			continue
		}
		quizzes.Push(quiz.JSON())
	}

	golden.MustFile(t, dir, outputName, jsjson.Encode(quizzes))
	return []string{inputName, outputName}
}

// compareEngineSurface 比 quiz-engine 里服务端还会用到的两个纯函数：
// 自评口令判定（路由挡非法取值用）与选项打乱的下标退化（钉住 jsrand.Shuffle 与 JS 同构）。
func compareEngineSurface(t *testing.T, dir string) []string {
	name := "engine-surface.json"

	var surface struct {
		EssayMarkValues []json.RawMessage `json:"essayMarkValues"`
		EssayMarks      []bool            `json:"essayMarks"`
		ShuffleSizes    []int             `json:"shuffleSizes"`
		Shuffled        [][]int           `json:"shuffled"`
	}
	readFixture(t, dir, name, &surface)

	if len(surface.EssayMarkValues) != len(surface.EssayMarks) {
		t.Fatalf("%s: 自评口令样本与判定结果数量对不上", name)
	}
	for index, raw := range surface.EssayMarkValues {
		var value any
		if err := json.Unmarshal(raw, &value); err != nil {
			t.Fatalf("%s: 样本 %s 解析失败: %v", name, raw, err)
		}
		if got := engine.IsEssaySelfMark(value); got != surface.EssayMarks[index] {
			t.Errorf("%s: isEssaySelfMark(%s) Go %v，Node %v", name, raw, got, surface.EssayMarks[index])
		}
	}

	if len(surface.ShuffleSizes) != len(surface.Shuffled) {
		t.Fatalf("%s: 打乱样本与结果数量对不上", name)
	}
	for index, size := range surface.ShuffleSizes {
		list := make([]int, size)
		for i := range list {
			list[i] = i
		}
		got := jsrand.Shuffle(list, jsrand.ZeroRand)
		want := surface.Shuffled[index]
		if len(got) != len(want) {
			t.Errorf("%s: shuffle(%d) 长度不同，Go %d，Node %d", name, size, len(got), len(want))
			continue
		}
		for i := range got {
			if got[i] != want[i] {
				t.Errorf("%s: shuffle(%d) 第 %d 位不同，Go %d，Node %d", name, size, i, got[i], want[i])
				break
			}
		}
	}

	return []string{name}
}

// assertFixtureFullyCompared 清点夹具目录：每个文件要么比过、要么是 Go 不产的清单元数据。
// 夹具以后多导一类产物，这里会立刻红，而不是悄悄少比对一条链路。
func assertFixtureFullyCompared(t *testing.T, dir string, covered map[string]bool) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("清点夹具目录失败: %v", err)
	}

	onDisk := map[string]bool{}
	for _, entry := range entries {
		name := entry.Name()
		if entry.IsDir() || filepath.Ext(name) != ".json" {
			continue
		}
		onDisk[name] = true
		if name == "manifest.json" {
			continue
		}
		if !covered[name] {
			t.Errorf("夹具产物 %s 没进比对，Go 侧漏了这条链路", name)
		}
	}

	var manifest []manifestEntry
	readFixture(t, dir, "manifest.json", &manifest)
	for _, entry := range manifest {
		for _, name := range entry.Files {
			if !onDisk[name] {
				t.Errorf("清单说写了 %s，夹具目录里却没有", name)
			}
		}
	}
	if len(manifest) == 0 {
		t.Error("夹具清单为空，比对没有覆盖任何一段练习")
	}
}

// TestContractDetectsADifferentRandomSource 反向证据：随机源一换，Go 的组卷产物就必须与夹具不同。
// 万一哪天比对变成走过场（误读夹具文本、或题目压根没用到随机），这条会红。
func TestContractDetectsADifferentRandomSource(t *testing.T) {
	root := golden.Repo(t)
	dir := golden.Fixture(t, "scripts/engine-golden.ts", "py")
	service := contractService(t, root)
	service.Rand = func() float64 { return 0.5 }

	var courseIDs []string
	readFixture(t, dir, "course-ids.json", &courseIDs)
	var sections []sectionSpec
	readFixture(t, dir, "sections.json", &sections)

	differed := 0
	total := 0
	for _, courseID := range courseIDs {
		for _, section := range sections {
			name := courseID + "-" + section.Key + ".quiz.json"
			if !fixtureExists(dir, name) {
				continue
			}
			quiz, err := service.CreateQuiz(courseID, AllTopics, section.Count, section.Types)
			if err != nil || quiz == nil || len(quiz.Items) == 0 {
				t.Fatalf("%s: 换成 0.5 的随机源反而组不出题: %v", name, err)
			}
			total++
			if jsjson.Encode(quiz.JSON()) != golden.Read(t, filepath.Join(dir, name)) {
				differed++
			}
		}
	}

	if total == 0 {
		t.Fatal("夹具里一个 quiz 文件都没有，反向证据无从谈起")
	}
	if differed == 0 {
		t.Errorf("随机源换成 0.5 后产物仍与夹具完全一致（%d 段），说明选项打乱与抽题没真正进入比对", total)
	}
	t.Logf("随机源改为 0.5 后 %d/%d 段产物发生变化，抽题与选项顺序确实在口径之内", differed, total)
}
