package httpapi

import (
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"strconv"
	"strings"

	"github.com/HHSTU-IST/tutti/internal/jsjson"
	"github.com/HHSTU-IST/tutti/internal/jsstr"
)

// 静态路由只认这几样。题库图片走 /images/ 另一条分支，因为它的文件名来自题目正文的 markdown。
var mimeTypes = map[string]string{
	".html": "text/html; charset=utf-8",
	".js":   "text/javascript; charset=utf-8",
	".css":  "text/css; charset=utf-8",
	".png":  "image/png",
	".jpg":  "image/jpeg",
}

// securityHeaders 是每条响应都要挂上的那几道锁，顺序照 web/server.ts。
// CSP 不含 unsafe-inline：前端把脚本与样式都放在独立文件里，这条是硬约束不是巧合。
var securityHeaders = [][2]string{
	{"Content-Security-Policy", strings.Join([]string{
		"default-src 'self'",
		"script-src 'self'",
		"style-src 'self'",
		"img-src 'self' data:",
		"font-src 'self'",
		"connect-src 'self'",
		"form-action 'self'",
		"base-uri 'self'",
		"object-src 'none'",
		"frame-ancestors 'none'",
	}, "; ")},
	// X-Frame-Options 是给不实现 frame-ancestors 的老浏览器的兜底，与 CSP 并存不冲突。
	{"X-Frame-Options", "DENY"},
	{"X-Content-Type-Options", "nosniff"},
	{"Referrer-Policy", "same-origin"},
	// 网页版用不到这些设备能力，直接对三方上下文关掉。
	{"Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()"},
}

func applySecurityHeaders(w http.ResponseWriter) {
	header := w.Header()
	for _, item := range securityHeaders {
		// 已显式写过的不覆盖，留出按路由收紧/放宽的余地（与 Node 的 hasHeader 判断同一条）。
		if _, written := header[http.CanonicalHeaderKey(item[0])]; !written {
			header.Set(item[0], item[1])
		}
	}
}

// sendJSON 把响应体按 JSON.stringify 的字节写出去：键序由 jsjson 的有序构造器保证。
func sendJSON(w http.ResponseWriter, status int, payload jsjson.Node) {
	body := jsjson.Encode(payload)
	header := w.Header()
	header.Set("Content-Type", "application/json; charset=utf-8")
	header.Set("Content-Length", strconv.Itoa(len(body)))
	header.Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	writeMaybeBody(w, status, []byte(body))
}

// writeMaybeBody 只为 HEAD 存在：Go 会自己丢掉 HEAD 的实体，Node 也一样，
// 这里显式不写是为了让 Content-Length 与实际字节的关系留在我们手里。
func writeMaybeBody(w http.ResponseWriter, status int, body []byte) {
	if status == http.StatusNotModified {
		return
	}
	_, _ = w.Write(body)
}

func sendText(w http.ResponseWriter, status int, contentType string, body string) {
	header := w.Header()
	header.Set("Content-Type", contentType)
	header.Set("Content-Length", strconv.Itoa(len(body)))
	w.WriteHeader(status)
	writeMaybeBody(w, status, []byte(body))
}

// userError 是「客户端改输入就能修」的那类错误：handler 自己抛中文 message，
// 路由按 status 原样回给浏览器。400/403/404 都走它。
type userError struct {
	status  int
	message string
}

func (e *userError) Error() string { return e.message }

func badRequest(message string) error { return &userError{status: 400, message: message} }
func forbidden(message string) error  { return &userError{status: 403, message: message} }
func notFoundError(message string) error {
	return &userError{status: 404, message: message}
}

// fault 是服务端自己的故障：磁盘不可写、题库读不出、配置坏了。
// 它的 message 常带部署机绝对路径，绝不进响应体，只进日志。
type fault struct{ err error }

func (e *fault) Error() string { return e.err.Error() }
func (e *fault) Unwrap() error { return e.err }

func asFault(err error) error {
	if err == nil {
		return nil
	}
	if _, ok := err.(*userError); ok {
		return err
	}
	if _, ok := err.(*fault); ok {
		return err
	}
	return &fault{err: err}
}

// transportError 对应带 code 的两类传输错误（REQ_BODY_TIMEOUT / PAYLOAD_TOO_LARGE）：
// 它们由 readJsonBody 抛出、走同一道出口，message 是给用户看的中文，可以外发。
type transportError struct {
	status  int
	message string
}

func (e *transportError) Error() string { return e.message }

var (
	errBodyTimeout  = &transportError{status: 408, message: "请求体读取超时"}
	errBodyTooLarge = &transportError{status: 400, message: "请求体过大"}
	errBadJSON      = &transportError{status: 400, message: "请求体不是合法 JSON"}
)

// classify 把异常分成「用户能修的」和「服务端自己的故障」两类。
//
// 修复前两类都走 `status || 400` + 原样回显 message，于是数据目录被占成一个普通文件时，
// 浏览器收到 400 + "EEXIST: file already exists, mkdir 'C:\Users\…'"——用户以为是自己的
// 操作不对、反复重试，还白拿到了绝对路径与系统错误码。
func (s *Server) classify(err error) (int, jsjson.Node) {
	switch typed := err.(type) {
	case nil:
		return 400, errorPayload("请求无法处理")
	case *userError:
		return typed.status, errorPayload(typed.message)
	case *transportError:
		return typed.status, errorPayload(typed.message)
	case *fault:
		s.errorf("服务端读写失败：%v", typed.err)
		return 500, errorPayload("服务端处理该请求时出错，原因已写入服务日志。")
	default:
		return 400, errorPayload(err.Error())
	}
}

func (s *Server) sendAPIError(w http.ResponseWriter, err error) {
	status, payload := s.classify(err)
	sendJSON(w, status, payload)
}

func errorPayload(message string) *jsjson.Obj {
	return jsjson.NewObj().SetString("error", message)
}

// etagOf 用内容哈希而不是 mtime：内容不变则指纹跨重启、跨实例稳定，
// 否则重启后所有客户端的 If-None-Match 全部落空，等于白加一层缓存。
func etagOf(data []byte) string {
	sum := sha256.Sum256(data)
	// Node 取 hex 前 32 个字符，这里同样只留 128 位。
	return `"` + hex.EncodeToString(sum[:])[:32] + `"`
}

// matchesIfNoneMatch 支持逗号分隔的多个标签与 W/ 弱校验前缀：
// 弱标签对 GET 重新校验是允许匹配的，严格拒掉只会让缓存失效。
func matchesIfNoneMatch(header string, etag string) bool {
	if header == "" {
		return false
	}
	wanted := strings.TrimPrefix(etag, "W/")
	for _, item := range strings.Split(header, ",") {
		if strings.TrimPrefix(jsstr.Trim(item), "W/") == wanted {
			return true
		}
	}
	return false
}
