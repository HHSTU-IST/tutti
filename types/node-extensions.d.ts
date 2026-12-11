// Node 侧从 JS 迁移来的代码给 Error 挂了 status/code 等自定义字段（HTTP 错误、CLI 错误）。
// 这些字段运行时一直存在，只是 JS 里没有类型声明；集中在这里补齐，避免每个 catch 都写断言。
interface Error {
  status?: number;
  code?: string;
  body?: unknown;
  // 运行时的 Node 22 早就支持 `new Error(msg, { cause })`（V8 19 / Node 16.9+），
  // 但本仓库的 target 还是 ES2020，lib 里 Error 没有 cause。补上类型，重抛时才能把
  // 根因带下去，而不是只把 error.message 拼进一句话、把原始错误丢掉。
  cause?: unknown;
}

interface ErrorConstructor {
  new (message?: string, options?: { cause?: unknown }): Error;
  (message?: string, options?: { cause?: unknown }): Error;
}

// 浏览器前端 el() 返回的元素在 JS 里直接当输入框/button 用；这里给出常见的表单元素字段。
// 只用于 web/public/app.ts 的编译期检查，运行时行为不变。
interface HTMLElement {
  value?: string;
  accept?: string;
  files?: FileList | null;
  disabled?: boolean;
  // 试卷预览用的是 iframe，el() 拿到的是 HTMLElement，只有 src 这一个字段要补。
  src?: string;
}
