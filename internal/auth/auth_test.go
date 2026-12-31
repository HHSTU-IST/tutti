package auth

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"testing"

	"github.com/HHSTU-IST/tutti/internal/bank"
	"github.com/HHSTU-IST/tutti/internal/banks"
	"github.com/HHSTU-IST/tutti/internal/golden"
	"github.com/HHSTU-IST/tutti/internal/jsjson"
)

// 契约：账号表与会话文件是跨版本共享的磁盘数据——升级中途、多实例混跑、
// 甚至管理员手改，都会出现「一个进程写、另一个进程读」。所以口令派生值、键序、
// 过期判定、Cookie 文本都必须与历史 Node 版一致，不能各算各的。
//
// 与 web/auth.ts 的实时差分比对随该文件删除（服务端已整体切到 Go）；
// 口令派生值钉成下方字面量（Node crypto.pbkdf2Sync 实测产物），磁盘格式与文本
// 契约钉成下面的期望字符串。

// baseNow 带毫秒余数：expiresAt 是 Date.now() 的整数毫秒，取整秒测不出格式差异。
const baseNow = int64(1766400123456)

// knownSalt 是账号表里那种十六进制盐值（长度与字符集都要像真的）。
const knownSalt = "0f1e2d3c4b5a69788796a5b4c3d2e1f0"

func mustBanks(t *testing.T) *banks.Service {
	t.Helper()

	service, err := banks.New(bank.Dir(golden.Repo(t)))
	if err != nil {
		t.Fatalf("读题库目录失败: %v", err)
	}
	return service
}

// newService 起一个把路径与时间都钉死的 Service。
func newService(t *testing.T, dir string) *Service {
	t.Helper()

	t.Setenv("TUTTI_USERS_PATH", filepath.Join(dir, "user.json"))
	t.Setenv("TUTTI_SESSION_DIR", filepath.Join(dir, "sessions"))
	t.Setenv("TUTTI_QUIZ_DIR", filepath.Join(dir, "quiz-progress"))

	service := New(dir, mustBanks(t))
	service.now = func() int64 { return baseNow }
	return service
}

// decodeUser 把一条账号 JSON 按书写序装成 User（等价于 Node 直接拿 JSON.parse 的对象）。
func decodeUser(t *testing.T, text string) *User {
	t.Helper()

	node, err := orderedObject(json.RawMessage(text))
	if err != nil {
		t.Fatalf("用例里的账号不是合法 JSON 对象: %v", err)
	}
	return &User{node: node}
}

// TestPbkdf2KnownHashes 钉死口令派生值：期望值是 Node
// crypto.pbkdf2Sync(p, s, 120000, 32, "sha256") 的实测输出。账号表里躺着的就是
// 这类哈希，Go 版算不出同一个值就等于把所有老账号锁在门外。
func TestPbkdf2KnownHashes(t *testing.T) {
	want := map[string]string{
		"":          "7e547aa9f0f2ad04d354d7043b24303e906fe35614d98088db0c69bfd213275d",
		"admin2026": "00601b2a6d712b7825be65af47c8044c2d3ef9774563733d58a5c366b66258ba",
		"demo2026":  "390ed9e921c987b74fe714cae5b1970db68e6c353d78cef858f6483e5dacf44d",
		"口令对的":      "30ed18be724d074bd039ff113983cd59caee8bb414fa6e1c71b43845f5b38193",
		"😀😀😀":       "744cb3400a73fb6177c495b81e4e671a9aa7bb2b53f6c1d396caedc38100d81b",
		"passw0rd":  "3da77397bf1acab72fcbf2d10830418b287c026ee3dca92cf17e46279b30c389",
	}
	salts := map[string]string{"": "", "passw0rd": repeatHex("0a", 16)}

	for password, expected := range want {
		salt := knownSalt
		if custom, ok := salts[password]; ok {
			salt = custom
		}
		got := HashPassword(password, salt)
		if got != expected {
			t.Errorf("hashPassword(%q, …) 与 Node 实测值不同：Go %q，期望 %q", password, got, expected)
		}
		if len(got) != 64 {
			t.Errorf("hashPassword(%q, ...) 输出长度 %d，应为 64 位十六进制", password, len(got))
		}
	}
}

func repeatHex(unit string, times int) string {
	out := make([]byte, 0, len(unit)*times)
	for i := 0; i < times; i++ {
		out = append(out, unit...)
	}
	return string(out)
}

// TestGenerateSaltShape 盐值形状：16 字节十六进制，两次调用不该相同。
func TestGenerateSaltShape(t *testing.T) {
	first, second := GenerateSalt(), GenerateSalt()
	if len(first) != 32 || first == second {
		t.Errorf("盐值形状不对：%q / %q", first, second)
	}
}

// TestBufferFromHexMatchesNode 复刻 Buffer.from(text,"hex") 的宽松读法：
// 账号表里的 hash 被手改过也要按同一套读法判，否则两边对同一条记录判出不同结果。
// 这里比的是 Node 核心的 Buffer 语义（Node 不依赖任何已删除的项目文件）。
func TestBufferFromHexMatchesNode(t *testing.T) {
	node, err := exec.LookPath("node")
	if err != nil {
		t.Skip("没装 node，跳过与 Buffer.from 的比对")
	}

	samples := []string{"", "a", "41", "4142", "4z42", "ZZ", "41ff4", "0x41", "41 42", "ABCD", "abcd"}
	list, err := json.Marshal(samples)
	if err != nil {
		t.Fatalf("序列化样例失败: %v", err)
	}

	const script = `
const samples = JSON.parse(process.env.TUTTI_SAMPLES);
process.stdout.write(JSON.stringify(samples.map((s) => Buffer.from(s, "hex").toString("hex"))));
`
	cmd := exec.Command(node, "-e", script)
	cmd.Env = append(os.Environ(), "TUTTI_SAMPLES="+string(list))
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		t.Fatalf("跑 Buffer.from 失败: %v\n%s", err, stderr.String())
	}

	var want []string
	if err := json.Unmarshal(out, &want); err != nil {
		t.Fatalf("Node 输出不是合法 JSON: %v\n%s", err, out)
	}

	for index, sample := range samples {
		got := hex.EncodeToString(bufferFromHex(sample))
		if got != want[index] {
			t.Errorf("Buffer.from(%q,\"hex\") Go %q，Node %q", sample, got, want[index])
		}
	}
}

// TestParseCookies 钉死 Cookie 头解析：畸形转义原样保留、重复键后者胜出、无 '=' 的段丢掉。
func TestParseCookies(t *testing.T) {
	validToken := "0123456789abcdef0123456789abcdef"

	cases := []struct {
		header string
		want   map[string]string
	}{
		{"", map[string]string{}},
		{"sid=" + validToken, map[string]string{"sid": validToken}},
		{"  sid=" + validToken + " ; theme=dark ", map[string]string{"sid": validToken, "theme": "dark"}},
		{"noequals; =empty; sid=x", map[string]string{"": "empty", "sid": "x"}},
		{"sid=%ZZ", map[string]string{"sid": "%ZZ"}},
		{"sid=a%20b+ c; theme=%E2%9C%93", map[string]string{"sid": "a b+ c", "theme": "✓"}},
		{"sid=one; sid=two", map[string]string{"sid": "two"}},
	}

	for _, tc := range cases {
		got := ParseCookies(tc.header)
		if len(got) != len(tc.want) {
			t.Errorf("ParseCookies(%q) = %v，期望 %v", tc.header, got, tc.want)
			continue
		}
		for key, wantValue := range tc.want {
			if got[key] != wantValue {
				t.Errorf("ParseCookies(%q)[%q] = %q，期望 %q", tc.header, key, got[key], wantValue)
			}
		}
	}
}

// TestParseCookiesKeepsRawOnBadEscape 畸形转义不能把请求打崩：原样保留，交给 token 校验判未登录。
func TestParseCookiesKeepsRawOnBadEscape(t *testing.T) {
	cookies := ParseCookies("sid=%ZZ; theme=light")
	if cookies["sid"] != "%ZZ" || cookies["theme"] != "light" {
		t.Errorf("畸形 Cookie 解析不对：%v", cookies)
	}
	if IsValidToken(cookies["sid"]) {
		t.Error("畸形值不该被判成合法 token")
	}
}

// TestAccountTableShapes 账号表形状写歪时降级为「没有账号」，而不是抛错——
// 开机自检遍历账号表，抛错等于 accounts.json 写歪一次、服务再也起不来。
func TestAccountTableShapes(t *testing.T) {
	dir := t.TempDir()
	service := newService(t, dir)

	for _, shape := range []string{"{}", `{"users":null}`, "[]", `{"users":[null,{"username":""}]}`} {
		if err := os.WriteFile(service.UsersPath(), []byte(shape), 0o600); err != nil {
			t.Fatalf("写账号表失败: %v", err)
		}
		if service.FindUser("admin") != nil {
			t.Errorf("%s 应查不到人而不是抛错", shape)
		}
		if got := service.FindUsersWithDefaultPassword(); len(got) != 0 {
			t.Errorf("%s 不应让开机自检点出账号：%v", shape, got)
		}
		if got := service.FindBrokenAccounts(); len(got) != 0 {
			t.Errorf("%s 里没有结构完整的记录可点名：%v", shape, got)
		}
	}

	// 整张表都是病态记录也不能中断自检。
	if err := os.WriteFile(service.UsersPath(), []byte(`{"users":[{"username":"x","role":"admin"}]}`), 0o600); err != nil {
		t.Fatalf("写账号表失败: %v", err)
	}
	if got := service.FindUsersWithDefaultPassword(); len(got) != 0 {
		t.Errorf("缺凭据的记录不该被判成泄露口令：%v", got)
	}
	if got := service.FindBrokenAccounts(); len(got) != 1 || got[0] != "x" {
		t.Errorf("FindBrokenAccounts = %v，期望 [x]", got)
	}
}

// TestBrokenCredentialRecords 缺 salt/hash 的记录被点名，且永远验不出正确口令。
func TestBrokenCredentialRecords(t *testing.T) {
	dir := t.TempDir()
	service := newService(t, dir)

	table := `{"version":1,"users":[` +
		`{"username":"ok","role":"user","salt":"` + knownSalt + `","hash":"` + repeatHex("b", 64) + `"},` +
		`{"username":"broken","role":"admin"},` +
		`{"username":"half","role":"user","salt":"` + knownSalt + `"}` +
		`]}`
	if err := os.WriteFile(service.UsersPath(), []byte(table), 0o600); err != nil {
		t.Fatalf("写账号表失败: %v", err)
	}

	if got := service.FindBrokenAccounts(); len(got) != 2 || got[0] != "broken" || got[1] != "half" {
		t.Errorf("FindBrokenAccounts = %v，期望 [broken half]", got)
	}
	if got := service.FindUsersWithDefaultPassword(); len(got) != 0 {
		t.Errorf("结构坏掉的记录不该参与泄露口令自检：%v", got)
	}
	for _, name := range []string{"broken", "half", "ok"} {
		if VerifyPassword(service.FindUser(name), "anything") {
			t.Errorf("%s 不该验出正确口令", name)
		}
	}
	if user := service.FindUser("ok"); user == nil || user.Role() != "user" {
		t.Error("正常记录不该被结构校验误伤")
	}
}

// TestEntitlementsAndPublicUser 判权与前端输出的键序/原值：管理员全解锁，普通用户只认
// 登记且仍存在的课；role 写歪成数字 7 不算管理员，输出里也保留原值 7。
func TestEntitlementsAndPublicUser(t *testing.T) {
	dir := t.TempDir()
	service := newService(t, dir)
	courseID := service.Banks().Courses()[0].ID

	table := `{"version":1,"users":[` +
		`{"username":"admin","role":"admin","salt":"` + knownSalt + `","hash":"` + repeatHex("a", 64) + `"},` +
		`{"username":"stu","role":"user","salt":"` + knownSalt + `","hash":"` + repeatHex("b", 64) + `","courses":["` + courseID + `","不存在的课"]},` +
		`{"username":"weird","role":7,"salt":"` + knownSalt + `","hash":"` + repeatHex("c", 64) + `","courses":[5,"` + courseID + `"]}` +
		`]}`
	if err := os.WriteFile(service.UsersPath(), []byte(table), 0o600); err != nil {
		t.Fatalf("写账号表失败: %v", err)
	}

	if got := service.Entitlements(service.FindUser("admin")); !equalStrings(got, service.ValidCourseIDs()) {
		t.Errorf("管理员应解锁全部课程，得到 %v", got)
	}
	if got := service.Entitlements(service.FindUser("stu")); len(got) != 1 || got[0] != courseID {
		t.Errorf("普通用户只保留登记且存在的课，得到 %v", got)
	}
	// role 是数字 7：不是 admin；courses 里的 5 不是字符串，按空串找不到课程，只留 courseID。
	weird := service.FindUser("weird")
	if got := service.Entitlements(weird); len(got) != 1 || got[0] != courseID {
		t.Errorf("脏 courses 数组应只保留字符串课程 id，得到 %v", got)
	}
	if service.PublicUser(weird) == nil {
		t.Fatal("PublicUser 不应为 nil")
	}
	want := `{"username":"weird","role":7,"unlocked":["` + courseID + `"],"isAdmin":false}`
	if got := jsjson.Encode(service.PublicUser(weird)); got != want {
		t.Errorf("PublicUser = %s，期望 %s", got, want)
	}
}

func equalStrings(a, b []string) bool {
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

// TestSessionCookieText 钉死 Cookie 文本：Max-Age 用秒，Secure 只在显式 0/false 时关掉。
func TestSessionCookieText(t *testing.T) {
	for _, tc := range []struct {
		flag   string
		secure bool
	}{
		{"", true},
		{"1", true},
		{"0", false},
		{"false", false},
		{"FALSE", false},
		{"yes", true},
	} {
		t.Run("SECURE="+tc.flag, func(t *testing.T) {
			t.Setenv("TUTTI_COOKIE_SECURE", tc.flag)
			service := newService(t, t.TempDir())

			suffix := "; Secure"
			if !tc.secure {
				suffix = ""
			}
			want := "sid=abc; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200" + suffix
			if got := service.SessionCookieFor("abc", 43200); got != want {
				t.Errorf("SessionCookieFor = %q，期望 %q", got, want)
			}
			want = "sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" + suffix
			if got := service.ExpiredCookie(); got != want {
				t.Errorf("ExpiredCookie = %q，期望 %q", got, want)
			}
		})
	}
}

// TestFileStoreSessionFiles 钉死会话文件的读、写、删与失效判定——会话目录与老部署共用，
// 文件格式一变，旧登录态当场作废。
func TestFileStoreSessionFiles(t *testing.T) {
	t.Setenv("TUTTI_SESSION_STORE", "file")

	validToken := "0123456789abcdef0123456789abcdef"
	expires := baseNow + 1_000_000

	t.Run("有效会话按快照返回，过期即删文件", func(t *testing.T) {
		dir := t.TempDir()
		service := newService(t, dir)
		seed := filepath.Join(dir, "sessions", validToken+".json")
		text := `{"username":"ghost","role":"admin","unlocked":[],"isAdmin":true,"expiresAt":` + strconv.FormatInt(expires, 10) + `}` + "\n"
		if err := os.MkdirAll(filepath.Dir(seed), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(seed, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}

		session := service.GetSession(validToken)
		if session == nil {
			t.Fatal("有效会话应读得出来")
		}
		want := `{"token":"` + validToken + `","username":"ghost","role":"admin","unlocked":[],"isAdmin":true,"expiresAt":` + strconv.FormatInt(expires, 10) + `}`
		if got := jsjson.Encode(session.View()); got != want {
			t.Errorf("会话视图 = %s，期望 %s", got, want)
		}

		// 会话按 (mtime,size) 分槽缓存：换了钟要点新开着的进程才反映得出来（与 Node 同构）。
		expiredLook := newService(t, dir)
		expiredLook.now = func() int64 { return expires }
		if expiredLook.GetSession(validToken) != nil {
			t.Error("expiresAt 到点即过期（<= 判定）")
		}
		if _, err := os.Stat(seed); !os.IsNotExist(err) {
			t.Error("读到过期会话应顺手删掉文件")
		}
	})

	t.Run("病态会话文件按空会话兜底", func(t *testing.T) {
		dir := t.TempDir()
		service := newService(t, dir)

		cases := map[string]string{
			"bbbb56789abcdef0123456789abcdef0": "{}\n",
			"cccc56789abcdef0123456789abcdef0": "[]\n",
		}
		for _, token := range []string{"bbbb56789abcdef0123456789abcdef0", "cccc56789abcdef0123456789abcdef0"} {
			target := filepath.Join(dir, "sessions", token+".json")
			if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(target, []byte(cases[token]), 0o600); err != nil {
				t.Fatal(err)
			}
			session := service.GetSession(token)
			if session == nil {
				t.Fatalf("%s 应被当成空会话而不是未登录", token)
			}
			// expiresAt 缺失 → Number(undefined) 是 NaN，比较恒假：永不过期，输出成 null。
			want := `{"token":"` + token + `","username":"","role":"user","unlocked":[],"isAdmin":false,"expiresAt":null}`
			if got := jsjson.Encode(session.View()); got != want {
				t.Errorf("病态会话视图 = %s，期望 %s", got, want)
			}
		}
	})

	t.Run("坏 JSON 只出声不删文件", func(t *testing.T) {
		dir := t.TempDir()
		service := newService(t, dir)
		target := filepath.Join(dir, "sessions", "dddd56789abcdef0123456789abcdef0.json")
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(target, []byte("坏 JSON"), 0o600); err != nil {
			t.Fatal(err)
		}
		if service.GetSession("dddd56789abcdef0123456789abcdef0") != nil {
			t.Error("坏 JSON 应判未登录")
		}
		if _, err := os.Stat(target); err != nil {
			t.Error("parse 失败不该删文件（交给过期清理）")
		}
	})

	t.Run("路径穿越一律拒绝", func(t *testing.T) {
		dir := t.TempDir()
		service := newService(t, dir)
		for _, token := range []string{"../etc/passwd", "../../etc/passwd", "%2e%2e/x"} {
			if service.GetSession(token) != nil {
				t.Errorf("GetSession(%q) 不该成功", token)
			}
			if service.DestroySession(token) {
				t.Errorf("DestroySession(%q) 不该报成功", token)
			}
		}
	})

	t.Run("新建会话落盘格式", func(t *testing.T) {
		dir := t.TempDir()
		service := newService(t, dir)

		token := service.CreateSession(decodeUser(t, `{"username":"admin","role":"admin"}`))
		if !IsValidToken(token) {
			t.Fatalf("token 形状不对：%q", token)
		}

		raw, err := os.ReadFile(filepath.Join(dir, "sessions", token+".json"))
		if err != nil {
			t.Fatalf("会话文件没落盘: %v", err)
		}
		unlocked := jsjson.Encode(stringArr(service.ValidCourseIDs()))
		prefix := `{"username":"admin","role":"admin","unlocked":` + unlocked + `,"isAdmin":true,"expiresAt":`
		suffix := strconv.FormatInt(baseNow+SessionTTLMS, 10) + "}\n"
		text := string(raw)
		if len(text) != len(prefix)+len(suffix) || text[:len(prefix)] != prefix || text[len(text)-len(suffix):] != suffix {
			t.Errorf("会话文件内容 = %q，期望 %s…%s", text, prefix, suffix)
		}

		if !service.DestroySession(token) {
			t.Error("首次注销应报成功")
		}
		if _, err := os.Stat(filepath.Join(dir, "sessions", token+".json")); !os.IsNotExist(err) {
			t.Error("注销后要删掉会话文件")
		}
		if service.DestroySession(token) {
			t.Error("重复注销不该报成功")
		}
	})

	t.Run("新建会话顺带清理过期文件", func(t *testing.T) {
		dir := t.TempDir()
		service := newService(t, dir)
		stale := filepath.Join(dir, "sessions", "ffff56789abcdef0123456789abcdef0.json")
		if err := os.MkdirAll(filepath.Dir(stale), 0o755); err != nil {
			t.Fatal(err)
		}
		expired := `{"username":"stu","role":"user","unlocked":[],"isAdmin":false,"expiresAt":` + strconv.FormatInt(baseNow-1, 10) + "}\n"
		if err := os.WriteFile(stale, []byte(expired), 0o600); err != nil {
			t.Fatal(err)
		}

		service.CreateSession(decodeUser(t, `{"username":"admin","role":"admin"}`))
		if _, err := os.Stat(stale); !os.IsNotExist(err) {
			t.Error("首次 createSession 应顺手清掉过期会话文件")
		}
	})
}

// TestMemoryStoreSessions 内存模式下不发文件、注销与吊销按内存表操作。
func TestMemoryStoreSessions(t *testing.T) {
	t.Setenv("TUTTI_SESSION_STORE", "memory")

	dir := t.TempDir()
	service := newService(t, dir)

	token := service.CreateSession(decodeUser(t, `{"username":"admin","role":"admin"}`))
	if _, err := os.Stat(filepath.Join(dir, "sessions")); !os.IsNotExist(err) {
		t.Error("内存模式不该建会话目录")
	}
	if service.GetSession(token) == nil {
		t.Error("内存会话应读得出来")
	}
	if service.RevokeSessionsForUsernames([]string{"admin"}) != 1 {
		t.Error("吊销 admin 应命中 1 条")
	}
	if service.GetSession(token) != nil {
		t.Error("吊销后应读不出来")
	}
	if service.RevokeSessionsForUsernames([]string{}) != 0 {
		t.Error("空名单不该吊销任何会话")
	}
}

// TestWriteAccountsFormat 账号表落盘格式：两空格缩进 + 结尾换行，未知字段与键序原样保住——
// 这份文件人和脚本都在改，服务端不能在读写之间悄悄重排它。
func TestWriteAccountsFormat(t *testing.T) {
	dir := t.TempDir()
	service := newService(t, dir)

	users := []*User{
		decodeUser(t, `{"username":"a","role":"admin","salt":"`+knownSalt+`","hash":"deadbeef","courses":[],"自定义":"保留"}`),
		decodeUser(t, `{"username":"b","role":"user","salt":"`+knownSalt+`","hash":"","note":"<&>"}`),
	}
	if err := service.WriteAccounts(users); err != nil {
		t.Fatalf("WriteAccounts 失败: %v", err)
	}

	raw, err := os.ReadFile(service.UsersPath())
	if err != nil {
		t.Fatalf("读账号表失败: %v", err)
	}
	want := `{
  "version": 1,
  "users": [
    {
      "username": "a",
      "role": "admin",
      "salt": "` + knownSalt + `",
      "hash": "deadbeef",
      "courses": [],
      "自定义": "保留"
    },
    {
      "username": "b",
      "role": "user",
      "salt": "` + knownSalt + `",
      "hash": "",
      "note": "<&>"
    }
  ]
}
`
	if string(raw) != want {
		t.Errorf("账号表格式不同：\nGot:\n%s\nWant:\n%s", raw, want)
	}
}
