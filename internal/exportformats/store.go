// Package exportformats 把用户通过「导出格式助手」新建的试卷导出格式落在运行数据目录里。
//
// 内置格式「黄河科技学院」不落盘、只读；自定义格式存在 <TUTTI_DATA_DIR>/export-formats.json。
// 文件由服务端独占写入，写入采用「临时文件 + 重命名」避免半截 JSON 把整份格式表写坏。
package exportformats

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/HHSTU-IST/tutti/internal/exam"
)

// FileVersion 是 export-formats.json 的格式版本。
const FileVersion = 1

// FileName 是数据目录下的文件名。
const FileName = "export-formats.json"

// UserError 是用户可修正的错误（重名、内置格式不可改、记录不存在等），路由按 400 回中文原因；
// 其余错误是磁盘读写或文件损坏，按服务端故障处理。
type UserError struct{ Message string }

func (e *UserError) Error() string { return e.Message }

// Store 是数据目录下 export-formats.json 的读写入口。
type Store struct {
	path string
	mu   sync.Mutex
}

// New 定位数据目录下的 export-formats.json（数据目录不存在时在首次保存时创建）。
func New(dataDir string) *Store {
	return &Store{path: filepath.Join(dataDir, FileName)}
}

// Path 是格式表的落盘路径，启动诊断与测试需要。
func (s *Store) Path() string { return s.path }

type storedFormat struct {
	ID    string          `json:"id"`
	Name  string          `json:"name"`
	Style exam.PrintStyle `json:"style"`
}

type storedFile struct {
	Version int            `json:"version"`
	Formats []storedFormat `json:"formats"`
}

// loadLocked 读取并校验自定义格式表；调用方必须持有 s.mu。
func (s *Store) loadLocked() ([]storedFormat, error) {
	raw, err := os.ReadFile(s.path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return []storedFormat{}, nil
		}
		return nil, fmt.Errorf("读取导出格式文件失败: %w", err)
	}
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" {
		return []storedFormat{}, nil
	}

	var file storedFile
	if err := json.Unmarshal(raw, &file); err != nil {
		return nil, fmt.Errorf("导出格式文件不是合法 JSON: %w", err)
	}

	// 手工改坏的单条记录跳过即可，不让一条坏样式把内置格式和其余自定义格式一起拖没。
	valid := make([]storedFormat, 0, len(file.Formats))
	seen := map[string]bool{}
	for _, item := range file.Formats {
		id := strings.TrimSpace(item.ID)
		if id == "" || id == exam.BuiltinFormatID || seen[id] {
			continue
		}
		name, err := exam.NormalizeFormatName(item.Name)
		if err != nil {
			continue
		}
		style, err := exam.NormalizePrintStyle(item.Style)
		if err != nil {
			continue
		}
		seen[id] = true
		valid = append(valid, storedFormat{ID: id, Name: name, Style: style})
	}
	return valid, nil
}

// writeLocked 原子写回自定义格式表；调用方必须持有 s.mu。
func (s *Store) writeLocked(formats []storedFormat) error {
	file := storedFile{Version: FileVersion, Formats: formats}
	if file.Formats == nil {
		file.Formats = []storedFormat{}
	}
	data, err := json.MarshalIndent(file, "", "  ")
	if err != nil {
		return fmt.Errorf("编码导出格式文件失败: %w", err)
	}
	data = append(data, '\n')

	dir := filepath.Dir(s.path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("创建导出格式目录失败: %w", err)
	}

	tmp, err := os.CreateTemp(dir, ".export-formats-*.tmp")
	if err != nil {
		return fmt.Errorf("创建导出格式临时文件失败: %w", err)
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpName)
		}
	}()

	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("写入导出格式临时文件失败: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("关闭导出格式临时文件失败: %w", err)
	}
	_ = os.Chmod(tmpName, 0o644)
	if err := os.Rename(tmpName, s.path); err != nil {
		return fmt.Errorf("替换导出格式文件失败: %w", err)
	}
	cleanup = false
	return nil
}

func customFormat(item storedFormat) exam.Format {
	return exam.Format{ID: item.ID, Name: item.Name, Builtin: false, Style: item.Style}
}

// List 返回全部可选格式：内置「黄河科技学院」在前，自定义格式按保存顺序在后。
func (s *Store) List() ([]exam.Format, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	records, err := s.loadLocked()
	if err != nil {
		return nil, err
	}
	list := make([]exam.Format, 0, len(records)+1)
	list = append(list, exam.BuiltinFormat)
	for _, item := range records {
		list = append(list, customFormat(item))
	}
	return list, nil
}

// Get 按 id 取格式；内置 id、空 id 都落到内置格式。
func (s *Store) Get(id string) (exam.Format, bool, error) {
	id = strings.TrimSpace(id)
	if id == "" || id == exam.BuiltinFormatID {
		return exam.BuiltinFormat, true, nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	records, err := s.loadLocked()
	if err != nil {
		return exam.Format{}, false, err
	}
	for _, item := range records {
		if item.ID == id {
			return customFormat(item), true, nil
		}
	}
	return exam.Format{}, false, nil
}

func newFormatID(existing map[string]bool) (string, error) {
	for attempt := 0; attempt < 8; attempt++ {
		buf := make([]byte, 6)
		if _, err := rand.Read(buf); err != nil {
			return "", fmt.Errorf("生成格式标识失败: %w", err)
		}
		id := "custom-" + hex.EncodeToString(buf)
		if !existing[id] && id != exam.BuiltinFormatID {
			return id, nil
		}
	}
	return "", fmt.Errorf("生成格式标识失败: 随机标识连续冲突")
}

// Save 新建（input.ID 为空）或更新（input.ID 为已有自定义格式）一条格式。
// 保存前重新做一遍名称与样式校验，调用方传什么都不能绕过去。
func (s *Store) Save(input exam.Format) (exam.Format, error) {
	name, err := exam.NormalizeFormatName(input.Name)
	if err != nil {
		return exam.Format{}, &UserError{Message: err.Error()}
	}
	style, err := exam.NormalizePrintStyle(input.Style)
	if err != nil {
		return exam.Format{}, &UserError{Message: err.Error()}
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	records, err := s.loadLocked()
	if err != nil {
		return exam.Format{}, err
	}

	id := strings.TrimSpace(input.ID)
	if id == exam.BuiltinFormatID {
		return exam.Format{}, &UserError{Message: "内置格式「" + exam.BuiltinFormat.Name + "」不能修改，请另存为新格式"}
	}

	existingIndex := -1
	ids := map[string]bool{}
	for index, item := range records {
		ids[item.ID] = true
		if id != "" && item.ID == id {
			existingIndex = index
		}
	}
	if id != "" && existingIndex < 0 {
		return exam.Format{}, &UserError{Message: "格式不存在，可能已被删除，请刷新后重试"}
	}

	if name == exam.BuiltinFormat.Name {
		return exam.Format{}, &UserError{Message: "已存在同名导出格式：" + name}
	}
	for index, item := range records {
		if index != existingIndex && item.Name == name {
			return exam.Format{}, &UserError{Message: "已存在同名导出格式：" + name}
		}
	}

	if existingIndex < 0 {
		id, err = newFormatID(ids)
		if err != nil {
			return exam.Format{}, err
		}
		records = append(records, storedFormat{ID: id, Name: name, Style: style})
	} else {
		records[existingIndex] = storedFormat{ID: id, Name: name, Style: style}
	}

	if err := s.writeLocked(records); err != nil {
		return exam.Format{}, err
	}
	return exam.Format{ID: id, Name: name, Builtin: false, Style: style}, nil
}

// Delete 删除一条自定义格式；内置格式不可删。
func (s *Store) Delete(id string) error {
	id = strings.TrimSpace(id)
	if id == "" {
		return &UserError{Message: "缺少格式标识"}
	}
	if id == exam.BuiltinFormatID {
		return &UserError{Message: "内置格式「" + exam.BuiltinFormat.Name + "」不能删除"}
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	records, err := s.loadLocked()
	if err != nil {
		return err
	}
	kept := make([]storedFormat, 0, len(records))
	found := false
	for _, item := range records {
		if item.ID == id {
			found = true
			continue
		}
		kept = append(kept, item)
	}
	if !found {
		return &UserError{Message: "格式不存在或已被删除"}
	}
	return s.writeLocked(kept)
}
