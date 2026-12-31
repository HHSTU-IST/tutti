// Package envflag 是 web/env-flag.ts 的对应实现：环境变量布尔开关的统一解析。
//
// 三态而不是布尔：默认值与「给了但看不懂」的告警由调用方决定（登录限流默认关、
// 免登录默认跟随运行形态），把兜底混进解析器就没法在两处保持各自的默认。
package envflag

import (
	"strings"

	"github.com/HHSTU-IST/tutti/internal/jsstr"
)

// Parse 返回 (取值, 是否认识)。认识与否对应 JS 侧的 true/false 与 null。
// 大小写不敏感，先去 JS 语义的空白（全角空格、不换行空格也算）。
func Parse(raw string) (value bool, known bool) {
	switch jsstr.Trim(strings.ToLower(raw)) {
	case "1", "true", "yes", "on":
		return true, true
	case "0", "false", "no", "off", "":
		return false, true
	default:
		return false, false
	}
}
