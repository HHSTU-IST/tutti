package openwindow

import "syscall"

// detachProcAttr 让浏览器脱离本进程的会话：双击 exe 起的服务被 Ctrl+C 或关掉控制台时，
// 已经开着的窗口不该跟着一起没。
func detachProcAttr() *syscall.SysProcAttr {
	return &syscall.SysProcAttr{
		CreationFlags: syscall.CREATE_NEW_PROCESS_GROUP | 0x00000008, // DETACHED_PROCESS
		HideWindow:    true,
	}
}
