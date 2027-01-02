package exportformats

import (
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"

	"github.com/HHSTU-IST/tutti/internal/exam"
)

func mustSave(t *testing.T, store *Store, format exam.Format) exam.Format {
	t.Helper()
	saved, err := store.Save(format)
	if err != nil {
		t.Fatalf("保存格式失败: %v", err)
	}
	return saved
}

func expectUserError(t *testing.T, err error, fragment string) {
	t.Helper()
	if err == nil {
		t.Fatalf("应返回用户错误（含 %q），却成功了", fragment)
	}
	var userErr *UserError
	if !errors.As(err, &userErr) {
		t.Fatalf("应为 UserError，得到 %T: %v", err, err)
	}
	if fragment != "" && !strings.Contains(userErr.Message, fragment) {
		t.Fatalf("错误应含 %q，得到 %q", fragment, userErr.Message)
	}
}

func TestStoreBuiltinAndCustomLifecycle(t *testing.T) {
	dir := t.TempDir()
	store := New(dir)

	list, err := store.List()
	if err != nil {
		t.Fatalf("初始列表失败: %v", err)
	}
	if len(list) != 1 || list[0].ID != exam.BuiltinFormatID || list[0].Name != "黄河科技学院" || !list[0].Builtin {
		t.Fatalf("初始应只有内置「黄河科技学院」: %+v", list)
	}

	style := exam.DefaultPrintStyle
	style.TitleSizePT = 20
	style.PageSize = "A4"
	style.TitleFont = "simhei"
	saved := mustSave(t, store, exam.Format{Name: "  新版期末格式  ", Style: style})
	if saved.ID == "" || !strings.HasPrefix(saved.ID, "custom-") {
		t.Fatalf("新格式 id 形态不对: %q", saved.ID)
	}
	if saved.Name != "新版期末格式" || saved.Builtin {
		t.Fatalf("保存结果不对: %+v", saved)
	}
	if saved.Style.TitleSizePT != 20 || saved.Style.PageSize != "A4" {
		t.Fatalf("样式未按输入保存: %+v", saved.Style)
	}

	// 换一个 Store 实例读取，验证真正落盘（模拟重启）。
	reopened := New(dir)
	got, ok, err := reopened.Get(saved.ID)
	if err != nil || !ok {
		t.Fatalf("重开后找不到格式: ok=%v err=%v", ok, err)
	}
	if got.Name != "新版期末格式" || got.Style.TitleFont != "simhei" || got.Builtin {
		t.Fatalf("重读结果不对: %+v", got)
	}
	if _, err := os.Stat(store.Path()); err != nil {
		t.Fatalf("格式文件未落盘: %v", err)
	}

	// 更新已有自定义格式：id 不变，名称与样式更新。
	style.BodySizePT = 14
	updated := mustSave(t, reopened, exam.Format{ID: saved.ID, Name: "新版期末格式（修订）", Style: style})
	if updated.ID != saved.ID || updated.Style.BodySizePT != 14 {
		t.Fatalf("更新结果不对: %+v", updated)
	}

	list, _ = reopened.List()
	if len(list) != 2 || list[0].ID != exam.BuiltinFormatID || list[1].ID != saved.ID {
		t.Fatalf("列表顺序或数量不对: %+v", list)
	}

	// 删除自定义格式后回到只有内置格式。
	if err := reopened.Delete(saved.ID); err != nil {
		t.Fatalf("删除失败: %v", err)
	}
	if _, ok, _ := reopened.Get(saved.ID); ok {
		t.Fatal("删除后仍能取到格式")
	}
	list, _ = reopened.List()
	if len(list) != 1 {
		t.Fatalf("删除后应只剩内置格式，得到 %d 条", len(list))
	}
}

func TestStoreRejectsInvalidAndProtectedFormats(t *testing.T) {
	dir := t.TempDir()
	store := New(dir)

	_, err := store.Save(exam.Format{ID: exam.BuiltinFormatID, Name: "改名", Style: exam.DefaultPrintStyle})
	expectUserError(t, err, "内置格式")

	_, err = store.Save(exam.Format{Name: "黄河科技学院", Style: exam.DefaultPrintStyle})
	expectUserError(t, err, "同名")

	_, err = store.Save(exam.Format{Name: "  ", Style: exam.DefaultPrintStyle})
	expectUserError(t, err, "格式名称不能为空")

	badStyle := exam.DefaultPrintStyle
	badStyle.LineHeight = 9
	_, err = store.Save(exam.Format{Name: "坏样式", Style: badStyle})
	expectUserError(t, err, "行间距")

	_, err = store.Save(exam.Format{ID: "custom-not-found", Name: "不存在", Style: exam.DefaultPrintStyle})
	expectUserError(t, err, "格式不存在")

	saved := mustSave(t, store, exam.Format{Name: "格式甲", Style: exam.DefaultPrintStyle})
	_, err = store.Save(exam.Format{Name: "格式甲", Style: exam.DefaultPrintStyle})
	expectUserError(t, err, "同名")

	expectUserError(t, store.Delete(exam.BuiltinFormatID), "内置格式")
	expectUserError(t, store.Delete(""), "缺少格式标识")
	expectUserError(t, store.Delete("custom-missing"), "格式不存在")

	// 内置格式不可改也不可删：数据文件仍不含内置格式。
	raw, err := os.ReadFile(store.Path())
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(raw), exam.BuiltinFormatID) || !strings.Contains(string(raw), saved.ID) {
		t.Fatalf("落盘内容不应包含内置格式记录:\n%s", raw)
	}
}

func TestStoreSkipsCorruptEntriesAndReportsBadJSON(t *testing.T) {
	dir := t.TempDir()
	store := New(dir)

	badFile := `{"version":1,"formats":[{"id":"custom-ok","name":"可用格式","style":` + defaultStyleJSON(t) + `},{"id":"custom-bad","name":"坏格式","style":{"pageSize":"B5"}}]}`
	if err := os.WriteFile(store.Path(), []byte(badFile), 0o644); err != nil {
		t.Fatal(err)
	}
	list, err := store.List()
	if err != nil {
		t.Fatalf("坏条目不应拖垮整个列表: %v", err)
	}
	if len(list) != 2 || list[1].Name != "可用格式" {
		t.Fatalf("应保留可用自定义格式并跳过坏条目: %+v", list)
	}

	if err := os.WriteFile(store.Path(), []byte(`{not json`), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := store.List(); err == nil {
		t.Fatal("损坏的 JSON 应返回服务端错误")
	}
}

func defaultStyleJSON(t *testing.T) string {
	t.Helper()
	raw, err := json.Marshal(exam.DefaultPrintStyle)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}
