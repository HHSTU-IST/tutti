package httpapi

import (
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/HHSTU-IST/tutti/internal/assets"
	"github.com/HHSTU-IST/tutti/internal/auth"
	"github.com/HHSTU-IST/tutti/internal/bank"
	"github.com/HHSTU-IST/tutti/internal/banks"
	"github.com/HHSTU-IST/tutti/internal/engine"
	"github.com/HHSTU-IST/tutti/internal/examexport"
	"github.com/HHSTU-IST/tutti/internal/jsjson"
	"github.com/HHSTU-IST/tutti/internal/jsonorder"
	"github.com/HHSTU-IST/tutti/internal/jsrand"
	"github.com/HHSTU-IST/tutti/internal/jsstr"
	"github.com/HHSTU-IST/tutti/internal/wrongbook"
)

// timingGuardSalt 对应 web/server.ts 的同名常量：账号不存在时也要跑满一次 pbkdf2 的量级，
// 让「用户名不存在」与「密码错误」耗时接近，堵住用响应时间枚举有效用户名这条路。
const timingGuardSalt = "00000000000000000000000000000000"

// courseTopicsPattern 与 Node 那条正则同一条，跑在收过点段、未解码的 pathname 上。
var courseTopicsPattern = regexp.MustCompile(`^/api/courses/([\w-]+)/topics$`)

// handleAPI 是 /api/ 的总路由。判定顺序照 web/server.ts 的 handleApi：
// 三个免登录入口在前，之后才 requireSession，最后才是「接口不存在」的兜底。
// 顺序不是风格问题：GET /api/login 在 Node 侧会先过 requireSession（无会话 401），
// 换成 404 优先，同一句 curl 的状态码就变了。
func (s *Server) handleAPI(w http.ResponseWriter, r *http.Request, pathname string, body *requestBody) {
	if pathname == "/api/login" && r.Method == http.MethodPost {
		s.handleLogin(w, r, body)
		return
	}
	if pathname == "/api/logout" && r.Method == http.MethodPost {
		s.handleLogout(w, r)
		return
	}

	// 存活信号免登录（平台健康检查、body-timeout 自检都靠它）；部署画像字段要登录才给。
	if pathname == "/api/health" {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			sendJSON(w, http.StatusMethodNotAllowed, errorPayload("健康检查只支持 GET"))
			return
		}
		sendJSON(w, http.StatusOK, s.handleHealth(s.currentSession(r)))
		return
	}

	session := s.requireSession(w, r)
	if session == nil {
		return
	}

	switch {
	case pathname == "/api/me":
		sendJSON(w, http.StatusOK, s.handleMe(session))
		return
	case pathname == "/api/courses":
		sendJSON(w, http.StatusOK, s.handleCourses(session))
		return
	case pathname == "/api/exam/options" && r.Method == http.MethodGet:
		s.writeRoute(w, s.handleExamOptions(session))
		return
	case pathname == "/api/exam/export" && r.Method == http.MethodPost:
		s.writeRoute(w, s.handleExamExport(session, body))
		return
	case pathname == "/api/exam/export/preview" && r.Method == http.MethodGet:
		s.handleExamExportPreview(w, session)
		return
	case pathname == "/api/exam/formats" && r.Method == http.MethodGet:
		s.writeRoute(w, s.handleExamFormats())
		return
	case pathname == "/api/exam/formats" && r.Method == http.MethodPost:
		s.writeRoute(w, s.handleExamFormatSave(session, body))
		return
	case pathname == "/api/exam/formats/delete" && r.Method == http.MethodPost:
		s.writeRoute(w, s.handleExamFormatDelete(session, body))
		return
	case pathname == "/api/exam/formats/preview" && r.Method == http.MethodGet:
		s.handleExamFormatPreview(w, r)
		return
	}

	if match := courseTopicsPattern.FindStringSubmatch(pathname); match != nil {
		s.writeRoute(w, s.handleTopics(session, match[1]))
		return
	}

	switch {
	case pathname == "/api/quiz" && r.Method == http.MethodPost:
		s.writeRoute(w, s.handleQuiz(session, body))
		return
	case pathname == "/api/quiz/check" && r.Method == http.MethodPost:
		s.writeRoute(w, s.handleCheck(session, body))
		return
	case pathname == "/api/quiz/reveal" && r.Method == http.MethodPost:
		s.writeRoute(w, s.handleReveal(session, body))
		return
	case pathname == "/api/wrong-book" && r.Method == http.MethodGet:
		s.writeRoute(w, s.handleWrongBookList(session))
		return
	case pathname == "/api/wrong-book/remove" && r.Method == http.MethodPost:
		s.writeRoute(w, s.handleWrongBookRemove(session, body))
		return
	case pathname == "/api/wrong-book/clear" && r.Method == http.MethodPost:
		s.writeRoute(w, s.handleWrongBookClear(session))
		return
	case pathname == "/api/wrong-book/import" && r.Method == http.MethodPost:
		s.writeRoute(w, s.handleWrongBookImport(session, body))
		return
	case pathname == "/api/wrong-book/quiz" && r.Method == http.MethodPost:
		s.writeRoute(w, s.handleWrongBookQuiz(session, body))
		return
	}

	sendJSON(w, http.StatusNotFound, errorPayload("接口不存在"))
}

// routeResult 是一条路由的产出：状态码、响应体，或待分类的错误。
// handler 都返回它而不是直接写响应：测试能直接断言状态码与响应体字节，不必起一个 HTTP 服务。
type routeResult struct {
	status  int
	payload jsjson.Node
	err     error
}

// writeRoute 是一条路由的统一出口：错误交给 classify，成功按状态码回体。
func (s *Server) writeRoute(w http.ResponseWriter, result routeResult) {
	if result.err != nil {
		s.sendAPIError(w, result.err)
		return
	}
	sendJSON(w, result.status, result.payload)
}

func reply(payload jsjson.Node) routeResult {
	return routeResult{status: http.StatusOK, payload: payload}
}

func reject(status int, message string) routeResult {
	return routeResult{status: status, payload: errorPayload(message)}
}

func fail(err error) routeResult {
	return routeResult{err: err}
}

// handleLogin 只走 writeHead 那一套头：Content-Type + Set-Cookie + no-store。
func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request, body *requestBody) {
	ip := s.clientIP(r)
	username := jsstr.Trim(body.text("username"))
	password := body.text("password")

	if scope := s.throttle.Check(ip, username); scope != "" {
		message := "尝试次数过多，请稍后再试"
		if scope == "ip" {
			message = "该来源短时间登录失败过多，请稍后再试"
		}
		sendJSON(w, http.StatusTooManyRequests, errorPayload(message))
		return
	}
	// 先记账再验密：验密要几百毫秒，等验完再记，并发请求会一起通过上面的闸门。
	s.throttle.RecordAttempt(ip, username)

	user := s.auth.FindUser(username)
	passwordOk := false
	if user != nil {
		passwordOk = auth.VerifyPassword(user, password)
	} else {
		auth.HashPassword(password, timingGuardSalt)
	}
	if user == nil || !passwordOk {
		// 失败计数就留在上面那次 RecordAttempt 里，不撤销。
		sendJSON(w, http.StatusUnauthorized, errorPayload("用户名或密码错误"))
		return
	}

	// 口令曾随 data/accounts.json 提交进 git 历史，验对也不能发会话：先轮换再用。
	if !s.auth.AllowLeakedPasswords() && s.auth.IsLeakedPassword(user) {
		// 密码是对的，只是被策略拦下，不该算失败。
		s.throttle.RecordSuccess(ip, username)
		s.auth.RevokeSessionsForUsernames([]string{user.Username()})
		sendJSON(w, http.StatusForbidden, errorPayload(
			"该账号仍在使用已公开的默认密码，已停用。请管理员执行："+
				assets.AccountsCLI+" passwd "+user.Username()+" --random"))
		return
	}

	s.throttle.RecordSuccess(ip, username)
	token := s.auth.CreateSession(user)
	if token == "" {
		sendJSON(w, http.StatusInternalServerError, errorPayload("服务端无法建立会话，请查看服务日志。"))
		return
	}
	w.Header().Set("Set-Cookie", s.auth.SessionCookieFor(token, auth.SessionTTLMS/1000))
	sendJSON(w, http.StatusOK, jsjson.NewObj().
		SetBool("ok", true).
		Set("user", s.auth.PublicUser(user)))
}

// handleLogout 的 writeHead 只带两个头，刻意没有 no-store：注销响应体里那句 openMode
// 要如实带上——会话确实被清掉了，但免登录模式下下一个请求会自动补一个新的。
func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	cookies := auth.ParseCookies(r.Header.Get("Cookie"))
	s.auth.DestroySession(cookies[auth.SessionCookieName])
	// 会话已经真没了，浏览器那枚 Cookie 也要立刻过期，否则控制台里还挂着一条能用的 sid。
	w.Header().Set("Set-Cookie", s.auth.ExpiredCookie())
	sendJSONBare(w, http.StatusOK, jsjson.NewObj().SetBool("ok", true).SetBool("openMode", s.cfg.OpenLogin))
}

// sendJSONBare 是不带 Cache-Control 的 JSON 出口，对应 Node 用 writeHead 直接给头的那两处。
func sendJSONBare(w http.ResponseWriter, status int, payload jsjson.Node) {
	body := jsjson.Encode(payload)
	header := w.Header()
	header.Set("Content-Type", "application/json; charset=utf-8")
	header.Set("Content-Length", strconv.Itoa(len(body)))
	w.WriteHeader(status)
	writeMaybeBody(w, status, []byte(body))
}

// handleHealth 的 uptimeSec 对应 Math.round(process.uptime())。
func (s *Server) handleHealth(session *auth.Session) jsjson.Node {
	uptime := s.now().Sub(s.startedAt).Seconds()
	payload := jsjson.NewObj().
		SetString("status", "ok").
		Set("uptimeSec", jsjson.Num(math.Round(uptime)))
	if session == nil {
		return payload
	}

	// 重新发布后 boots 若从 1 重新计数、firstBootAt 变了，说明数据目录被平台重建过。
	// 取进程启动时读到的那份运行状态，不再每请求一次磁盘：本实例的启动次数在运行期不会自己变。
	boot := s.data.BootInfo()
	payload.
		Set("dataDirBoots", jsjson.Num(nonNaN(boot.Boots))).
		SetString("dataDirFirstBootAt", boot.FirstBootAt).
		SetInt("courses", len(s.banks.Courses()))
	return payload
}

// nonNaN 对应 `Number(x) || 0`：坏掉的运行状态文件里 boots 可能是 NaN。
func nonNaN(value float64) float64 {
	if math.IsNaN(value) {
		return 0
	}
	return value
}

// handleMe：前端靠 openMode 收起「退出登录」按钮——免登录时退出没有意义
// （下一个请求就自动补回会话），留着只会让人以为自己的账号被别人登录了。
func (s *Server) handleMe(session *auth.Session) jsjson.Node {
	return jsjson.NewObj().
		SetString("username", session.Username).
		SetString("role", session.Role).
		SetBool("isAdmin", session.IsAdmin).
		Set("unlocked", jsjson.ArrOfStrings(session.Unlocked)).
		SetBool("openMode", s.cfg.OpenLogin)
}

func (s *Server) handleCourses(session *auth.Session) jsjson.Node {
	courses := jsjson.NewArr()
	for _, course := range s.banks.Courses() {
		topicCount, questionTotal := bank.Summarize(course.Topics)
		courses.Push(jsjson.NewObj().
			SetString("id", course.ID).
			SetString("title", course.Title).
			SetInt("topicCount", topicCount).
			SetInt("questionTotal", questionTotal).
			SetBool("unlocked", canAccess(session, course.ID)))
	}
	return jsjson.NewObj().Set("courses", courses)
}

func (s *Server) handleTopics(session *auth.Session, courseID string) routeResult {
	if !canAccess(session, courseID) {
		return reject(http.StatusForbidden, "该课程尚未开通")
	}
	course := s.banks.Course(courseID)
	if course == nil {
		return reject(http.StatusNotFound, "课程不存在")
	}

	payload := jsjson.NewObj().
		SetString("id", course.ID).
		SetString("title", course.Title).
		Set("topics", banks.TopicsWithAllJSON(course.Topics))
	return reply(payload)
}

// handleQuiz 出题：浏览器拿到的是不含答案的题目，答案跟着会话留在服务端，
// 落盘的只是题目定位（qid + 选项顺序）。
func (s *Server) handleQuiz(session *auth.Session, body *requestBody) routeResult {
	courseID := body.text("courseId")
	if !canAccess(session, courseID) {
		return reject(http.StatusForbidden, "该课程尚未开通")
	}
	course := s.banks.Course(courseID)
	if course == nil {
		return reject(http.StatusNotFound, "课程不存在")
	}

	topicKey := body.text("topicKey")
	if topicKey == "" {
		topicKey = banks.AllTopics
	}

	quiz, err := s.banks.CreateQuiz(courseID, topicKey, quizCount(body.get("count")), quizTypes(body))
	if err != nil {
		return fail(asFault(err))
	}
	if quiz == nil || len(quiz.Items) == 0 {
		return reject(http.StatusBadRequest, "该专题暂无可用题目")
	}
	s.auth.SetSessionQuiz(session.Token, quiz)

	return reply(jsjson.NewObj().
		SetString("courseId", courseID).
		SetString("courseTitle", course.Title).
		SetString("topicKey", topicKey).
		SetInt("total", len(quiz.Items)).
		Set("questions", banks.ClientJSONList(quiz.Items)))
}

// quizCount 对应 `Math.max(1, Math.min(100, Number(body.count) || 20))`。
// 小数按截断处理：Node 里循环条件用 2.5、切片却只取 2 道，截断后两边都是 2 道。
func quizCount(raw json.RawMessage) int {
	value := jsjson.NumberRaw(raw)
	if value == 0 || math.IsNaN(value) {
		value = 20
	}
	if value > 100 || math.IsInf(value, 1) {
		value = 100
	}
	if value < 1 || math.IsInf(value, -1) {
		value = 1
	}
	return int(value)
}

// quizTypes 对应 `Array.isArray(body.types) && body.types.length ? body.types : banks.TYPES`。
// 元素按字符串看待：题库按类型名索引，非字符串元素在 Node 侧同样查不到题。
func quizTypes(body *requestBody) []string {
	types, ok := stringArray(body.get("types"))
	if !ok || len(types) == 0 {
		return banks.Types
	}
	return types
}

// handleReveal：解答题不自动判分，先看参考答案，再由学员自评。
func (s *Server) handleReveal(session *auth.Session, body *requestBody) routeResult {
	index, item, err := s.locateQuizItem(session, body)
	if err != nil {
		return fail(err)
	}
	if item.Type != "essay" {
		return reject(http.StatusBadRequest, "只有解答题支持查看参考答案")
	}
	return reply(jsjson.NewObj().
		SetInt("index", index).
		SetString("answer", item.CorrectAnswer).
		SetString("explain", item.Explain))
}

func (s *Server) handleCheck(session *auth.Session, body *requestBody) routeResult {
	index, item, err := s.locateQuizItem(session, body)
	if err != nil {
		return fail(err)
	}

	submitted := body.value("value")
	// 解答题只有「自评答对 / 自评答错」两种合法提交，别的值一律顶回去，
	// 免得任意字符串被当成答错默默记进错题本。
	if item.Type == "essay" && !engine.IsEssaySelfMark(submitted) {
		return reject(http.StatusBadRequest, "解答题需先查看参考答案，再提交自评结果（right / wrong）")
	}

	result := banks.GradeAnswer(item, submitted)

	// 答错自动收进错题本。写盘失败不能拖垮判题：记日志并如实回 addedToWrongBook=false，
	// 学员仍能拿到正确答案与解析。
	addedToWrongBook := false
	if !result.Correct {
		if _, err := s.wrong.RecordWrong(session.Username,
			wrongbook.EntryFromAnswer(item, submitted, result, s.now().UnixMilli())); err != nil {
			s.errorf("错题本写入失败：%v", err)
		} else {
			addedToWrongBook = true
		}
	}

	explain := item.Explain
	if explain == "" && item.Type != "essay" {
		explain = "暂无解析"
	}

	return reply(jsjson.NewObj().
		SetInt("index", index).
		Merge(result.JSON()).
		SetString("explain", explain).
		SetBool("addedToWrongBook", addedToWrongBook))
}

// locateQuizItem 按会话里的题目下标定位当前题，顺带做权限与越界校验。
//
// 建练习时验过权限不够：账号可能在练习途中被收课。这里按实时权限再验一次，
// 顺手丢掉旧练习，避免继续吐出正确答案与解析。普通练习整卷同属一门课；
// 错题重练跨课程，就逐题核对该题所属课程的权限。
func (s *Server) locateQuizItem(session *auth.Session, body *requestBody) (int, *banks.Item, error) {
	quiz := s.auth.GetSessionQuiz(session.Token)
	if quiz == nil {
		return 0, nil, badRequest("当前没有进行中的练习")
	}

	allowed := false
	if jsjson.Truthy(quiz.CourseID) {
		allowed = canAccess(session, jsjson.TextRaw(quiz.CourseID))
	} else {
		allowed = true
		for _, item := range quiz.Items {
			if item.CourseID == "" || !canAccess(session, item.CourseID) {
				allowed = false
				break
			}
		}
	}
	if !allowed {
		s.auth.SetSessionQuiz(session.Token, nil)
		return 0, nil, forbidden("该课程尚未开通")
	}

	// 序号必须是落在题目范围内的整数：Number() 会把 "1e0"/"1.5"/"" 解析成可用的数，
	// 空串甚至会命中 items[0]。显式校验避免语义歧义与越界探测。
	index := jsjson.NumberRaw(body.get("index"))
	if !isIntegerJS(index) || index < 0 || index >= float64(len(quiz.Items)) {
		return 0, nil, badRequest("题目序号无效")
	}
	return int(index), quiz.Items[int(index)], nil
}

// ---- 错题本 ----

// accessibleWrongEntries 只把当前账号仍有权限的课程错题交出去，与组卷/判题的付费口径一致。
// 排序用稳定排序：Node 的 Array#sort 稳定，同一次导入的错题时间戳相同，顺序不能乱。
func (s *Server) accessibleWrongEntries(session *auth.Session) *jsjson.Arr {
	entries := s.wrong.ReadEntries(session.Username)
	kept := make([]*wrongbook.Entry, 0, len(entries))
	for _, entry := range entries {
		if canAccess(session, entry.CourseID) {
			kept = append(kept, entry)
		}
	}
	sort.SliceStable(kept, func(i, j int) bool {
		return kept[i].LastWrongAt > kept[j].LastWrongAt
	})

	nodes := jsjson.NewArr()
	for _, entry := range kept {
		nodes.Push(entry.JSON())
	}
	return nodes
}

func (s *Server) accessibleEntryList(session *auth.Session) []*wrongbook.Entry {
	entries := s.wrong.ReadEntries(session.Username)
	kept := make([]*wrongbook.Entry, 0, len(entries))
	for _, entry := range entries {
		if canAccess(session, entry.CourseID) {
			kept = append(kept, entry)
		}
	}
	sort.SliceStable(kept, func(i, j int) bool {
		return kept[i].LastWrongAt > kept[j].LastWrongAt
	})
	return kept
}

func (s *Server) handleWrongBookList(session *auth.Session) routeResult {
	return reply(jsjson.NewObj().Set("entries", s.accessibleWrongEntries(session)))
}

func (s *Server) handleWrongBookRemove(session *auth.Session, body *requestBody) routeResult {
	id := jsstr.Trim(body.text("id"))
	courseID := id
	if cut := strings.Index(id, ":"); cut >= 0 {
		courseID = id[:cut]
	}
	if id == "" || courseID == "" {
		return reject(http.StatusBadRequest, "缺少错题标识")
	}
	if !canAccess(session, courseID) {
		return reject(http.StatusForbidden, "该课程尚未开通")
	}

	removed, err := s.wrong.RemoveEntry(session.Username, id)
	if err != nil {
		return fail(asFault(err))
	}
	return reply(jsjson.NewObj().
		SetBool("removed", removed).
		Set("entries", s.accessibleWrongEntries(session)))
}

func (s *Server) handleWrongBookClear(session *auth.Session) routeResult {
	cleared, err := s.wrong.ClearEntries(session.Username)
	if err != nil {
		return fail(asFault(err))
	}
	return reply(jsjson.NewObj().
		SetInt("cleared", cleared).
		Set("entries", jsjson.NewArr()))
}

// buildImportEntry 只认 courseId + qid，题目内容回题库重建；解析不出来（假 qid、越界下标、
// 未开通课程）一律跳过，不让导入文件成为绕过课程权限或伪造题目内容的入口。
func (s *Server) buildImportEntry(session *auth.Session, raw json.RawMessage) (*wrongbook.Entry, error) {
	members, err := jsonorder.Object(raw)
	if err != nil {
		return nil, nil
	}
	courseID := jsstr.Trim(jsjson.TextRaw(members.Value("courseId")))
	qid := jsstr.Trim(jsjson.TextRaw(members.Value("qid")))
	if courseID == "" || qid == "" {
		return nil, nil
	}
	if !canAccess(session, courseID) {
		return nil, nil
	}

	item, err := s.banks.ResolveQid(courseID, qid)
	if err != nil {
		return nil, asFault(err)
	}
	if item == nil {
		return nil, nil
	}
	return wrongbook.EntryFromImport(item, raw, s.now().UnixMilli()), nil
}

func (s *Server) handleWrongBookImport(session *auth.Session, body *requestBody) routeResult {
	if body.isObject && jsjson.Truthy(body.get("kind")) && body.text("kind") != "wrong-book" {
		return reject(http.StatusBadRequest, "不是错题本导出的文件")
	}
	if body.isObject && jsjson.NumberRaw(body.get("version")) > 1 {
		return reject(http.StatusBadRequest, "错题本文件版本过新，请升级后再导入")
	}

	source, ok := jsonArray(body.entries())
	if !ok {
		return reject(http.StatusBadRequest, "导入文件格式不正确：缺少错题列表（entries）")
	}
	if len(source) > wrongbook.MaxImportEntries {
		return reject(http.StatusBadRequest, "一次最多导入 "+strconv.Itoa(wrongbook.MaxImportEntries)+" 道错题")
	}

	incoming := make([]*wrongbook.Entry, 0, len(source))
	skipped := 0
	for _, raw := range source {
		entry, err := s.buildImportEntry(session, raw)
		if err != nil {
			return fail(err)
		}
		if entry == nil {
			skipped++
			continue
		}
		incoming = append(incoming, entry)
	}

	result, err := s.wrong.MergeEntries(session.Username, incoming)
	if err != nil {
		return fail(asFault(err))
	}
	return reply(jsjson.NewObj().
		SetInt("added", result.Added).
		SetInt("merged", result.Merged).
		SetInt("skipped", skipped+result.Dropped).
		SetInt("total", len(source)).
		Set("entries", s.accessibleWrongEntries(session)))
}

// handleWrongBookQuiz 错题重练：按当前错题本重新组建一份练习会话，答案与解析照旧只留在服务端。
func (s *Server) handleWrongBookQuiz(session *auth.Session, body *requestBody) routeResult {
	filterCourse := jsstr.Trim(body.text("courseId"))
	if filterCourse != "" && !canAccess(session, filterCourse) {
		return reject(http.StatusForbidden, "该课程尚未开通")
	}

	items := make([]*banks.Item, 0, 16)
	for _, entry := range s.accessibleEntryList(session) {
		if filterCourse != "" && entry.CourseID != filterCourse {
			continue
		}
		item, err := s.banks.ResolveQid(entry.CourseID, entry.QID)
		if err != nil {
			return fail(asFault(err))
		}
		if item != nil {
			items = append(items, item)
		}
	}
	if len(items) == 0 {
		return reject(http.StatusBadRequest, "错题本里暂无可用题目")
	}

	requested := jsjson.NumberRaw(body.get("count"))
	limit := 100
	if isIntegerJS(requested) && requested > 0 {
		limit = int(math.Min(requested, 100))
	}
	picked := jsrand.PickRandomMany(items, limit, s.banks.Rand)

	// courseId 为 null 是「跨课程练习」的标记：locateQuizItem 靠它决定逐题核对权限。
	s.auth.SetSessionQuiz(session.Token, &banks.Quiz{
		CourseID: json.RawMessage("null"),
		TopicKey: json.RawMessage(`"__wrong__"`),
		Kind:     json.RawMessage(`"wrong-book"`),
		Items:    picked,
	})

	return reply(jsjson.NewObj().
		Set("courseId", jsjson.Nil{}).
		SetString("courseTitle", "错题本").
		SetString("topicKey", "__wrong__").
		SetInt("total", len(picked)).
		Set("questions", banks.ClientJSONList(picked)))
}

// ---- 组卷导出 ----

// handleExamOptions 出卷候选清单。未开通的题库在这里就被滤掉：GUI 的选课单选框
// 只列能真出卷的课程，而不是列出来再让人点了拿到 403。
func (s *Server) handleExamOptions(session *auth.Session) routeResult {
	candidates, err := s.exam.Candidates(s.now())
	if err != nil {
		return fail(asFault(err))
	}

	allowed := map[string]bool{}
	keptCourses := make([]json.RawMessage, 0, 8)
	for _, item := range nodeArray(candidates.Get("courses")) {
		courseID := jsjson.TextRaw(memberValue(item, "id"))
		if !canAccess(session, courseID) {
			continue
		}
		allowed[courseID] = true
		keptCourses = append(keptCourses, item)
	}
	keptTemplates := make([]json.RawMessage, 0, 8)
	for _, item := range nodeArray(candidates.Get("templates")) {
		if allowed[jsjson.TextRaw(memberValue(item, "courseCode"))] {
			keptTemplates = append(keptTemplates, item)
		}
	}

	payload := jsjson.NewObj().
		Set("courses", jsjson.Raw(rawArray(keptCourses))).
		Set("templates", jsjson.Raw(rawArray(keptTemplates)))
	for _, key := range []string{"grades", "versions"} {
		if candidates.Has(key) {
			payload.Set(key, candidates.Get(key))
		}
	}
	return reply(payload)
}

// handleExamExport 出卷是纯内存计算（题库 + 模板 → 文本），不落盘、不返回可执行内容；
// 题量与分值不接受请求覆盖，一律以服务端算出来的课程码为准。
func (s *Server) handleExamExport(session *auth.Session, body *requestBody) routeResult {
	courseID := jsstr.Lower(jsstr.Trim(body.text("courseCode")))
	if !canAccess(session, courseID) {
		return reject(http.StatusForbidden, "该课程尚未开通")
	}

	paper, err := s.exam.BuildExamPaper(body.asMap("courseCode", courseID))
	if err != nil {
		// 用户输入有问题（InputError 带 status）就把中文原因回给浏览器；其余是服务端自己的
		// 配置/资产故障，只写日志、不把原始 message 回出去——它常带部署机绝对路径。
		var inputErr *examexport.InputError
		if errors.As(err, &inputErr) {
			return routeResult{status: inputErr.Status(), payload: errorPayload(inputErr.Message)}
		}
		s.errorf("出卷失败：%v", err)
		return reject(http.StatusInternalServerError, "服务端出卷失败，原因已写入服务日志。")
	}
	// 记下这份打印 HTML，供「预览」在同源 iframe 里打开；只留当前会话最近一份，不落盘。
	s.rememberPreviewHTML(session.Token, paper.HTML)
	return reply(jsjson.NewObj().SetBool("ok", true).Merge(paper.Node()))
}

// ---- JSON 取值小工具 ----

// isIntegerJS 对应 Number.isInteger：NaN、±Infinity 与非有限值都不是整数。
func isIntegerJS(value float64) bool {
	return !math.IsNaN(value) && !math.IsInf(value, 0) && math.Trunc(value) == value
}

// stringArray 把一个 JSON 数组字段按字符串列表取出；不是数组时 ok 为 false（等价 Array.isArray 为假）。
func stringArray(raw json.RawMessage) ([]string, bool) {
	items, ok := jsonArray(raw)
	if !ok {
		return nil, false
	}
	out := make([]string, 0, len(items))
	for _, item := range items {
		out = append(out, jsjson.TextRaw(item))
	}
	return out, true
}

// jsonArray 把一段原文按 JSON 数组拆成元素原文；形态不对就交回 false。
func jsonArray(raw json.RawMessage) ([]json.RawMessage, bool) {
	if len(raw) == 0 {
		return nil, false
	}
	var items []json.RawMessage
	if err := json.Unmarshal(raw, &items); err != nil {
		return nil, false
	}
	return items, true
}

// nodeArray 把一个已经构造好的节点摊成元素原文，供候选清单过滤用。
func nodeArray(node jsjson.Node) []json.RawMessage {
	if node == nil {
		return nil
	}
	items, _ := jsonArray(json.RawMessage(jsjson.Encode(node)))
	return items
}

// rawArray 把元素原文重新拼成一个紧凑数组文本，键序与元素内容都不动。
func rawArray(items []json.RawMessage) json.RawMessage {
	var out strings.Builder
	out.WriteByte('[')
	for index, item := range items {
		if index > 0 {
			out.WriteByte(',')
		}
		out.Write(item)
	}
	out.WriteByte(']')
	return json.RawMessage(out.String())
}

// memberValue 取一个对象原文里的某个键；不是对象或没有这个键都返回 nil。
func memberValue(raw json.RawMessage, key string) json.RawMessage {
	members, err := jsonorder.Object(raw)
	if err != nil {
		return nil
	}
	return members.Value(key)
}
