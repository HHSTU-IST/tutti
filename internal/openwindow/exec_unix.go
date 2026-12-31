//go:build !windows

package openwindow

import "syscall"

// detachProcAttr 把浏览器放进自己的会话，父进程退出不牵连它。
func detachProcAttr() *syscall.SysProcAttr {
	return &syscall.SysProcAttr{Setsid: true, Noctty: true}
}
