package main

import (
	"crypto/rand"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/HHSTU-IST/tutti/internal/assets"
	"github.com/HHSTU-IST/tutti/internal/auth"
	"github.com/HHSTU-IST/tutti/internal/banks"
	"github.com/HHSTU-IST/tutti/internal/datadir"
	"github.com/HHSTU-IST/tutti/internal/jsjson"
	"github.com/HHSTU-IST/tutti/internal/jsstr"
)

// accountsUsage 的命令名走 assets.AccountsCLI：拿到 exe 的人照抄的必须是 `tutti accounts …`，
// 而不是开发态那条 node 脚本路径。
func accountsUsage(validCourseIDs []string) {
	fmt.Printf(`账号管理（网页端刷题助手）

用法:
  %s init
      首次初始化：若无账号则写入管理员 admin 与普通账号 demo。
      密码取 TUTTI_ADMIN_PASSWORD / TUTTI_DEMO_PASSWORD；未设置则随机生成并打印一次。

  %s list
      列出全部账号（不输出密码）。

  %s add <用户名> <密码> [--role admin|user] [--courses py,ml]
      新增账号。admin 自动解锁全部题库；user 需指定已购课程。

  %s courses <用户名> <课程列表>
      设置已购课程，逗号分隔，例如 py,ml。留空表示全部收回。

  %s passwd <用户名> <新密码|--random>
      修改密码；传 --random 或不传密码则随机生成一个强密码并打印一次。

  %s remove <用户名>
      删除账号。

可选课程: %s
`, assets.AccountsCLI, assets.AccountsCLI, assets.AccountsCLI, assets.AccountsCLI,
		assets.AccountsCLI, assets.AccountsCLI, strings.Join(validCourseIDs, ", "))
}

// accountSeed 是初始化时的账号种子。密码从环境变量取，取不到就现场随机生成并只打印一次——
// 这里曾经写死 admin2026 / demo2026，是上线必改项，源码里不该再有可用口令。
type accountSeed struct {
	username    string
	role        string
	courses     []string
	passwordEnv string
}

var defaultAccountSeeds = []accountSeed{
	{username: "admin", role: "admin", courses: nil, passwordEnv: "TUTTI_ADMIN_PASSWORD"},
	{username: "demo", role: "user", courses: []string{"py"}, passwordEnv: "TUTTI_DEMO_PASSWORD"},
}

// passwordAlphabet 去掉易混淆字符（0/O、1/l/I），方便转抄。
const passwordAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"

func randomPassword(length int) (string, error) {
	bytes := make([]byte, length)
	if _, err := rand.Read(bytes); err != nil {
		return "", fmt.Errorf("生成随机密码失败: %w", err)
	}
	out := make([]byte, length)
	for index, value := range bytes {
		out[index] = passwordAlphabet[int(value)%len(passwordAlphabet)]
	}
	return string(out), nil
}

// buildAccounts 只为账号子命令装配账号层：账号表真源与服务端同源（运行数据目录下的 user.json），
// 课程白名单来自内嵌目录，两者共用同一份读写规则，不在 exe 里另写一套账号操作。
func buildAccounts() (*auth.Service, error) {
	store, err := datadir.New()
	if err != nil {
		return nil, err
	}
	bankSvc, err := banks.New(assets.Bank())
	if err != nil {
		return nil, err
	}
	return auth.New(store.Dir, bankSvc), nil
}

// runAccounts 是 `tutti accounts <子命令>` 的入口。返回进程退出码（Node 版用 process.exitCode）。
func runAccounts(args []string) int {
	authSvc, err := buildAccounts()
	if err != nil {
		fmt.Fprintln(os.Stderr, "账号表读取失败:", err)
		return 1
	}

	command := ""
	rest := []string{}
	if len(args) > 0 {
		command = args[0]
		rest = args[1:]
	}
	if command == "" || command == "help" {
		accountsUsage(authSvc.ValidCourseIDs())
		return 0
	}

	users, err := authSvc.ReadAccounts()
	if err != nil {
		fmt.Fprintln(os.Stderr, "账号表读取失败:", err)
		return 1
	}

	switch command {
	case "init":
		return accountsInit(authSvc, users)
	case "list":
		return accountsList(authSvc, users)
	case "add":
		return accountsAdd(authSvc, users, rest)
	case "courses":
		return accountsCourses(authSvc, users, rest)
	case "passwd":
		return accountsPasswd(authSvc, users, rest)
	case "remove":
		return accountsRemove(authSvc, users, rest)
	}

	accountsUsage(authSvc.ValidCourseIDs())
	return 1
}

func accountsInit(authSvc *auth.Service, users []*auth.User) int {
	if len(users) > 0 {
		fmt.Printf("已有 %d 个账号，跳过初始化。\n", len(users))
		return 0
	}

	type prepared struct {
		seed      accountSeed
		password  string
		generated bool
	}

	seeds := make([]prepared, 0, len(defaultAccountSeeds))
	for _, seed := range defaultAccountSeeds {
		fromEnv := jsstr.Trim(os.Getenv(seed.passwordEnv))
		password := fromEnv
		generated := false
		if password == "" {
			value, err := randomPassword(16)
			if err != nil {
				fmt.Fprintln(os.Stderr, err)
				return 1
			}
			password, generated = value, true
		}
		seeds = append(seeds, prepared{seed: seed, password: password, generated: generated})
	}

	records := make([]*auth.User, 0, len(seeds))
	for _, item := range seeds {
		records = append(records, createUser(item.seed.username, item.password, item.seed.role, item.seed.courses))
	}
	if err := authSvc.WriteAccounts(records); err != nil {
		fmt.Fprintln(os.Stderr, "账号表写入失败:", err)
		return 1
	}

	fmt.Println("已写入账号（密码只在本次输出，请立即记录）：")
	for _, item := range seeds {
		scope := strings.Join(item.seed.courses, ", ")
		if item.seed.role == "admin" {
			scope = "全部题库（管理员）"
		} else if scope == "" {
			scope = "无"
		}
		fromEnv := ""
		if !item.generated {
			fromEnv = "  （来自环境变量）"
		}
		fmt.Printf("  %s / %s  [%s]  %s%s\n", item.seed.username, item.password, item.seed.role, scope, fromEnv)
	}
	fmt.Println("\n想自己指定密码，先设置 TUTTI_ADMIN_PASSWORD / TUTTI_DEMO_PASSWORD 再执行 init。")
	return 0
}

func accountsList(authSvc *auth.Service, users []*auth.User) int {
	if len(users) == 0 {
		fmt.Println("暂无账号，先执行 init 或 add。")
		return 0
	}
	for _, user := range users {
		scope := strings.Join(courseNames(user), ", ")
		if user.Role() == "admin" {
			scope = "全部题库"
		} else if scope == "" {
			scope = "无"
		}
		fmt.Printf("  %s [%-5s] %s\n", padEnd(user.Username(), 12), user.Role(), scope)
	}
	return 0
}

func accountsAdd(authSvc *auth.Service, users []*auth.User, rest []string) int {
	username, password := "", ""
	if len(rest) > 0 {
		username = rest[0]
	}
	if len(rest) > 1 {
		password = rest[1]
	}
	if username == "" || password == "" {
		accountsUsage(authSvc.ValidCourseIDs())
		return 1
	}
	if authSvc.FindUser(username) != nil {
		fmt.Fprintf(os.Stderr, "账号已存在: %s\n", username)
		return 1
	}

	role := "user"
	if flagValue(rest, "--role") == "admin" {
		role = "admin"
	}
	courses := parseCourses(authSvc, flagValue(rest, "--courses"))
	user := createUser(username, password, role, courses)
	if err := authSvc.WriteAccounts(append(append([]*auth.User{}, users...), user)); err != nil {
		fmt.Fprintln(os.Stderr, "账号表写入失败:", err)
		return 1
	}

	scope := strings.Join(courses, ", ")
	if role == "admin" {
		scope = "全部题库"
	} else if scope == "" {
		scope = "无"
	}
	fmt.Printf("已添加 %s [%s] %s\n", username, role, scope)
	return 0
}

func accountsCourses(authSvc *auth.Service, users []*auth.User, rest []string) int {
	username, raw := "", ""
	if len(rest) > 0 {
		username = rest[0]
	}
	if len(rest) > 1 {
		raw = rest[1]
	}

	// 必须在已读入的那份记录上改，才能保证写回账号表；
	// FindUser 会重新读文件返回游离对象，改它不会落盘。
	user := findInList(users, username)
	if user == nil {
		fmt.Fprintf(os.Stderr, "账号不存在: %s\n", username)
		return 1
	}
	if user.Role() == "admin" {
		fmt.Println("管理员默认解锁全部题库，无需设置课程。")
		return 0
	}

	courses := parseCourses(authSvc, raw)
	user.Set("courses", jsjson.ArrOfStrings(courses))
	user.SetString("updatedAt", datadir.ISOUTC(time.Now()))
	if err := authSvc.WriteAccounts(users); err != nil {
		fmt.Fprintln(os.Stderr, "账号表写入失败:", err)
		return 1
	}
	scope := strings.Join(courses, ", ")
	if scope == "" {
		scope = "无"
	}
	fmt.Printf("%s 已购课程: %s\n", username, scope)
	return 0
}

func accountsPasswd(authSvc *auth.Service, users []*auth.User, rest []string) int {
	username, requested := "", ""
	if len(rest) > 0 {
		username = rest[0]
	}
	if len(rest) > 1 {
		requested = rest[1]
	}

	// 同 courses：改的是已读入的那份记录，改完整表写回。
	user := findInList(users, username)
	if user == nil {
		accountsUsage(authSvc.ValidCourseIDs())
		return 1
	}

	generated := requested == "" || requested == "--random"
	password := requested
	if generated {
		value, err := randomPassword(16)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			return 1
		}
		password = value
	}

	salt := auth.GenerateSalt()
	user.SetString("salt", salt)
	user.SetString("hash", auth.HashPassword(password, salt))
	user.SetString("updatedAt", datadir.ISOUTC(time.Now()))
	if err := authSvc.WriteAccounts(users); err != nil {
		fmt.Fprintln(os.Stderr, "账号表写入失败:", err)
		return 1
	}

	// 改密码必须让旧会话立刻失效：实时权限重算只重算课程与角色，不校验凭据版本，
	// 不在这里吊销的话，泄露的 token 在 TTL（12h）内改完密码仍能用。
	revoked := authSvc.RevokeSessionsForUsernames([]string{user.Username()})
	if generated {
		fmt.Printf("已更新 %s 的密码：%s（只显示这一次，请立即记录）\n", username, password)
	} else {
		fmt.Printf("已更新 %s 的密码。\n", username)
	}
	if revoked > 0 {
		fmt.Printf("  已吊销该账号的 %d 个旧会话。\n", revoked)
	}
	return 0
}

func accountsRemove(authSvc *auth.Service, users []*auth.User, rest []string) int {
	username := ""
	if len(rest) > 0 {
		username = rest[0]
	}
	if authSvc.FindUser(username) == nil {
		fmt.Fprintf(os.Stderr, "账号不存在: %s\n", username)
		return 1
	}

	kept := make([]*auth.User, 0, len(users))
	for _, user := range users {
		if user.Username() != username {
			kept = append(kept, user)
		}
	}
	if err := authSvc.WriteAccounts(kept); err != nil {
		fmt.Fprintln(os.Stderr, "账号表写入失败:", err)
		return 1
	}
	// 删号后实时权限取不到用户会原样返回旧会话快照，必须在这里主动吊销。
	revoked := authSvc.RevokeSessionsForUsernames([]string{username})
	fmt.Printf("已删除 %s。\n", username)
	if revoked > 0 {
		fmt.Printf("  已吊销该账号的 %d 个旧会话。\n", revoked)
	}
	return 0
}

func findInList(users []*auth.User, username string) *auth.User {
	target := jsstr.Trim(username)
	for _, user := range users {
		if user.Username() == target {
			return user
		}
	}
	return nil
}

// createUser 写一条完整账号记录：凭据（盐值/哈希）与设置（角色、已开通课程）合在同一条里。
// courses 字段对 admin 无意义（自动解锁全部），但保留空数组让文件自解释。
func createUser(username, password, role string, courses []string) *auth.User {
	salt := auth.GenerateSalt()

	user := auth.NewUserRecord(username, role)
	if role == "admin" {
		courses = nil
	}
	user.Set("courses", jsjson.ArrOfStrings(courses))
	user.SetString("salt", salt)
	user.SetString("hash", auth.HashPassword(password, salt))
	user.SetString("createdAt", datadir.ISOUTC(time.Now()))
	return user
}

// parseCourses 过滤掉目录里没有的课程码：写错一个字母不该让账号表里多出一条永远用不上的授权。
func parseCourses(authSvc *auth.Service, raw string) []string {
	valid := map[string]bool{}
	for _, id := range authSvc.ValidCourseIDs() {
		valid[id] = true
	}

	kept := []string{}
	for _, item := range strings.Split(raw, ",") {
		id := jsstr.Trim(item)
		if id == "" {
			continue
		}
		if !valid[id] {
			fmt.Printf("忽略未知课程: %s\n", id)
			continue
		}
		kept = append(kept, id)
	}
	return kept
}

// flagValue 取 `--role admin` 这种「标志 + 下一个参数」的取值。
func flagValue(args []string, flag string) string {
	for index, item := range args {
		if item == flag && index+1 < len(args) {
			return args[index+1]
		}
	}
	return ""
}

func courseNames(user *auth.User) []string {
	names := make([]string, 0, len(user.Courses()))
	for _, raw := range user.Courses() {
		names = append(names, jsjson.TextRaw(raw))
	}
	return names
}

// padEnd 对应 String#padEnd：list 的对齐靠它，不能用 %-12s 之外的写法（宽度要按字符数算）。
func padEnd(value string, width int) string {
	runes := []rune(value)
	if len(runes) >= width {
		return value
	}
	return value + strings.Repeat(" ", width-len(runes))
}
