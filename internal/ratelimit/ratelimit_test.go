package ratelimit

import (
	"strings"
	"testing"
)

// 行为契约：限流的两条闸门与窗口过期是安全边界，判定差一步就等于把爆破口子留在另一边。
// 与 web/rate-limit.ts 的实时差分比对随该文件删除（服务端已整体切到 Go）；
// 每条用例的期望序列按设计口径钉死（阈值见各用例注释，即当初与 Node 比对通过的序列）。

type step struct {
	Op   string
	IP   string
	User string
	Ms   int64
}

func runPlan(t *testing.T, limits Limits, plan []step) []string {
	t.Helper()

	now := float64(0)
	throttle := NewThrottle(limits, func() float64 { return now })

	log := []string{}
	for _, s := range plan {
		switch s.Op {
		case "check":
			log = append(log, throttle.Check(s.IP, s.User))
		case "attempt":
			throttle.RecordAttempt(s.IP, s.User)
		case "success":
			throttle.RecordSuccess(s.IP, s.User)
		case "reset":
			throttle.Reset()
		case "advance":
			now += float64(s.Ms)
		default:
			t.Fatalf("测试用例里出现了未知操作 %q", s.Op)
		}
	}
	return log
}

func equalLog(a, b []string) bool {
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

func TestThrottleGates(t *testing.T) {
	// 小阈值让用例短：per-user 3 次、per-IP 5 次，窗口 10 秒。
	limits := Limits{UserLimit: 3, UserWindowMs: 10_000, IPLimit: 5, IPWindowMs: 10_000}

	t.Run("单账号爆破", func(t *testing.T) {
		// 第 3 次尝试后锁 user 闸门；换用户名不受该桶约束（IP 桶还没到 5）；
		// 窗口未满 10s 仍锁，满 10s（>= 判定）整窗作废。
		got := runPlan(t, limits, []step{
			{Op: "check", IP: "1.2.3.4", User: "alice"},
			{Op: "attempt", IP: "1.2.3.4", User: "alice"},
			{Op: "attempt", IP: "1.2.3.4", User: "alice"},
			{Op: "check", IP: "1.2.3.4", User: "alice"},
			{Op: "attempt", IP: "1.2.3.4", User: "alice"},
			{Op: "check", IP: "1.2.3.4", User: "alice"},
			{Op: "check", IP: "1.2.3.4", User: "bob"},
			{Op: "advance", Ms: 9_999},
			{Op: "check", IP: "1.2.3.4", User: "alice"},
			{Op: "advance", Ms: 1},
			{Op: "check", IP: "1.2.3.4", User: "alice"},
		})
		want := []string{"", "", "user", "", "user", ""}
		if !equalLog(got, want) {
			t.Errorf("单账号爆破判定不同：Got %v，Want %v", got, want)
		}
	})

	t.Run("凭证喷洒只撞IP闸门", func(t *testing.T) {
		// 每个账号只试几次：per-user 桶（u3 从没试过）不命中，IP 总数 8 次超过 5 → ip 闸门；
		// 别的 IP 完全不受影响。
		plan := []step{}
		for index := 0; index < 4; index++ {
			plan = append(plan,
				step{Op: "attempt", IP: "9.9.9.9", User: "u1"},
				step{Op: "attempt", IP: "9.9.9.9", User: "u2"},
			)
		}
		plan = append(plan,
			step{Op: "check", IP: "9.9.9.9", User: "u3"},
			step{Op: "check", IP: "8.8.8.8", User: "u3"},
		)
		got := runPlan(t, limits, plan)
		want := []string{"ip", ""}
		if !equalLog(got, want) {
			t.Errorf("凭证喷洒判定不同：Got %v，Want %v", got, want)
		}
	})

	t.Run("成功后撤账", func(t *testing.T) {
		// 成功把 user 桶整条删掉、IP 桶只减一：先前攒下的失败不该继续压着正常用户。
		got := runPlan(t, limits, []step{
			{Op: "attempt", IP: "5.5.5.5", User: "carol"},
			{Op: "attempt", IP: "5.5.5.5", User: "carol"},
			{Op: "success", IP: "5.5.5.5", User: "carol"},
			{Op: "attempt", IP: "5.5.5.5", User: "carol"},
			{Op: "check", IP: "5.5.5.5", User: "carol"},
			{Op: "attempt", IP: "5.5.5.5", User: "carol"},
			{Op: "check", IP: "5.5.5.5", User: "carol"},
			{Op: "reset"},
			{Op: "check", IP: "5.5.5.5", User: "carol"},
			{Op: "check", IP: "9.9.9.9", User: "u1"},
		})
		want := []string{"", "", "", ""}
		if !equalLog(got, want) {
			t.Errorf("成功后撤账判定不同：Got %v，Want %v", got, want)
		}
	})

	t.Run("窗口边界", func(t *testing.T) {
		// 恰好 10s：prune 用 >= 判定，整窗作废；时间倒退回 9999 也不该复活旧计数（桶已删）。
		got := runPlan(t, limits, []step{
			{Op: "attempt", IP: "7.7.7.7", User: "dave"},
			{Op: "attempt", IP: "7.7.7.7", User: "dave"},
			{Op: "attempt", IP: "7.7.7.7", User: "dave"},
			{Op: "advance", Ms: 10_000},
			{Op: "check", IP: "7.7.7.7", User: "dave"},
			{Op: "advance", Ms: -1},
			{Op: "check", IP: "7.7.7.7", User: "dave"},
		})
		want := []string{"", ""}
		if !equalLog(got, want) {
			t.Errorf("窗口边界判定不同：Got %v，Want %v", got, want)
		}
	})
}

// TestClientIP 钉死限流 key 的取法：只有可信代理才读 x-forwarded-for 最左 IP，
// 否则一律用连接对端地址；两边都没有时兜底 "unknown"。
func TestClientIP(t *testing.T) {
	cases := []struct {
		header     string
		socket     string
		trustProxy bool
		want       string
	}{
		{"1.1.1.1, 2.2.2.2, 3.3.3.3", "9.9.9.9", true, "1.1.1.1"},
		{"1.1.1.1, 2.2.2.2", "9.9.9.9", false, "9.9.9.9"},
		{"  , 2.2.2.2", "9.9.9.9", true, "9.9.9.9"},
		{"", "9.9.9.9", true, "9.9.9.9"},
		// 全角空格也算空白：JS 的 trim 会裁掉 U+3000。
		{"　1.1.1.1", "9.9.9.9", true, "1.1.1.1"},
		{"1.1.1.1", "", true, "1.1.1.1"},
		{"", "", false, "unknown"},
	}

	for _, c := range cases {
		if got := ClientIP(c.header, c.socket, c.trustProxy); got != c.want {
			t.Errorf("ClientIP(%q, %q, %v) = %q，期望 %q", c.header, c.socket, c.trustProxy, got, c.want)
		}
	}
}

// TestFirstForwardedIp 取最左源头，只切第一个逗号（后续元素带空格也不影响）。
func TestFirstForwardedIp(t *testing.T) {
	if got := FirstForwardedIp(" 1.1.1.1 , 2.2.2.2 "); got != "1.1.1.1" {
		t.Errorf("FirstForwardedIp = %q", got)
	}
	if got := FirstForwardedIp(""); got != "" {
		t.Errorf("空头应得空串，得到 %q", got)
	}
	if !strings.Contains(FirstForwardedIp("a,b,c"), "a") {
		t.Error("只应切走第一个逗号之后的内容")
	}
}
