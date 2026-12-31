// Package auth 是 web/auth.ts 的对应实现：账号表、口令校验与会话存储。
//
// 账号信息只有一份真源（config/user.json 或数据目录下的 user.json）：凭据（盐值/哈希）与设置
// （角色、已开通课程）合在同一个 users 数组里，每条记录就是一条完整账号。这里保留记录里的
// 未知字段与键序——账号表是给人手改、也给人用脚本改的，服务端不该在读写之间悄悄重排它。
//
// 会话存储（TUTTI_SESSION_STORE）：
//   - file（默认）：一个会话一个 JSON 文件，落在数据目录的 sessions/ 下。进程重启不掉线；
//     多实例共享同一 TUTTI_DATA_DIR 时共用会话，注销/掉权限立即生效。
//   - memory：退回单进程内存，重启即全员掉线。
//
// Node 版是单线程的，Go 版要并发服务请求，所以共享状态都在锁内操作；pbkdf2 是 CPU 密集操作，
// 一定放在锁外（对应 Node 把 pbkdf2 丢进 libuv 线程池、免得一条慢查询拖垮并发请求那段注释）。
package auth

import (
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/HHSTU-IST/tutti/internal/banks"
	"github.com/HHSTU-IST/tutti/internal/jsfs"
	"github.com/HHSTU-IST/tutti/internal/jsjson"
	"github.com/HHSTU-IST/tutti/internal/jsonorder"
	"github.com/HHSTU-IST/tutti/internal/jsstr"
	"github.com/HHSTU-IST/tutti/internal/quizstore"
)

const (
	// SessionTTLMS 与会话文件里的 expiresAt 同口径，也是 Cookie 的 Max-Age 基准。
	SessionTTLMS = 12 * 60 * 60 * 1000
	// pbkdf2Iterations：12 万次 SHA-256 迭代。账号表一旦外泄，这个成本决定离线爆破的代价。
	pbkdf2Iterations = 120000
	pbkdf2KeyLength  = 32
	// SessionCookieName 是会话 Cookie 名。
	SessionCookieName = "sid"
	// purgeIntervalMS 是过期会话文件的扫描节流：过期会话由任意实例顺手清理，不需要定时器。
	purgeIntervalMS = 10 * 60 * 1000
)

// leakedPasswords 是曾经随仓库提交过的口令（历史 blob 里还在，且已被实测还原）。
// 所以它们不是「默认密码」而是「公开泄露的密码」：任何账号命中都要拒绝登录，
// 只有本地演示可以显式放行（TUTTI_ALLOW_LEAKED_PASSWORDS=1）。新部署由初始化脚本随机生成口令。
var leakedPasswords = []string{"admin2026", "demo2026"}

// tokenPattern 卡死会话 id 的格式：它会被拼进文件名，先挡掉 ../../ 这类路径穿越写法。
var tokenPattern = regexp.MustCompile(`^[a-f0-9]{32,128}$`)

// User 是一条完整账号记录。
//
// 用有序 JSON 节点持有而不是结构体：未知字段（备注、时间戳、脚本自己加的键）必须原样写回，
// 键序也不能变——这份文件人和脚本都在改。
type User struct {
	node *jsjson.Obj
}

// Node 是记录的完整节点，写盘时按它原样输出。
func (u *User) Node() *jsjson.Obj { return u.node }

// OpenUser 是免登录模式下本机身份的那条记录：账号表里并没有它，
// CreateSession 只按 username/role 算一次权限（admin 即全部课程），
// 之后 applyLiveEntitlements 查不到账号也原样保留快照，不会被当成删号打掉。
func OpenUser(username string) *User {
	return NewUserRecord(username, "admin")
}

// NewUserRecord 起一条空账号记录，只带 username 与 role 两个键，顺序与
// scripts/manage-accounts.ts 的 createUser 起手一致；courses/salt/hash/createdAt 由调用方补齐。
func NewUserRecord(username, role string) *User {
	return &User{node: jsjson.NewObj().
		SetString("username", username).
		SetString("role", role)}
}

// Username 是账号名。
func (u *User) Username() string { return textOf(u.get("username")) }

// Role 是角色，admin 解锁全部题库。
func (u *User) Role() string { return textOf(u.get("role")) }

// Salt 是口令盐值（十六进制字符串）。
func (u *User) Salt() string { return textOf(u.get("salt")) }

// Hash 是口令派生值（十六进制字符串）。
func (u *User) Hash() string { return textOf(u.get("hash")) }

// Courses 是账号上登记的课程，元素保留原文：判权时只按字符串比较，写回时不能把类型改掉。
func (u *User) Courses() []json.RawMessage { return decodeArray(u.get("courses")) }

// get 取一个键，让「没有记录」这件事在只读判权的路径上安全（返回 nil 即假值）。
func (u *User) get(key string) jsjson.Node {
	if u == nil || u.node == nil {
		return nil
	}
	return u.node.Get(key)
}

// Set 写一个键：同名键保留原位置只换值，新键追加在末尾，与 `user[k] = v` 一致。
func (u *User) Set(key string, value jsjson.Node) {
	if u != nil && u.node != nil {
		u.node.Set(key, value)
	}
}

// SetString 写一个字符串键。
func (u *User) SetString(key, value string) { u.Set(key, jsjson.Str(value)) }

// HasCredentials 判记录里是否真有盐值与哈希：缺任何一项都永远验不出正确口令，
// 启动自检要跳过它而不是跟着一起崩。
func (u *User) HasCredentials() bool {
	return u != nil && u.node != nil && u.Salt() != "" && u.Hash() != ""
}

// Session 是一次登录会话。
//
// ExpiresAt 用 float64 而不是整数毫秒：会话文件可能被改坏，Node 侧读进来是
// Number(record.expiresAt)，NaN 与任何数比较都是 false，于是「永不过期」。
// 换成整数就会把同一个文件判成已过期，两边行为就分岔了。
//
// Unlocked 收成字符串列表：Node 会把数组元素原样带到响应里，非字符串元素（正常写入不会出现）
// 在读出的那一刻就被按字符串看待——实时权限重算之后两边一致，只有「账号已不在表里」这一支看得到差别。
type Session struct {
	Token     string
	Username  string
	Role      string
	Unlocked  []string
	IsAdmin   bool
	ExpiresAt float64

	// node 是 Node 那份会话对象的原样字段：createSession 直接写 user.username / user.role，
	// 不做字符串化，所以账号里存的是 7 就落 7、存的是数组就落数组。类型化字段是给人读的视图，
	// 落盘与对外输出必须走 node，否则两边写出的会话文件、/api 响应体的类型就对不上。
	node *jsjson.Obj
}

// Service 是账号、会话与进行中练习的服务端入口。
type Service struct {
	usersPath    string
	dataDir      string
	sessionDir   string
	sessionStore string
	cookieSecure bool
	allowLeaked  bool
	now          func() int64

	banks          *banks.Service
	quiz           *quizstore.Store
	validCourseIDs []string

	accountsMu       sync.Mutex
	accountsCacheKey string
	accountsCache    []*User

	mu                sync.Mutex
	sessionFileCache  map[string]sessionCacheEntry
	memorySessions    map[string]*Session
	quizByToken       map[string]*banks.Quiz
	fileStoreDisabled bool
	lastPurgeAt       float64
}

type sessionCacheEntry struct {
	key     string
	session *Session
}

// New 解析路径与环境开关，对应 auth.ts 的模块级初始化。
//
// 与 Node 的一处有意差异：Go 版永远是「打包运行」，账号表默认落在数据目录的 user.json，
// 不再有仓库 config/user.json 这条开发态回退（开发要指过去的，用 TUTTI_USERS_PATH）。
func New(dataDir string, service *banks.Service) *Service {
	usersPath := jsstr.Trim(os.Getenv("TUTTI_USERS_PATH"))
	if usersPath == "" {
		usersPath = jsstr.Trim(os.Getenv("TUTTI_ACCOUNTS_PATH"))
	}
	if usersPath == "" {
		usersPath = filepath.Join(dataDir, "user.json")
	}

	sessionDir := jsstr.Trim(os.Getenv("TUTTI_SESSION_DIR"))
	if sessionDir == "" {
		sessionDir = filepath.Join(dataDir, "sessions")
	}

	validCourseIDs := make([]string, 0, 16)
	for _, course := range service.Courses() {
		validCourseIDs = append(validCourseIDs, course.ID)
	}

	return &Service{
		usersPath:        usersPath,
		dataDir:          dataDir,
		sessionDir:       sessionDir,
		sessionStore:     resolveSessionStore(),
		cookieSecure:     cookieSecureEnabled(),
		allowLeaked:      allowLeakedPasswords(),
		now:              func() int64 { return time.Now().UnixMilli() },
		banks:            service,
		quiz:             quizstore.New(dataDir),
		validCourseIDs:   validCourseIDs,
		sessionFileCache: map[string]sessionCacheEntry{},
		memorySessions:   map[string]*Session{},
		quizByToken:      map[string]*banks.Quiz{},
	}
}

// resolveSessionStore 认 file / memory，认不出来就按 file 处理并出声（默认值不能被静默改掉）。
func resolveSessionStore() string {
	raw := strings.ToLower(jsstr.Trim(os.Getenv("TUTTI_SESSION_STORE")))
	if raw == "" {
		return "file"
	}
	if raw == "file" || raw == "memory" {
		return raw
	}
	log.Printf("未知的 TUTTI_SESSION_STORE=%s，已按 file 处理（可选：file / memory）。", raw)
	return "file"
}

// cookieSecureEnabled 对应「除非显式写 0 / false，否则 Cookie 带 Secure」。
func cookieSecureEnabled() bool {
	raw := os.Getenv("TUTTI_COOKIE_SECURE")
	return !(raw == "0" || strings.ToLower(raw) == "false")
}

func allowLeakedPasswords() bool {
	raw := os.Getenv("TUTTI_ALLOW_LEAKED_PASSWORDS")
	return raw == "1" || strings.ToLower(raw) == "true"
}

// UsersPath 是账号表真源路径，部署自检与 CLI 都展示它。
func (s *Service) UsersPath() string { return s.usersPath }

// SessionDir 是会话目录。
func (s *Service) SessionDir() string { return s.sessionDir }

// SessionStore 是配置里的存储模式（file / memory）。
func (s *Service) SessionStore() string { return s.sessionStore }

// DataDir 是运行数据目录。
func (s *Service) DataDir() string { return s.dataDir }

// ValidCourseIDs 是题库里登记的全部课程 id：管理员解锁的就是这一份。
func (s *Service) ValidCourseIDs() []string { return s.validCourseIDs }

// Banks 是题库服务，路由层判题与组卷要复用同一份缓存。
func (s *Service) Banks() *banks.Service { return s.banks }

// HashPassword 算口令派生值：pbkdf2-SHA256，盐值按 UTF-8 字节参与运算，输出十六进制。
//
// Node 侧是 crypto.pbkdf2Sync(password, salt, 120000, 32, "sha256")。Go 1.27 起标准库自带
// crypto/pbkdf2，两边对同一 (口令, 盐) 必须算出同一个值，否则老账号在新版上登不进去。
func HashPassword(password, salt string) string {
	key, err := pbkdf2.Key(sha256.New, password, []byte(salt), pbkdf2Iterations, pbkdf2KeyLength)
	if err != nil {
		// keyLength 32 远小于 SHA-256 的输出上限，实际到不了这里。
		return ""
	}
	return hex.EncodeToString(key)
}

// GenerateSalt 是新账号的盐值，对应 crypto.randomBytes(16).toString("hex")。
func GenerateSalt() string {
	buf := make([]byte, 16)
	if _, err := rand.Read(buf); err != nil {
		return ""
	}
	return hex.EncodeToString(buf)
}

// bufferFromHex 复刻 Buffer.from(text, "hex") 的宽松读法：遇到非十六进制字符就停，
// 落单的半个字节丢掉。账号表里的 hash 可能被手改过，两边得按同一套读法判。
func bufferFromHex(text string) []byte {
	out := make([]byte, 0, len(text)/2)
	for index := 0; index+1 < len(text); index += 2 {
		high, okHigh := hexNibble(text[index])
		low, okLow := hexNibble(text[index+1])
		if !okHigh || !okLow {
			return out
		}
		out = append(out, high<<4|low)
	}
	return out
}

func hexNibble(b byte) (byte, bool) {
	switch {
	case b >= '0' && b <= '9':
		return b - '0', true
	case b >= 'a' && b <= 'f':
		return b - 'a' + 10, true
	case b >= 'A' && b <= 'F':
		return b - 'A' + 10, true
	}
	return 0, false
}

// matchesHash 等长才比，比时用常数时间比较，避免用响应时间猜哈希前缀。
func matchesHash(actualHex, expectedHex string) bool {
	actual := bufferFromHex(actualHex)
	expected := bufferFromHex(expectedHex)
	if len(actual) != len(expected) {
		return false
	}
	return subtle.ConstantTimeCompare(actual, expected) == 1
}

// VerifyPassword 判口令对不对（账号缺盐值或哈希时直接判否，不进 pbkdf2）。
func VerifyPassword(user *User, password string) bool {
	if !user.HasCredentials() {
		return false
	}
	return matchesHash(HashPassword(password, user.Salt()), user.Hash())
}

// IsLeakedPassword 判某个账号的口令是否命中公开泄露的那几个值。
func (s *Service) IsLeakedPassword(user *User) bool {
	for _, candidate := range leakedPasswords {
		if VerifyPassword(user, candidate) {
			return true
		}
	}
	return false
}

// AllowLeakedPasswords 是本地演示的放行开关。
func (s *Service) AllowLeakedPasswords() bool { return s.allowLeaked }

// LeakedPasswords 是那批公开泄露的口令，启动自检的文案要用它点名。
func LeakedPasswords() []string { return leakedPasswords }

// ReadAccounts 读账号表，命中缓存就免掉一次读盘解析。
//
// 判据是 (mtimeMs,size) 同时相同；任一不同（或 stat 失败）就重读。WriteAccounts 写完再显式清槽兜底：
// mtime 精度不够（某些文件系统同秒覆写 + 相同字节数会漏检），只靠 stat 判定不保险。
func (s *Service) ReadAccounts() ([]*User, error) {
	s.accountsMu.Lock()
	defer s.accountsMu.Unlock()
	return s.readAccountsLocked()
}

func (s *Service) readAccountsLocked() ([]*User, error) {
	info, err := os.Stat(s.usersPath)
	if err != nil {
		s.dropAccountsCache()
		if errors.Is(err, os.ErrNotExist) {
			return []*User{}, nil
		}
		return nil, err
	}

	key := statKey(info)
	if s.accountsCache != nil && s.accountsCacheKey == key {
		return s.accountsCache, nil
	}

	raw, err := os.ReadFile(s.usersPath)
	if err != nil {
		s.dropAccountsCache()
		return nil, err
	}

	var doc json.RawMessage
	if err := json.Unmarshal(raw, &doc); err != nil {
		// 账号表写歪了不该让服务起不来：降级成「一个账号都没有」，启动自检会点名说明。
		doc = nil
	}

	users := normalizeAccounts(doc)
	s.accountsCache = users
	s.accountsCacheKey = key
	return users, nil
}

func (s *Service) dropAccountsCache() {
	s.accountsCache = nil
	s.accountsCacheKey = ""
}

// statKey 是缓存键。Node 用 `${stat.mtimeMs}|${stat.size}`，mtimeMs 是小数毫秒，
// 所以这里也按小数打印，两边在同一份文件上才会算出同一个键。
func statKey(info os.FileInfo) string {
	millis := float64(info.ModTime().UnixNano()) / 1e6
	return strconv.FormatFloat(millis, 'f', -1, 64) + "|" + strconv.FormatInt(info.Size(), 10)
}

// normalizeAccounts 把形状收口：users 缺失或不是数组就当空表；
// 记录不是对象、或 username 不是非空字符串的直接丢掉。
//
// 这一步是为了「一处 JSON 写歪的代价不该是整个服务起不来」：原先坏数据会在开机自检里
// 抛 TypeError，或在 pbkdf2 里抛 salt 类型错，现场只看到双击 exe 没反应。
func normalizeAccounts(doc json.RawMessage) []*User {
	users := []*User{}
	for _, raw := range arrayIn(doc, "users") {
		node, err := orderedObject(raw)
		if err != nil || textOf(node.Get("username")) == "" {
			continue
		}
		users = append(users, &User{node: node})
	}
	return users
}

// WriteAccounts 落账号表：两空格缩进 + 结尾换行（这份文件人要手改，格式得稳）。
//
// 首次 init 会把账号表写进一个还不存在的目录（%LOCALAPPDATA%\tutti 或 exe 旁 data/），
// 所以先建目录再写，让「装好就能初始化账号」这条路径成立。
func (s *Service) WriteAccounts(users []*User) error {
	list := jsjson.NewArr()
	for _, user := range users {
		if user != nil && user.node != nil {
			list.Push(user.node)
		}
	}
	record := jsjson.NewObj().SetInt("version", 1).Set("users", list)

	if err := jsfs.EnsureDir(filepath.Dir(s.usersPath)); err != nil {
		return err
	}
	// 与 Node 一样直写而不是 tmp+rename：账号表由 CLI 单进程改，rename 会换掉 inode，
	// 正开着这份文件的人可能察觉不到改动。
	if err := os.WriteFile(s.usersPath, []byte(jsjson.EncodeIndent(record, "  ")+"\n"), 0o644); err != nil {
		return err
	}

	s.accountsMu.Lock()
	s.dropAccountsCache()
	s.accountsMu.Unlock()
	return nil
}

// FindUser 按账号名找记录（账号名两侧空白不算数）。返回的是缓存里的记录，
// 改它不会写回文件——要改就改完调 WriteAccounts。
func (s *Service) FindUser(username string) *User {
	target := strings.TrimSpace(username)
	for _, user := range s.ListUsers() {
		if user.Username() == target {
			return user
		}
	}
	return nil
}

// ListUsers 是完整账号列表（凭据 + 角色与开通）：CLI 与部署自检都从这里读，
// 保证「脚本看到的」与「服务端判权用的」是同一份真源。
func (s *Service) ListUsers() []*User {
	users, err := s.ReadAccounts()
	if err != nil {
		return []*User{}
	}
	return users
}

// FindUsersWithDefaultPassword 是上线自检：检出仍在用泄露口令的账号（不限用户名）。
func (s *Service) FindUsersWithDefaultPassword() []string {
	names := []string{}
	for _, user := range s.ListUsers() {
		if s.IsLeakedPassword(user) {
			names = append(names, user.Username())
		}
	}
	return names
}

// FindBrokenAccounts 检出结构写坏的记录：缺 salt/hash 就永远验不出正确口令，
// 开机时点名报出来，免得管理员以为「密码没错却登不上」是服务端故障。
func (s *Service) FindBrokenAccounts() []string {
	names := []string{}
	for _, user := range s.ListUsers() {
		if !user.HasCredentials() {
			names = append(names, user.Username())
		}
	}
	return names
}

// Entitlements 算一个账号实际可用的课程：管理员解锁全部题库，普通用户只能用登记的、
// 且仍在题库里的课程。服务端始终以这道判定为准，前端即使改 JS 也拿不到未授权课程的题目。
func (s *Service) Entitlements(user *User) []string {
	if user.Role() == "admin" {
		return append([]string{}, s.validCourseIDs...)
	}

	unlocked := []string{}
	for _, raw := range user.Courses() {
		id := textOf(raw)
		if containsString(s.validCourseIDs, id) {
			unlocked = append(unlocked, id)
		}
	}
	return unlocked
}

// PublicUser 输出给前端的账号信息（不含凭据），键序与 Node 的字面量一致。
// username/role 是账号里的原值：表里写成数字 7，前端拿到的就是 7，不会被洗成 "7"。
func (s *Service) PublicUser(user *User) *jsjson.Obj {
	role := rawOf(user.get("role"))
	return jsjson.NewObj().
		Set("username", jsonNode(rawOf(user.get("username")))).
		Set("role", jsonNode(role)).
		Set("unlocked", stringArr(s.Entitlements(user))).
		SetBool("isAdmin", roleIsAdmin(role))
}

// CreateSession 建一次登录会话：先顺手清理过期会话与练习，再发一个随机 id。
// token 是 24 字节随机数的十六进制（48 位），够长，也一定落在 TOKEN_PATTERN 里。
func (s *Service) CreateSession(user *User) string {
	s.clearExpiredSessions()
	s.pruneQuizzes()

	buf := make([]byte, 24)
	if _, err := rand.Read(buf); err != nil {
		return ""
	}

	token := hex.EncodeToString(buf)
	role := rawOf(user.get("role"))
	username := rawOf(user.get("username"))
	entitlements := s.Entitlements(user)
	isAdmin := roleIsAdmin(role)
	expiresAt := float64(s.now() + SessionTTLMS)

	// 键序即 Node 里那个对象字面量的书写序；username/role 存原值，账号里写的是数字就落数字。
	node := jsjson.NewObj().
		SetString("token", token).
		Set("username", jsonNode(username)).
		Set("role", jsonNode(role)).
		Set("unlocked", stringArr(entitlements)).
		SetBool("isAdmin", isAdmin).
		Set("expiresAt", jsjson.Num(expiresAt))
	session := &Session{
		Token:     token,
		Username:  rawText(username),
		Role:      stringOr(role, "user"),
		Unlocked:  entitlements,
		IsAdmin:   isAdmin,
		ExpiresAt: expiresAt,
		node:      node,
	}

	s.mu.Lock()
	usedFileStore := s.useFileStoreLocked()
	if !usedFileStore {
		s.memorySessions[session.Token] = session
	}
	s.mu.Unlock()

	if usedFileStore {
		s.writeSessionFile(session)
	}
	return session.Token
}

// GetSession 取会话，并再按实时账号表重算一次权限。
func (s *Service) GetSession(token string) *Session {
	if !IsValidToken(token) {
		return nil
	}

	s.mu.Lock()
	if !s.useFileStoreLocked() {
		session, ok := s.memorySessions[token]
		expired := ok && session.ExpiresAt <= float64(s.now())
		s.mu.Unlock()

		if !ok {
			return nil
		}
		if expired {
			s.DestroySession(token)
			return nil
		}
		return s.applyLiveEntitlements(session)
	}

	session := s.readSessionFile(token)
	s.mu.Unlock()
	return s.applyLiveEntitlements(session)
}

// applyLiveEntitlements 把会话里的权限按实时账号表重算：会话存的是登录那一刻的快照，
// 账号被改课/改角色后，只要账号还在表里，收课、升降权当场生效，不用等用户重新登录。
//
// 账号已被删除时这里取不到记录，就原样返回快照——删号的即时失效不靠这里，而是改密/删号时
// 直接吊销该用户的会话文件；这一分支同时兼容测试里用合成账号建出来的会话。
func (s *Service) applyLiveEntitlements(session *Session) *Session {
	if session == nil {
		return nil
	}

	user := s.FindUser(session.Username)
	if user == nil {
		return session
	}

	unlocked := s.Entitlements(user)
	role := rawOf(user.get("role"))
	isAdmin := roleIsAdmin(role)
	if rawSame(role, session.rawRole()) &&
		isAdmin == session.IsAdmin &&
		sameCourseIds(unlocked, session.Unlocked) {
		return session
	}

	// Node 用 Object.assign 复制会话再覆盖三个字段，属性插入序不变，所以这里复制原值对象并
	// 同步刷新类型化视图，落盘与对外输出都跟着变。
	node := jsjson.NewObj().Merge(session.node)
	node.Set("role", jsonNode(role))
	node.SetBool("isAdmin", isAdmin)
	node.Set("unlocked", stringArr(unlocked))

	next := *session
	next.node = node
	next.Role = stringOr(role, "user")
	next.IsAdmin = isAdmin
	next.Unlocked = unlocked
	return &next
}

// rawRole 取会话里 role 的原值（未经 String() 化）；对象缺该键时按 undefined 给 nil。
func (session *Session) rawRole() json.RawMessage { return session.rawField("role") }

// rawUsernameString 取会话里 username 的原值：只有它本身就是字符串时才返回 ok，
// 数字/null/undefined 一律不算（对应 Set.has 对非字符串永不命中）。
func (session *Session) rawUsernameString() (string, bool) {
	raw := session.rawField("username")
	if len(raw) == 0 {
		return "", false
	}
	var value any
	if json.Unmarshal(raw, &value) != nil {
		return "", false
	}
	text, ok := value.(string)
	return text, ok
}

// View 是 Node 那份会话对象的原样视图（含 token），供跨语言比对与对外响应使用。
func (session *Session) View() *jsjson.Obj {
	if session == nil {
		return nil
	}
	return session.node
}

func (session *Session) rawField(key string) json.RawMessage {
	if session == nil || session.node == nil {
		return nil
	}
	return rawOf(session.node.Get(key))
}

// sameCourseIds 逐位比较：集合相同但顺序不同也算变了（顺序决定前端课程列表的展示次序）。
func sameCourseIds(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for index := range a {
		if a[index] != b[index] {
			return false
		}
	}
	return true
}

// DestroySession 注销会话，返回此前是否真有这份会话。
func (s *Service) DestroySession(token string) bool {
	if !IsValidToken(token) {
		return false
	}

	s.mu.Lock()
	delete(s.quizByToken, token)
	if !s.useFileStoreLocked() {
		_, existed := s.memorySessions[token]
		delete(s.memorySessions, token)
		s.mu.Unlock()
		return existed
	}
	s.mu.Unlock()

	s.quiz.Remove(token)
	_, err := os.Stat(s.sessionFilePath(token))
	existed := err == nil
	s.removeSessionFile(token)
	return existed
}

// SetSessionQuiz 存进行中的练习：内存留完整题目对象（本进程判题用），
// 盘上只留定位引用（别的实例与本进程重启后用）。传 nil 就是清掉这份练习
// （判题时发现权限被收回也走这里）。
func (s *Service) SetSessionQuiz(token string, quiz *banks.Quiz) {
	if !IsValidToken(token) {
		return
	}

	s.mu.Lock()
	usedFileStore := s.useFileStoreLocked()
	if quiz == nil {
		delete(s.quizByToken, token)
		s.mu.Unlock()
		if usedFileStore {
			s.quiz.Remove(token)
		}
		return
	}
	s.quizByToken[token] = quiz
	s.mu.Unlock()

	if usedFileStore {
		s.quiz.Save(token, s.banks.Reference(quiz))
	}
}

// GetSessionQuiz 取练习：先拿本进程那份，没有就从盘上的引用复原。
// 两个来源不会判出不同结果——引用带题库指纹与选项顺序，复原出来的题目与组卷时同构。
func (s *Service) GetSessionQuiz(token string) *banks.Quiz {
	if !IsValidToken(token) {
		return nil
	}

	s.mu.Lock()
	if cached, ok := s.quizByToken[token]; ok {
		s.mu.Unlock()
		return cached
	}
	usedFileStore := s.useFileStoreLocked()
	s.mu.Unlock()

	if !usedFileStore {
		return nil
	}

	reference := s.quiz.Load(token)
	if reference == nil {
		return nil
	}

	quiz, ok := s.banks.Restore(reference)
	if !ok {
		// 题库在组卷之后动过：qid 已经指不到原题，删掉引用让人重新组卷，别拿另一道题判分。
		s.quiz.Remove(token)
		return nil
	}

	s.mu.Lock()
	s.quizByToken[token] = quiz
	s.mu.Unlock()
	return quiz
}

// SessionStoreInfo 是部署自检展示的十项（键序与 Node 一致，日志与接口都直接用它）。
func (s *Service) SessionStoreInfo() *jsjson.Obj {
	quizDir, quizTTL, quizDegraded := s.quiz.Info()

	s.mu.Lock()
	runtimeStore := "memory"
	if s.useFileStoreLocked() {
		runtimeStore = "file"
	}
	degraded := s.fileStoreDisabled
	s.mu.Unlock()

	return jsjson.NewObj().
		SetString("configured", s.sessionStore).
		SetString("store", runtimeStore).
		SetBool("degraded", degraded).
		SetString("dir", s.sessionDir).
		SetString("dataDir", s.dataDir).
		Set("ttlMs", jsjson.Int(SessionTTLMS)).
		SetString("quizStore", runtimeStore).
		SetString("quizDir", quizDir).
		Set("quizTtlMs", jsjson.Int(int(quizTTL))).
		SetBool("quizDegraded", quizDegraded)
}

// RevokeSessionsForUsernames 吊销这些账号已有的会话，返回吊销数。
//
// 读不到会话目录时必须出声：调用方是「改密/删号顺手吊销会话」，读不到就意味着旧会话可能仍然有效。
// 静默返回会让管理员以为轮换已生效，而跨实例的会话要靠过期清理才会失效。
func (s *Service) RevokeSessionsForUsernames(usernames []string) int {
	targets := map[string]bool{}
	for _, name := range usernames {
		targets[strings.TrimSpace(name)] = true
	}
	if len(targets) == 0 {
		return 0
	}

	s.mu.Lock()
	usedFileStore := s.useFileStoreLocked()
	revokedTokens := []string{}
	for token, session := range s.memorySessions {
		// Node 这里比的是 `targets.has(session.username)`：原值不是字符串（账号里写歪了）就永不命中，
		// 也不会先字符串化成空串去撞 targets 里的空名字。
		if name, ok := session.rawUsernameString(); !ok || !targets[name] {
			continue
		}
		delete(s.memorySessions, token)
		delete(s.quizByToken, token)
		revokedTokens = append(revokedTokens, token)
	}
	revoked := len(revokedTokens)
	s.mu.Unlock()

	// 会话没了，盘上那份练习引用也得跟着走，否则别的实例还能接着判题。
	if usedFileStore {
		for _, token := range revokedTokens {
			s.quiz.Remove(token)
		}
	}

	if usedFileStore {
		revoked += s.revokeSessionFiles(targets)
	}
	return revoked
}

func (s *Service) revokeSessionFiles(targets map[string]bool) int {
	names, err := os.ReadDir(s.sessionDir)
	if err != nil {
		log.Printf("[会话] 吊销会话时读不到会话目录 %s，可能仍有旧会话有效：%v", s.sessionDir, err)
		return 0
	}

	revoked := 0
	for _, entry := range names {
		name := entry.Name()
		if entry.IsDir() || !strings.HasSuffix(name, ".json") {
			continue
		}

		file := filepath.Join(s.sessionDir, name)
		raw, err := os.ReadFile(file)
		if err != nil {
			continue
		}

		if !json.Valid(raw) || !jsjson.Truthy(raw) {
			// parse 不出来（Node 的 catch）或记录是假值：都交给过期清理，不在这里猜。
			continue
		}
		record, err := decodeRecord(raw)
		if err != nil {
			// 合法 JSON 但不是对象：Node 里它仍是"有记录"，只是 username 取不到，
			// 按空串比（targets 里有空名字就会命中并删掉）。
			record = map[string]json.RawMessage{}
		}
		if !targets[revokeKey(record["username"])] {
			continue
		}

		jsfs.RemoveQuietly(file)
		token := strings.TrimSuffix(name, ".json")
		s.mu.Lock()
		delete(s.quizByToken, token)
		delete(s.sessionFileCache, token)
		s.mu.Unlock()
		s.quiz.Remove(token)
		revoked++
	}
	return revoked
}

// revokeKey 对应 `String(record.username || "")`：磁盘上写的是什么都按字符串看待再比。
func revokeKey(raw json.RawMessage) string {
	return jsjson.TextRaw(raw)
}

// IsValidToken 判会话 id 的格式，凡是要把它拼进文件名的路径都先过这一关。
func IsValidToken(token string) bool { return tokenPattern.MatchString(token) }

func (s *Service) sessionFilePath(token string) string {
	return filepath.Join(s.sessionDir, token+".json")
}

// record 是落盘的那份：只留权限与有效期。进行中的练习不进会话文件，
// 它的定位引用另存一份（见 internal/quizstore）。
func (session *Session) record() *jsjson.Obj {
	if session.node != nil {
		return jsjson.NewObj().
			Set("username", session.node.Get("username")).
			Set("role", session.node.Get("role")).
			Set("unlocked", session.node.Get("unlocked")).
			Set("isAdmin", session.node.Get("isAdmin")).
			Set("expiresAt", session.node.Get("expiresAt"))
	}
	return jsjson.NewObj().
		SetString("username", session.Username).
		SetString("role", session.Role).
		Set("unlocked", stringArr(session.Unlocked)).
		SetBool("isAdmin", session.IsAdmin).
		Set("expiresAt", jsjson.Num(session.ExpiresAt))
}

// rawOf 把一个 jsjson 节点转成 JSON 原文，键缺失（undefined）时给 nil。
func rawOf(node jsjson.Node) json.RawMessage {
	if node == nil {
		return nil
	}
	text := jsjson.Encode(node)
	if text == "" {
		return nil
	}
	return json.RawMessage(text)
}

// jsonNode 把一段 JSON 原文变成可写进对象的节点；原文为空表示 undefined，写进去该键不出现。
func jsonNode(raw json.RawMessage) jsjson.Node {
	if len(raw) == 0 {
		return nil
	}
	return jsjson.Raw(raw)
}

// rawText 对原文做 String(v || "")：原文缺失时按 undefined 走假值分支。
func rawText(raw json.RawMessage) string {
	return jsjson.TextRaw(raw)
}

// rawSame 复刻 JS 的 === 对 JSON 值的判等：类型不同即不等（7 与 "7" 不等），
// 对象/数组按结构比（Node 比的是引用，同一份账号表读出来的同一条记录结构相同，结论一致）。
func rawSame(a, b json.RawMessage) bool {
	if len(a) == 0 || len(b) == 0 {
		return len(a) == 0 && len(b) == 0
	}
	var left any
	var right any
	if json.Unmarshal(a, &left) != nil || json.Unmarshal(b, &right) != nil {
		return false
	}
	return reflect.DeepEqual(left, right)
}

// roleIsAdmin 对应 `user.role === "admin"`：只有字面字符串 admin 才算管理员，
// 数字 7、字符串数组 ["admin"] 这类脏值都不是。
func roleIsAdmin(role json.RawMessage) bool { return rawSame(role, json.RawMessage(`"admin"`)) }

// toSession 从磁盘记录读出会话，逐字段按 JS 的取值口径兜底。
func toSession(token string, record map[string]json.RawMessage) *Session {
	unlocked := []string{}
	for _, raw := range decodeArray(record["unlocked"]) {
		unlocked = append(unlocked, textOf(raw))
	}

	session := &Session{
		Token:     token,
		Username:  stringOr(record["username"], ""),
		Role:      stringOr(record["role"], "user"),
		Unlocked:  unlocked,
		IsAdmin:   truthy(record["isAdmin"]),
		ExpiresAt: jsjson.NumberRaw(record["expiresAt"]),
	}
	// 读盘之后原值就"定型"成字符串视图了：Node 的 toSession 也是把每个字段 String()/Number()
	// 一遍再挂到会话上，后续再落盘写出的就是这份规范化结果。
	session.node = jsjson.NewObj().
		SetString("token", token).
		SetString("username", session.Username).
		SetString("role", session.Role).
		Set("unlocked", unlockedArr(record["unlocked"])).
		SetBool("isAdmin", session.IsAdmin).
		Set("expiresAt", jsjson.Num(session.ExpiresAt))
	return session
}

// unlockedArr 把记录里的 unlocked 原样摊成数组：非数组按空数组（Node 的 Array.isArray 分支），
// 数组元素保留原文，脏值不会被"洗"成字符串。
func unlockedArr(raw json.RawMessage) *jsjson.Arr {
	arr := jsjson.NewArr()
	for _, element := range decodeArray(raw) {
		arr.Push(jsjson.Raw(element))
	}
	return arr
}

// readSessionFile 读一份会话文件，按 (mtimeMs,size) 分槽缓存：文件存储模式下每个请求都要
// 核对会话，稳态下这里把读盘 + 解析降到一次 stat。文件被本进程或别的实例改动时自动失效，
// 写/删路径再显式失效一次兜底。
//
// 调用方必须持着 s.mu：会话是多文件的，缓存按 token 分槽。
func (s *Service) readSessionFile(token string) *Session {
	file := s.sessionFilePath(token)

	info, err := os.Stat(file)
	if err != nil {
		delete(s.sessionFileCache, token)
		if !errors.Is(err, os.ErrNotExist) {
			log.Printf("会话文件读取失败，按未登录处理：%v", err)
		}
		return nil
	}

	key := statKey(info)
	if cached, ok := s.sessionFileCache[token]; ok && cached.key == key {
		return cached.session
	}

	raw, err := os.ReadFile(file)
	if err != nil {
		delete(s.sessionFileCache, token)
		if !errors.Is(err, os.ErrNotExist) {
			log.Printf("会话文件读取失败，按未登录处理：%v", err)
		}
		return nil
	}

	record, err := decodeRecord(raw)
	if err != nil && !json.Valid(raw) {
		// parse 就失败了：Node 走 catch，只出声、不删文件（坏文件交给过期清理）。
		delete(s.sessionFileCache, token)
		log.Printf("会话文件读取失败，按未登录处理：%v", err)
		return nil
	}
	if err != nil {
		// 合法 JSON 但不是对象（数组、数字、字符串）：Node 照样当"有记录"用，
		// 只是每个字段都取不到，于是按 undefined 逐个兜底成空会话。
		record = map[string]json.RawMessage{}
	}

	// 记录为空或已过期就当场删掉：宁可直接让人重登，也别留一个再不会有人认领的文件。
	// expiresAt 缺失时 Number(undefined) 是 NaN，比较为假——按"永不过期"处理，与 Node 一致。
	if !jsjson.Truthy(raw) || jsjson.NumberRaw(record["expiresAt"]) <= float64(s.now()) {
		jsfs.RemoveQuietly(file)
		delete(s.sessionFileCache, token)
		return nil
	}

	session := toSession(token, record)
	s.sessionFileCache[token] = sessionCacheEntry{key: key, session: session}
	return session
}

// writeSessionFile 一个会话一个文件、写完改名落盘：不会和其他实例（或本实例的并发请求）抢同一个文件。
// 写不进去就整体降级为进程内存会话，只出声一次。
func (s *Service) writeSessionFile(session *Session) {
	s.mu.Lock()
	if !s.useFileStoreLocked() {
		s.mu.Unlock()
		return
	}
	s.mu.Unlock()

	err := s.writeSessionFileOnce(session)
	if err == nil {
		return
	}

	s.mu.Lock()
	degrade := !s.fileStoreDisabled
	s.fileStoreDisabled = true
	s.mu.Unlock()

	if degrade {
		log.Printf("会话文件写入失败，本次运行降级为进程内存会话（重启会掉线）：%v", err)
	}
}

func (s *Service) writeSessionFileOnce(session *Session) error {
	if err := jsfs.EnsureDir(s.sessionDir); err != nil {
		return err
	}

	// 改名成功后删 tmp 是空操作；改名失败（磁盘满、目标被占）时要把半截文件收走——
	// 过期清理只扫 *.json，留下 .tmp 就成了永远没人管的孤儿。
	content := jsjson.Encode(session.record()) + "\n"
	if err := jsfs.WriteAtomic(s.sessionFilePath(session.Token), content, jsfs.PidSuffix()); err != nil {
		return err
	}

	s.mu.Lock()
	delete(s.sessionFileCache, session.Token)
	s.mu.Unlock()
	return nil
}

func (s *Service) removeSessionFile(token string) {
	s.mu.Lock()
	if !s.useFileStoreLocked() || !IsValidToken(token) {
		s.mu.Unlock()
		return
	}
	delete(s.sessionFileCache, token)
	s.mu.Unlock()

	// 文件删不掉不影响本进程把会话视为失效。
	jsfs.RemoveQuietly(s.sessionFilePath(token))
}

// purgeExpiredSessionFiles 清掉过期与坏掉的会话文件，节流到每 10 分钟扫一次目录。
//
// 调用方必须持着 s.mu。
func (s *Service) purgeExpiredSessionFiles(now int64) {
	if !s.useFileStoreLocked() || float64(now)-s.lastPurgeAt < purgeIntervalMS {
		return
	}
	s.lastPurgeAt = float64(now)

	names, err := os.ReadDir(s.sessionDir)
	if err != nil {
		return
	}

	for _, entry := range names {
		name := entry.Name()
		if entry.IsDir() || !strings.HasSuffix(name, ".json") {
			continue
		}

		file := filepath.Join(s.sessionDir, name)
		if raw, err := os.ReadFile(file); err == nil {
			if record, err := decodeRecord(raw); err == nil && record != nil &&
				jsjson.NumberRaw(record["expiresAt"]) > float64(now) {
				continue
			}
		}

		delete(s.sessionFileCache, strings.TrimSuffix(name, ".json"))
		jsfs.RemoveQuietly(file)
	}
}

func (s *Service) clearExpiredSessions() {
	now := s.now()

	s.mu.Lock()
	expired := []string{}
	for token, session := range s.memorySessions {
		if session.ExpiresAt <= float64(now) {
			delete(s.memorySessions, token)
			delete(s.quizByToken, token)
			expired = append(expired, token)
		}
	}
	usedFileStore := s.useFileStoreLocked()
	s.purgeExpiredSessionFiles(now)
	s.mu.Unlock()

	if usedFileStore {
		for _, token := range expired {
			s.quiz.Remove(token)
		}
	}
}

// pruneQuizzes 清掉「会话已在别处注销」的内存练习：留着只会占内存，
// 盘上那份交给过期与删除路径清理。
func (s *Service) pruneQuizzes() {
	s.mu.Lock()
	tracked := make([]string, 0, len(s.quizByToken))
	for token := range s.quizByToken {
		tracked = append(tracked, token)
	}
	usedFileStore := s.useFileStoreLocked()
	s.mu.Unlock()

	for _, token := range tracked {
		if s.GetSession(token) == nil {
			s.mu.Lock()
			delete(s.quizByToken, token)
			s.mu.Unlock()
		}
	}

	if usedFileStore {
		s.quiz.PruneExpired(s.now())
	}
}

// useFileStoreLocked 判「这次真的用文件存储吗」：配了 file，且还没因为写不进去而降级。
//
// 调用方必须持着 s.mu。
func (s *Service) useFileStoreLocked() bool {
	return s.sessionStore == "file" && !s.fileStoreDisabled
}

// ParseCookies 解析 Cookie 头。
//
// 畸形百分号编码（如 Cookie: sid=%ZZ）不能把请求打崩：解码失败就原样保留，
// 交给后续 token 格式校验当作未登录处理。
func ParseCookies(header string) map[string]string {
	cookies := map[string]string{}
	for _, part := range strings.Split(header, ";") {
		index := strings.Index(part, "=")
		if index == -1 {
			continue
		}
		name := strings.TrimSpace(part[:index])
		raw := strings.TrimSpace(part[index+1:])
		// PathUnescape 与 decodeURIComponent 同口径：不动 '+'，非法转义报错。
		if decoded, err := url.PathUnescape(raw); err == nil {
			cookies[name] = decoded
			continue
		}
		cookies[name] = raw
	}
	return cookies
}

// SessionCookieFor 拼会话 Cookie：Max-Age 用秒，Secure 由 TUTTI_COOKIE_SECURE 决定。
func (s *Service) SessionCookieFor(token string, maxAgeSeconds int64) string {
	return SessionCookieName + "=" + token + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
		strconv.FormatInt(maxAgeSeconds, 10) + s.secureSuffix()
}

// ExpiredCookie 是注销时下发的过期 Cookie（把同名 Cookie 置空并立即过期）。
func (s *Service) ExpiredCookie() string {
	return SessionCookieName + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" + s.secureSuffix()
}

func (s *Service) secureSuffix() string {
	if !s.cookieSecure {
		return ""
	}
	return "; Secure"
}

// decodeRecord 把一份会话文件摊平成「键 → 原值」；不是对象时返回 nil（对应 `!record`）。
func decodeRecord(raw json.RawMessage) (map[string]json.RawMessage, error) {
	fields := map[string]json.RawMessage{}
	if err := json.Unmarshal(raw, &fields); err != nil {
		return nil, err
	}
	return fields, nil
}

// textOf 取一个 JSON 节点的字符串内容：只有字符串本身算数，其余一律空串
// （对应「只认 typeof === "string"」的取值口径，表里写错类型的字段就当没写）。
func textOf(node any) string {
	switch typed := node.(type) {
	case jsjson.Str:
		return string(typed)
	case jsjson.Raw:
		var text string
		if err := json.Unmarshal([]byte(typed), &text); err != nil {
			return ""
		}
		return text
	case json.RawMessage:
		var text string
		if err := json.Unmarshal([]byte(typed), &text); err != nil {
			return ""
		}
		return text
	}
	return ""
}

// stringOr 对应 `String(value || fallback)`：假值（null、空串、0、false、缺字段）才用兜底值。
func stringOr(raw json.RawMessage, fallback string) string {
	if text := jsjson.TextRaw(raw); text != "" {
		return text
	}
	return fallback
}

func stringArr(items []string) *jsjson.Arr {
	nodes := jsjson.NewArr()
	for _, item := range items {
		nodes.Push(jsjson.Str(item))
	}
	return nodes
}

// truthy 对应 JS 的 Boolean(value)：null、false、0、空串、缺字段算假，
// 其余都真——包括字符串 "false" 与空数组，这两点在 Node 侧同样是真。
func truthy(raw json.RawMessage) bool {
	trimmed := strings.TrimSpace(string(raw))
	switch trimmed {
	case "", "null", "false":
		return false
	}

	if strings.HasPrefix(trimmed, `"`) {
		var text string
		if err := json.Unmarshal(raw, &text); err == nil {
			return text != ""
		}
		return true
	}

	if digitStart(trimmed) {
		return jsjson.NumberRaw(raw) != 0
	}
	// 数组与对象在 JS 里都是真值。
	return true
}

func digitStart(text string) bool {
	switch text[0] {
	case '-', '+', '.', 'I', 'N':
		return true
	}
	return text[0] >= '0' && text[0] <= '9'
}

// orderedObject 按书写序把 JSON 对象摊成有序节点，未知字段与键序都要保住。
// 不是对象（含数组与标量）时返回错误，调用方按「废记录」丢掉。
func orderedObject(raw json.RawMessage) (*jsjson.Obj, error) {
	members, err := jsonorder.Object(raw)
	if err != nil {
		return nil, err
	}

	obj := jsjson.NewObj()
	for _, member := range members {
		obj.Set(member.Key, jsjson.Raw(member.Raw))
	}
	return obj, nil
}

// arrayIn 取整段原文里的一个数组字段（不是数组就返回 nil）。
func arrayIn(doc json.RawMessage, key string) []json.RawMessage {
	fields, err := decodeRecord(doc)
	if err != nil {
		return nil
	}
	return decodeArray(fields[key])
}

// decodeArray 对应 Array.isArray 判是之后的取值。
func decodeArray(node any) []json.RawMessage {
	var raw []byte
	switch typed := node.(type) {
	case jsjson.Raw:
		raw = []byte(typed)
	case json.RawMessage:
		raw = []byte(typed)
	default:
		return nil
	}

	var items []json.RawMessage
	if err := json.Unmarshal(raw, &items); err != nil {
		return nil
	}
	return items
}

func containsString(list []string, target string) bool {
	for _, item := range list {
		if item == target {
			return true
		}
	}
	return false
}
