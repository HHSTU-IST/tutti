package httpapi

import (
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/HHSTU-IST/tutti/internal/assets"
)

// 路由只关心 pathname，所以这里复刻 Node 的 `new URL(req.url, base).pathname` 那一步：
// 去掉 query/fragment、把反斜杠当斜杠、收掉 `.` 与 `..` 段，并保留 %xx 原样。
// 收点段这条不是洁癖：`/./api/health` 在 Node 侧就是 `/api/health`，Go 的 net/http 不会自己收，
// 不补这一步同一份请求两边一个 200 一个 404。
func requestPath(r *http.Request) (string, bool) {
	raw := r.RequestURI
	if raw == "" && r.URL != nil {
		raw = r.URL.RequestURI()
	}
	if cut := strings.IndexAny(raw, "?#"); cut >= 0 {
		raw = raw[:cut]
	}

	if strings.HasPrefix(raw, "//") {
		// 以两个斜杠开头的是「协议相对」写法，Node 会把它当 authority 解析掉：//evil → /。
		// host 里出现控制字符或空格会让 new URL 抛错，那条路径在 Node 侧回 400「非法请求路径」。
		rest := raw[2:]
		limit := len(rest)
		for index, char := range rest {
			if char == '/' || char == '\\' {
				limit = index
				break
			}
		}
		if hostHasForbiddenChar(rest[:limit]) {
			return "", false
		}
		raw = rest[limit:]
		switch {
		case raw == "":
			// `//evil` 整条都是 authority，Node 的 new URL 把它解成 `/`；空串在这里补回斜杠。
			raw = "/"
		case raw[0] == '\\':
			// 截断 host 的是反斜杠：WHATWG 对 special scheme 把 `\` 当 `/`，`//evil\x` 的 pathname 是 `/x`。
			raw = "/" + raw[1:]
		}
	}

	if raw == "*" {
		return "*", true
	}
	if !strings.HasPrefix(raw, "/") {
		// 绝对形式（代理请求才见得到）取 pathname，其余病态输入按非法路径处理。
		cut := strings.Index(raw, "://")
		if cut < 0 {
			return "", false
		}
		rest := raw[cut+3:]
		if slash := strings.IndexAny(rest, "/\\"); slash >= 0 {
			raw = rest[slash:]
		} else {
			raw = "/"
		}
	}

	return removeDotSegments(raw), true
}

func hostHasForbiddenChar(host string) bool {
	for _, char := range host {
		if char <= 0x20 || char == 0x7f {
			return true
		}
	}
	return false
}

// removeDotSegments 是 WHATWG URL 对路径做的收点，输入必以 `/` 开头。
// 与 RFC 3986 的一处口径差别：`/a/.` 留一个结尾斜杠（实测 Node 的 pathname 就是 `/a/`）。
func removeDotSegments(path string) string {
	normalized := strings.ReplaceAll(path, "\\", "/")
	segments := strings.Split(strings.TrimPrefix(normalized, "/"), "/")

	var kept []string
	trailingSlash := false
	for _, segment := range segments {
		switch segment {
		case ".":
			// 点段自己不进结果，但它那一道斜杠要留下（后面还有内容时由空段承接）。
			trailingSlash = true
			continue
		case "..":
			if len(kept) > 0 {
				kept = kept[:len(kept)-1]
			}
			trailingSlash = true
			continue
		}
		trailingSlash = false
		kept = append(kept, segment)
	}

	result := "/" + strings.Join(kept, "/")
	if trailingSlash && !strings.HasSuffix(result, "/") {
		result += "/"
	}
	return result
}

// 路径解码只留这一处入口，两件事一起办：挡非法转义，也挡合法编码出来的控制字符。
//
// decodeURIComponent 只对 `%zz` 这类坏转义抛错；`%00` 是**合法**转义，会老老实实解出 NUL。
// 含 NUL 的路径交给 Node 的 fs.readFile 时它同步抛 ERR_INVALID_ARG_VALUE，异常一路冒出监听器
// 把进程打崩（实测一个裸请求就能打死 `node web/server.ts`）；Go 侧不会崩，但同样不能让这种
// 路径去摸文件系统，一律按 400 顶回去。
//
// 有意与 Node 不同的一处：坏转义（`%zz`）在 Go 的 HTTP 栈里就被 net/http 判成 400 了，
// 走不到这里——状态码一致，响应体是 net/http 的纯文本而不是那句中文。
func decodeRequestPath(pathname string) (string, bool) {
	decoded, err := decodeURIComponent(pathname)
	if err != nil {
		return "", false
	}
	for _, char := range decoded {
		if char <= 0x1f || char == 0x7f {
			return "", false
		}
	}
	return decoded, true
}

// decodeURIComponent 解 %XX 与 %uXXXX（含代理对），坏转义报错。
//
// 不能直接用 net/url.PathUnescape：它对 `%zz` 只是留着原样，而 JS 是抛错的——
// 留着就会让 `/index.html%zz` 变成一个真实文件名。
func decodeURIComponent(text string) (string, error) {
	var out strings.Builder
	for index := 0; index < len(text); {
		if text[index] != '%' {
			out.WriteByte(text[index])
			index++
			continue
		}
		if len(text)-index < 3 {
			return "", errBadEscape
		}
		if text[index+1] == 'u' || text[index+1] == 'U' {
			if len(text)-index < 6 {
				return "", errBadEscape
			}
			unit, ok := parseHex(text[index+2 : index+6])
			if !ok {
				return "", errBadEscape
			}
			index += 6
			if isHighSurrogate(unit) && len(text)-index >= 6 &&
				strings.EqualFold(text[index:index+2], "%u") {
				if low, ok := parseHex(text[index+2 : index+6]); ok && isLowSurrogate(low) {
					out.WriteRune(rune(0x10000 + (unit-0xD800)<<10 + (low - 0xDC00)))
					index += 6
					continue
				}
			}
			out.WriteRune(replaceSurrogate(unit))
			continue
		}
		byteValue, ok := parseHex(text[index+1 : index+3])
		if !ok {
			return "", errBadEscape
		}
		out.WriteByte(byte(byteValue))
		index += 3
	}
	return out.String(), nil
}

// errBadEscape 对应 decodeURIComponent 抛 URIError 的那一类：坏转义不是「没转义」，是病态输入。
var errBadEscape = errors.New("转义不合法")

func isHighSurrogate(unit int) bool { return unit >= 0xD800 && unit <= 0xDBFF }
func isLowSurrogate(unit int) bool  { return unit >= 0xDC00 && unit <= 0xDFFF }

// replaceSurrogate 孤立代理项在 JS 里存不成字符，String() 之后是 U+FFFD，Go 的 string 同理。
func replaceSurrogate(unit int) rune {
	if isHighSurrogate(unit) || isLowSurrogate(unit) {
		return '\uFFFD'
	}
	return rune(unit)
}

func parseHex(text string) (int, bool) {
	value := 0
	for _, char := range text {
		switch {
		case char >= '0' && char <= '9':
			value = value*16 + int(char-'0')
		case char >= 'a' && char <= 'f':
			value = value*16 + int(char-'a') + 10
		case char >= 'A' && char <= 'F':
			value = value*16 + int(char-'A') + 10
		default:
			return 0, false
		}
	}
	return value, true
}

// imageFileNamePattern 与 web/server.ts 的 IMAGE_FILE_PATTERN 同一条：
// 只认白名单字符的文件名 + png/jpg 后缀，杜绝目录穿越与类型混淆。
var imageFileNamePattern = regexp.MustCompile(`^[A-Za-z0-9._-]+\.(png|jpg)$`)

// staticEntry 是一份静态资产加上它的 ETag。
type staticEntry struct {
	data []byte
	etag string
}

// serveStaticContent 负责 ETag 重新校验。
//
// Cache-Control 用 no-cache 而不是 immutable：单文件版的 GUI 用独立浏览器配置，升级后配置目录仍在，
// 若允许启发式缓存，旧 app.js/style.css 会在新版本界面上继续跑，症状是「改了没生效」。
func (s *Server) serveStaticContent(w http.ResponseWriter, r *http.Request, name string, entry *staticEntry) {
	header := w.Header()
	contentType := mimeTypes[extname(name)]
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	header.Set("Content-Type", contentType)
	header.Set("ETag", entry.etag)
	header.Set("Cache-Control", "no-cache")

	if matchesIfNoneMatch(r.Header.Get("If-None-Match"), entry.etag) {
		// 304 不能带实体，也就不能写 Content-Length。
		w.WriteHeader(http.StatusNotModified)
		return
	}

	header.Set("Content-Length", strconv.Itoa(len(entry.data)))
	w.WriteHeader(http.StatusOK)
	if r.Method != http.MethodHead {
		_, _ = w.Write(entry.data)
	}
}

func extname(name string) string {
	cut := strings.LastIndex(name, ".")
	if cut < 0 {
		return ""
	}
	return strings.ToLower(name[cut:])
}

func (s *Server) serveImage(w http.ResponseWriter, r *http.Request, relative string) {
	name := relative[len(imageURLPrefix):]
	if !imageFileNamePattern.MatchString(name) {
		sendText(w, http.StatusNotFound, "text/plain; charset=utf-8", "Not Found")
		return
	}

	if entry, ok := s.assetEntry(imageKeyPrefix+name, imageAssetPrefix+name); ok {
		s.serveStaticContent(w, r, name, entry)
		return
	}
	sendText(w, http.StatusNotFound, "text/plain; charset=utf-8", "Not Found")
}

// assetEntry 取一份资产并按路由 key 缓存它的指纹。嵌入资产在进程生命周期内不可变，算一次就够。
func (s *Server) assetEntry(cacheKey string, assetKey string) (*staticEntry, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if entry, ok := s.staticCache[cacheKey]; ok {
		return entry, true
	}
	data, ok := s.assets.Read(assetKey)
	if !ok {
		return nil, false
	}
	entry := &staticEntry{data: data, etag: etagOf(data)}
	s.staticCache[cacheKey] = entry
	return entry, true
}

// serveStatic 是除 /api/ 以外的一切请求的落点。
//
// 越界判定比按文件系统拼路径更严：出现 `..` 或绝对路径直接 403，内嵌资产集合是固定的，
// 没有「绕一层再回来」的合法用法；不在白名单里的一律取不到，web/ 下的服务端源码更不可能被下载。
func (s *Server) serveStatic(w http.ResponseWriter, r *http.Request, pathname string) {
	decoded := "index.html"
	if pathname != "/" {
		value, ok := decodeRequestPath(pathname)
		if !ok {
			sendJSON(w, http.StatusBadRequest, errorPayload("请求路径编码不合法"))
			return
		}
		decoded = value
	}
	relative := strings.TrimLeft(decoded, "/")

	if strings.HasPrefix(relative, imageURLPrefix) {
		s.serveImage(w, r, relative)
		return
	}

	key := normalizeAssetKey(relative)
	if key == "" || !assets.StaticFiles[key] {
		sendForbidden(w, r)
		return
	}

	entry, ok := s.assetEntry(key, publicAssetPrefix+key)
	if !ok {
		sendText(w, http.StatusNotFound, "text/plain; charset=utf-8", "Not Found")
		return
	}
	s.serveStaticContent(w, r, key, entry)
}

// sendForbidden 与 Node 一样只有一句 Forbidden：不带 Content-Type，也不把路径回显出去。
func sendForbidden(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Length", strconv.Itoa(len("Forbidden")))
	w.WriteHeader(http.StatusForbidden)
	if r.Method != http.MethodHead {
		_, _ = w.Write([]byte("Forbidden"))
	}
}
