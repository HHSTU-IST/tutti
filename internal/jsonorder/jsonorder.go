// Package jsonorder 按文件里的书写顺序读出 JSON 对象的键。
//
// Go 的 map 不保证遍历顺序，而 Node 侧 Object.keys / Object.entries 就是插入序：
// 题库专题顺序（_config.topicOrder 缺失时退回键序）、examif 记录的匹配顺序、
// 以及试卷模板占位符的填充顺序都建立在这个顺序上。逐字节比对两侧卷面时，
// 顺序本身就是产物内容的一部分，所以这些地方不能用 map 解码。
package jsonorder

import (
	"bytes"
	"encoding/json"
	"fmt"
)

// Member 是对象里的一对键值，Raw 保留原始 JSON 文本，由调用方决定何时再解码。
type Member struct {
	Key string
	Raw json.RawMessage
}

// Members 是按键序排列的成员列表。
type Members []Member

// Object 解析一个 JSON 对象，返回按键序排列的成员列表。
func Object(text []byte) (Members, error) {
	dec := json.NewDecoder(bytes.NewReader(text))

	tok, err := dec.Token()
	if err != nil {
		return nil, fmt.Errorf("读取 JSON 对象失败: %w", err)
	}
	if delim, ok := tok.(json.Delim); !ok || delim != '{' {
		return nil, fmt.Errorf("期望 JSON 对象，实际读到的不是左花括号")
	}

	members := Members{}
	for dec.More() {
		keyTok, err := dec.Token()
		if err != nil {
			return nil, fmt.Errorf("读取键失败: %w", err)
		}
		key, ok := keyTok.(string)
		if !ok {
			return nil, fmt.Errorf("键不是字符串: %v", keyTok)
		}

		var raw json.RawMessage
		if err := dec.Decode(&raw); err != nil {
			return nil, fmt.Errorf("读取键 %q 的值失败: %w", key, err)
		}
		members = append(members, Member{Key: key, Raw: raw})
	}

	if _, err := dec.Token(); err != nil {
		return nil, fmt.Errorf("JSON 对象未正常结束: %w", err)
	}
	return members, nil
}

// Value 按键取值；键不存在时返回 nil。
func (members Members) Value(key string) json.RawMessage {
	for _, member := range members {
		if member.Key == key {
			return member.Raw
		}
	}
	return nil
}

// Keys 返回键序列表。
func (members Members) Keys() []string {
	keys := make([]string, 0, len(members))
	for _, member := range members {
		keys = append(keys, member.Key)
	}
	return keys
}
