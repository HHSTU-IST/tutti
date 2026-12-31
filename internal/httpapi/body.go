package httpapi

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"

	"github.com/HHSTU-IST/tutti/internal/jsjson"
	"github.com/HHSTU-IST/tutti/internal/jsonorder"
)

// requestBody 是一份已确认可解析的请求体。
//
// 只保留对象形态的字段（按键序），其余形态按「取不到任何字段」处理：Node 侧 `null.foo` 会抛
// TypeError，最终也只是 400，而数组/标量形态在错题本导入那条路上是真用得着的，
// 所以 isArray 与原文一起留着。
type requestBody struct {
	fields   jsonorder.Members
	raw      json.RawMessage
	isArray  bool
	isObject bool
}

func emptyBody() *requestBody {
	return &requestBody{isObject: true, raw: json.RawMessage("{}")}
}

// parseRequestBody 校验 JSON 合法性并抽出对象字段。非法 JSON 由调用方按「请求体不是合法 JSON」回 400。
func parseRequestBody(data []byte) (*requestBody, error) {
	if !json.Valid(data) {
		return nil, fmt.Errorf("不是合法 JSON")
	}

	body := &requestBody{raw: append(json.RawMessage(nil), data...)}
	trimmed := strings.TrimSpace(string(data))
	body.isArray = strings.HasPrefix(trimmed, "[")
	if !strings.HasPrefix(trimmed, "{") {
		return body, nil
	}
	members, err := jsonorder.Object(data)
	if err != nil {
		return body, nil
	}
	body.fields = members
	body.isObject = true
	return body, nil
}

// get 取一个字段原文；请求体不是对象、或没有这个键时返回 nil（等价于 JS 的 undefined）。
func (b *requestBody) get(key string) json.RawMessage {
	if b == nil {
		return nil
	}
	return b.fields.Value(key)
}

// text 对应 `String(body.key || "")`。
func (b *requestBody) text(key string) string { return jsjson.TextRaw(b.get(key)) }

// value 把一个字段按 JS 的值形态解出来，交给判题与自评这类要原样比对的入口。
func (b *requestBody) value(key string) any {
	raw := b.get(key)
	if len(raw) == 0 {
		return nil
	}
	var value any
	if err := json.Unmarshal(raw, &value); err != nil {
		return nil
	}
	return value
}

// asMap 把请求体摊成 examexport 要的字段表，并覆盖其中一个键。
// 对应 Node 的 `{ ...body, courseCode }`：课程码一律以服务端算出来的为准。
func (b *requestBody) asMap(overrideKey string, overrideValue string) map[string]json.RawMessage {
	fields := map[string]json.RawMessage{}
	for _, member := range b.fields {
		fields[member.Key] = member.Raw
	}
	if overrideKey != "" {
		fields[overrideKey] = json.RawMessage(jsjson.Encode(jsjson.Str(overrideValue)))
	}
	return fields
}

// entries 对应错题本导入里的「body 本身是数组就取 body，否则取 body.entries」。
func (b *requestBody) entries() json.RawMessage {
	if b.isArray {
		return b.raw
	}
	return b.get("entries")
}

// fprintfLine 是给 StreamLogger 用的最简成行输出。
func fprintfLine(out *os.File, format string, args ...any) {
	if len(args) == 0 {
		fmt.Fprintln(out, format)
		return
	}
	fmt.Fprintf(out, format+"\n", args...)
}
