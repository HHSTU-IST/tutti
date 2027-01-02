package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"

	"github.com/HHSTU-IST/tutti/internal/auth"
	"github.com/HHSTU-IST/tutti/internal/exam"
	"github.com/HHSTU-IST/tutti/internal/exportformats"
	"github.com/HHSTU-IST/tutti/internal/jsjson"
)

// ---- 试卷导出格式（预设 + 可视化编辑自定义格式） ----

func formatNode(format exam.Format) *jsjson.Obj {
	style := format.Style
	return jsjson.NewObj().
		SetString("id", format.ID).
		SetString("name", format.Name).
		SetBool("builtin", format.Builtin).
		Set("style", jsjson.NewObj().
			SetString("pageSize", style.PageSize).
			Set("marginTopMM", jsjson.Num(style.MarginTopMM)).
			Set("marginRightMM", jsjson.Num(style.MarginRightMM)).
			Set("marginBottomMM", jsjson.Num(style.MarginBottomMM)).
			Set("marginLeftMM", jsjson.Num(style.MarginLeftMM)).
			SetString("bodyFont", style.BodyFont).
			Set("bodySizePT", jsjson.Num(style.BodySizePT)).
			Set("lineHeight", jsjson.Num(style.LineHeight)).
			Set("paragraphSpacingPX", jsjson.Num(style.ParagraphSpacingPX)).
			SetString("titleFont", style.TitleFont).
			Set("titleSizePT", jsjson.Num(style.TitleSizePT)).
			SetBool("titleBold", style.TitleBold).
			Set("titleSpacingAfterPX", jsjson.Num(style.TitleSpacingAfterPX)).
			SetString("sectionFont", style.SectionFont).
			Set("sectionSizePT", jsjson.Num(style.SectionSizePT)).
			SetBool("sectionBold", style.SectionBold).
			Set("sectionSpacingBeforePX", jsjson.Num(style.SectionSpacingBeforePX)).
			Set("sectionSpacingAfterPX", jsjson.Num(style.SectionSpacingAfterPX)).
			SetString("subsectionFont", style.SubsectionFont).
			Set("subsectionSizePT", jsjson.Num(style.SubsectionSizePT)).
			SetBool("subsectionBold", style.SubsectionBold).
			Set("subsectionSpacingBeforePX", jsjson.Num(style.SubsectionSpacingBeforePX)).
			Set("subsectionSpacingAfterPX", jsjson.Num(style.SubsectionSpacingAfterPX)))
}

func formatsNode(formats []exam.Format) *jsjson.Arr {
	nodes := jsjson.NewArr()
	for _, item := range formats {
		nodes.Push(formatNode(item))
	}
	return nodes
}

func fontsNode() *jsjson.Arr {
	nodes := jsjson.NewArr()
	for _, item := range exam.FontChoices {
		nodes.Push(jsjson.NewObj().SetString("id", item.ID).SetString("name", item.Name))
	}
	return nodes
}

func (s *Server) listExportFormats() ([]exam.Format, error) {
	if s.exam.Formats == nil {
		return []exam.Format{exam.BuiltinFormat}, nil
	}
	return s.exam.Formats.List()
}

// handleExamFormats 返回全部可选格式与可选字体/纸张清单。
func (s *Server) handleExamFormats() routeResult {
	formats, err := s.listExportFormats()
	if err != nil {
		return fail(asFault(err))
	}
	return reply(jsjson.NewObj().
		Set("formats", formatsNode(formats)).
		Set("fonts", fontsNode()).
		Set("pageSizes", jsjson.ArrOfStrings(exam.PageSizes)))
}

// ---- 嵌入预览页（格式助手与导出预览共用） ----
//
// 预览页由同源独立响应提供，而不是前端拼 blob:/srcdoc：后两者生成的文档会继承主应用的 CSP，
// 而打印样式写在 <style> 里，会被主应用的 style-src 'self' 拦掉（页面只剩裸文本）。
// 这里给预览响应单独挂一份 CSP：只放行内联样式与本机题目图片，禁脚本与外部连接，
// 且只允许被同源页面用 iframe 嵌入（覆盖默认的 frame-ancestors 'none' / X-Frame-Options DENY）。

const previewBaseCSP = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; " +
	"base-uri 'none'; form-action 'none'; frame-ancestors 'self'"

// 导出预览页带「打印 / 存为 PDF」按钮（onclick=window.print()），单独放行内联脚本；
// 文档内容由服务端 RenderPrintableHTML 生成（输入均经转义），且 default-src 'none' 下无网络出口。
const exportPreviewCSP = previewBaseCSP + "; script-src 'unsafe-inline'"

func sendPreviewHTML(w http.ResponseWriter, status int, html string, inlineScript bool) {
	csp := previewBaseCSP
	if inlineScript {
		csp = exportPreviewCSP
	}
	header := w.Header()
	header.Set("Content-Type", "text/html; charset=utf-8")
	header.Set("Content-Security-Policy", csp)
	header.Set("X-Frame-Options", "SAMEORIGIN")
	header.Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_, _ = io.WriteString(w, html)
}

// previewErrorPage 是预览校验失败时给 iframe 的提示页；data-preview-status 让前端能读出失败原因。
func previewErrorPage(message string) string {
	safe := exam.EscapeHTML(message)
	return strings.Join([]string{
		"<!DOCTYPE html>",
		`<html lang="zh-CN" data-preview-status="error">`,
		"<head>",
		`<meta charset="utf-8">`,
		`<meta name="viewport" content="width=device-width, initial-scale=1">`,
		"<title>预览不可用</title>",
		"<style>",
		`body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;` +
			` background: #f2f3f5; color: #57606a; font-family: "Microsoft YaHei", "PingFang SC", sans-serif; }`,
		`p { max-width: 80%; margin: 0; padding: 16px 20px; border: 1px solid #e8c9c9; border-radius: 10px;` +
			` background: #fff; font-size: 14px; line-height: 1.7; }`,
		"</style>",
		"</head>",
		"<body>",
		`<p id="preview-error">` + safe + "</p>",
		"</body>",
		"</html>",
		"",
	}, "\n")
}

// handleExamFormatPreview 用查询串里的 style（JSON）渲染示例卷面，直接回一份自包含 HTML 供格式助手嵌入。
// 样式不合法时回 400 的提示页（仍是 text/html），预览框里能直接看到中文原因。
func (s *Server) handleExamFormatPreview(w http.ResponseWriter, r *http.Request) {
	style, err := exam.DecodePrintStyle(json.RawMessage(r.URL.Query().Get("style")))
	if err != nil {
		sendPreviewHTML(w, http.StatusBadRequest, previewErrorPage(err.Error()), false)
		return
	}
	sendPreviewHTML(w, http.StatusOK, exam.RenderPreviewHTML(style), false)
}

// rememberPreviewHTML 记下某会话最近一次导出的打印 HTML（内存里，只保留一份）。
func (s *Server) rememberPreviewHTML(token, html string) {
	s.previewMu.Lock()
	defer s.previewMu.Unlock()
	s.previewHTML[token] = html
}

// handleExamExportPreview 把当前会话最近一次导出的打印 HTML 原样回给「预览」iframe。
func (s *Server) handleExamExportPreview(w http.ResponseWriter, session *auth.Session) {
	s.previewMu.Lock()
	html, ok := s.previewHTML[session.Token]
	s.previewMu.Unlock()
	if !ok {
		sendPreviewHTML(w, http.StatusNotFound,
			previewErrorPage("还没有生成试卷，请先在导出页点一次「生成试卷」。"), false)
		return
	}
	sendPreviewHTML(w, http.StatusOK, html, true)
}

func formatStoreError(err error) routeResult {
	var userErr *exportformats.UserError
	if errors.As(err, &userErr) {
		return reject(http.StatusBadRequest, userErr.Message)
	}
	return fail(asFault(err))
}

// handleExamFormatSave 新建或更新自定义导出格式：只有管理员能改，内置格式永远只读。
func (s *Server) handleExamFormatSave(session *auth.Session, body *requestBody) routeResult {
	if !session.IsAdmin {
		return reject(http.StatusForbidden, "只有管理员可以修改导出格式")
	}
	if s.exam.Formats == nil {
		return fail(asFault(errors.New("导出格式存储未装配")))
	}

	style, err := exam.DecodePrintStyle(body.get("style"))
	if err != nil {
		return reject(http.StatusBadRequest, err.Error())
	}

	saved, err := s.exam.Formats.Save(exam.Format{
		ID:    strings.TrimSpace(body.text("id")),
		Name:  body.text("name"),
		Style: style,
	})
	if err != nil {
		return formatStoreError(err)
	}
	formats, err := s.listExportFormats()
	if err != nil {
		return fail(asFault(err))
	}
	return reply(jsjson.NewObj().
		SetBool("ok", true).
		Set("format", formatNode(saved)).
		Set("formats", formatsNode(formats)))
}

// handleExamFormatDelete 删除一条自定义导出格式；内置格式不可删。
func (s *Server) handleExamFormatDelete(session *auth.Session, body *requestBody) routeResult {
	if !session.IsAdmin {
		return reject(http.StatusForbidden, "只有管理员可以修改导出格式")
	}
	if s.exam.Formats == nil {
		return fail(asFault(errors.New("导出格式存储未装配")))
	}

	if err := s.exam.Formats.Delete(strings.TrimSpace(body.text("id"))); err != nil {
		return formatStoreError(err)
	}
	formats, err := s.listExportFormats()
	if err != nil {
		return fail(asFault(err))
	}
	return reply(jsjson.NewObj().
		SetBool("ok", true).
		Set("formats", formatsNode(formats)))
}
