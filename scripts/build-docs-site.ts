#!/usr/bin/env node
// 把 README 与 docs/ 渲染成可托管的静态文档站。
//
// 为什么 Pages 上放的是文档而不是应用：网页端是有状态的 Node 服务（会话落盘、上传落盘、
// 组卷答案只在进程内存里且要求会话粘滞），而 GitHub Pages 只发静态文件、不跑进程。
// 所以本脚本产出的是一份零依赖的文档站：项目说明 / 开发文档 / 试卷设计。
//
// 构建期唯一的外部依赖是 pandoc：仓库现有的 CI 为了 docx 导出测试已经装了它，
// 这里不新增任何 npm 包（本项目没有 lockfile，多一个依赖就多一处漂移）。
// 用法：node scripts/build-docs-site.ts [输出目录]，默认输出 _site/。
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const OUT = path.resolve(process.argv[2] || path.join(ROOT, "_site"));

// 页面全部平铺在站点根目录：CSS 与图片只需要一份相对路径，跨文档链接也不用再算 ../。
// title/body/ids 在渲染阶段补上，这里先给初值，免得 typecheck 把它们看成不存在的属性。
const PAGES = [
  { src: "README.md", out: "index.html", nav: "项目说明" },
  { src: "docs/development.md", out: "development.html", nav: "开发文档" },
  { src: "docs/design.md", out: "design.html", nav: "试卷智能体" },
].map((page) => ({ ...page, title: "", body: "", ids: { exact: new Set(), byKey: new Map() } }));
// 随站点一起发布的静态资源目录（文档里引用的截图等）。
const COPIED_DIRS = ["assets"];

function fail(message) {
  console.error(`[docs] ${message}`);
  process.exit(1);
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function toPosix(p) {
  return p.split(path.sep).join("/");
}

// 源码文件（不在站点里的那些）改指向仓库里的固定链接；Actions 里用环境变量，本机退回 git remote。
function sourceBlobBase() {
  const repo = process.env.GITHUB_REPOSITORY;
  if (repo) {
    return `https://github.com/${repo}/blob/${process.env.GITHUB_SHA || "master"}`;
  }
  const remote = spawnSync("git", ["remote", "get-url", "origin"], {
    cwd: ROOT,
    encoding: "utf8",
  }).stdout;
  const matched = (remote || "").trim().match(/github\.com[:/](.+?)(?:\.git)?$/);
  if (!matched) return "";
  const branch =
    spawnSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd: ROOT,
      encoding: "utf8",
    }).stdout?.trim() || "master";
  return `https://github.com/${matched[1]}/blob/${branch}`;
}

const BLOB_BASE = sourceBlobBase();

function runPandoc(mdPath) {
  const candidates = [process.env.PANDOC_BIN, "pandoc", "C:\\Scoop\\shims\\pandoc.exe"].filter(
    Boolean,
  );
  for (const bin of candidates) {
    const result = spawnSync(bin, ["-f", "gfm", "-t", "html5", "--wrap=none", mdPath], {
      encoding: "utf8",
      cwd: ROOT,
    });
    if (result.error) continue;
    if (result.status !== 0) {
      fail(`pandoc 渲染 ${toPosix(path.relative(ROOT, mdPath))} 失败：${result.stderr}`);
    }
    return result.stdout;
  }
  return fail(
    "找不到 pandoc。CI 的 ubuntu runner 里 apt-get install -y pandoc；本机可 scoop install pandoc，或用 PANDOC_BIN 指定绝对路径。",
  );
}

// GitHub 与 pandoc 的标题锚点规则不一致（大小写、全角括号、空格处理都有差异）。
// 精确匹配不上时，把两边都收敛成"只留字母数字与中日韩文字"再比一次，
// 这样文档里按 GitHub 习惯写的锚点在自建站点上照样能跳，不用改文档。
function slugKey(text) {
  return decodeURIComponent(String(text))
    .toLowerCase()
    .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af_-]+/g, "");
}

function collectIds(html) {
  const exact = new Set();
  const byKey = new Map();
  for (const match of html.matchAll(/\bid="([^"]+)"/g)) {
    exact.add(match[1]);
    if (!byKey.has(slugKey(match[1]))) byKey.set(slugKey(match[1]), match[1]);
  }
  return { exact, byKey };
}

function firstHeading(mdText, fallback) {
  const match = mdText.match(/^#\s+(.+)$/m);
  return match ? match[1].trim() : fallback;
}

const CSS = `:root {
  color-scheme: light dark;
  --fg: #1f2328; --muted: #59636e; --line: #d1d9e0; --bg: #ffffff; --panel: #f6f8fa; --accent: #0969da;
}
@media (prefers-color-scheme: dark) {
  :root { --fg: #e6edf3; --muted: #9198a1; --line: #3d444d; --bg: #0d1117; --panel: #151b23; --accent: #409cff; }
}
* { box-sizing: border-box; }
body {
  margin: 0; background: var(--bg); color: var(--fg);
  font: 16px/1.75 -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif;
}
.layout { display: flex; align-items: flex-start; gap: 0; max-width: 1180px; margin: 0 auto; }
nav {
  position: sticky; top: 0; flex: 0 0 232px; padding: 24px 14px; align-self: stretch;
  border-right: 1px solid var(--line);
}
nav .brand { display: block; font-weight: 700; margin-bottom: 14px; color: var(--fg); text-decoration: none; }
nav a { display: block; padding: 7px 10px; border-radius: 6px; color: var(--muted); text-decoration: none; }
nav a:hover { background: var(--panel); color: var(--accent); }
nav a.active { background: var(--panel); color: var(--accent); font-weight: 600; }
main { flex: 1 1 auto; min-width: 0; padding: 32px 44px 96px; }
main > :first-child { margin-top: 0; }
h1, h2, h3 { line-height: 1.35; margin: 1.9em 0 .7em; }
h1 { font-size: 1.9em; border-bottom: 1px solid var(--line); padding-bottom: .3em; }
h2 { font-size: 1.4em; border-bottom: 1px solid var(--line); padding-bottom: .25em; }
a { color: var(--accent); }
code {
  font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace;
  font-size: .92em; background: var(--panel); padding: .15em .35em; border-radius: 4px;
}
pre { background: var(--panel); padding: 14px 16px; border-radius: 8px; overflow: auto; }
pre code { background: none; padding: 0; }
table { border-collapse: collapse; width: 100%; margin: 1em 0; display: block; overflow: auto; }
th, td { border: 1px solid var(--line); padding: 7px 11px; text-align: left; }
th { background: var(--panel); }
blockquote { margin: 1em 0; padding: .2em 1em; border-left: 4px solid var(--line); color: var(--muted); }
img { max-width: 100%; height: auto; }
footer {
  color: var(--muted); font-size: 13px; margin-top: 56px;
  border-top: 1px solid var(--line); padding-top: 16px;
}
@media (max-width: 780px) {
  .layout { display: block; }
  nav { position: static; width: auto; border-right: 0; border-bottom: 1px solid var(--line); display: flex; flex-wrap: wrap; gap: 4px; }
  nav .brand { width: 100%; margin-bottom: 6px; }
  main { padding: 20px 18px 64px; }
}
`;

function main() {
  for (const page of PAGES) {
    const abs = path.join(ROOT, page.src);
    if (!fs.existsSync(abs)) fail(`缺少文档源文件：${page.src}`);
    page.title = firstHeading(fs.readFileSync(abs, "utf8"), page.nav);
    page.body = runPandoc(abs);
    page.ids = collectIds(page.body);
  }

  const report = { externalized: new Set(), healed: new Set(), broken: new Set() };

  // 锚点校正：先看目标页里有没有这个 id，没有就按归一化后的键找一个等价 id。
  const fixAnchor = (fromPage, targetPage, anchor) => {
    if (!anchor) return "";
    if (targetPage.ids.exact.has(anchor)) return anchor;
    const healed = targetPage.ids.byKey.get(slugKey(anchor));
    if (healed) {
      report.healed.add(`${targetPage.out}#${anchor} → #${healed}`);
      return healed;
    }
    report.broken.add(`${fromPage.out} → ${targetPage.out}#${anchor}（目标页里没有这个标题）`);
    return anchor;
  };

  const pageBySource = new Map(PAGES.map((p) => [p.src, p]));

  const rewrite = (html, page) =>
    html.replace(/(href|src)="([^"]*)"/g, (whole, attr, value) => {
      if (attr === "href" && value.startsWith("#")) {
        return `href="#${fixAnchor(page, page, value.slice(1))}"`;
      }
      if (/^(https?:|mailto:|tel:|data:)/i.test(value)) return whole;

      const hashAt = value.indexOf("#");
      const file = hashAt === -1 ? value : value.slice(0, hashAt);
      const anchor = hashAt === -1 ? "" : value.slice(hashAt + 1);
      if (!file) return whole;

      // 站内文档链接：*.md → 对应的 *.html
      if (/\.md$/i.test(file)) {
        const rel = toPosix(path.normalize(path.join(path.dirname(page.src), file)));
        const target = pageBySource.get(rel);
        if (!target) {
          report.broken.add(`${page.out} → ${value}（不在发布清单里）`);
          return whole;
        }
        // 没有锚点时别硬拼一个 '#'：那会让浏览器把页面重新滚到顶部，链接也不干净。
        const fixed = fixAnchor(page, target, anchor);
        return `${attr}="${target.out}${fixed ? `#${fixed}` : ""}"`;
      }

      const abs = path.resolve(ROOT, path.dirname(page.src), file);
      const rel = toPosix(path.relative(ROOT, abs));
      const insideRepo = rel && !rel.startsWith("..") && !path.isAbsolute(rel);

      // 随站点复制的资源保持相对路径（页面都平铺在根目录，仓库相对路径即站点相对路径）。
      if (insideRepo && COPIED_DIRS.some((dir) => rel === dir || rel.startsWith(`${dir}/`))) {
        if (!fs.existsSync(abs)) report.broken.add(`${page.out} → ${value}（资源不存在）`);
        return `${attr}="${rel}"`;
      }

      // 其余都是源码引用（../types/quiz-bank.ts 之类）：Pages 上没有这些文件，改指仓库。
      if (insideRepo && BLOB_BASE) {
        report.externalized.add(rel);
        return `${attr}="${BLOB_BASE}/${rel}${anchor ? `#${anchor}` : ""}"`;
      }

      report.broken.add(`${page.out} → ${value}（既不在站内也无法指向仓库）`);
      return whole;
    });

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT, "assets"), { recursive: true });
  for (const dir of COPIED_DIRS) {
    const abs = path.join(ROOT, dir);
    if (fs.existsSync(abs)) fs.cpSync(abs, path.join(OUT, dir), { recursive: true });
  }
  fs.writeFileSync(path.join(OUT, "assets", "site.css"), CSS, "utf8");

  const navFor = (page) =>
    PAGES.map(
      (p) =>
        `      <a href="${p.out}"${p === page ? ' class="active" aria-current="page"' : ""}>${escapeHtml(p.nav)}</a>`,
    ).join("\n");

  const builtAt = new Date().toISOString().slice(0, 16).replace("T", " ");
  const commit = process.env.GITHUB_SHA || "";

  for (const page of PAGES) {
    const body = rewrite(page.body, page);
    const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(page.title)} · tutti 刷题助手</title>
<meta name="description" content="tutti 刷题助手（网页版 + 微信小程序）${page.nav}">
<link rel="stylesheet" href="assets/site.css">
</head>
<body>
<div class="layout">
<nav>
  <a class="brand" href="index.html">tutti · 刷题助手</a>
${navFor(page)}
</nav>
<main>
${body}
<footer>本页由 GitHub Actions 从仓库 Markdown 自动生成，构建于 ${builtAt}${commit ? ` · ${commit.slice(0, 7)}` : ""}。网页版服务端需自行部署（见开发文档）。</footer>
</main>
</div>
</body>
</html>
`;
    fs.writeFileSync(path.join(OUT, page.out), html, "utf8");
  }

  // 收尾自查：产出的页面里不该再有任何 *.md 链接，也不该有指向不存在页面的站内链接。
  const leftovers = [];
  for (const page of PAGES) {
    const html = fs.readFileSync(path.join(OUT, page.out), "utf8");
    for (const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      const value = match[1];
      if (/\.md($|#)/i.test(value)) leftovers.push(`${page.out} 仍留有 md 链接：${value}`);
      if (/^[\w.-]+\.html/.test(value) && !PAGES.some((p) => value.startsWith(p.out))) {
        leftovers.push(`${page.out} 指向未发布的页面：${value}`);
      }
    }
  }
  if (leftovers.length) fail(leftovers.join("\n[docs] "));

  console.log(`[docs] 生成 ${PAGES.length} 个页面 → ${toPosix(path.relative(ROOT, OUT))}/`);
  for (const page of PAGES) console.log(`[docs]   ${page.out}  ← ${page.src}`);
  if (report.externalized.size) {
    console.log(
      `[docs] ${report.externalized.size} 处源码引用改指仓库：${[...report.externalized].slice(0, 6).join(", ")}${report.externalized.size > 6 ? " …" : ""}`,
    );
  }
  if (report.healed.size) console.log(`[docs] 锚点按 pandoc 规则校正 ${report.healed.size} 处`);
  for (const item of report.healed) console.log(`[docs]   ${item}`);
  if (report.broken.size) {
    console.warn(`[docs] 有 ${report.broken.size} 处链接需要人工确认：`);
    for (const item of report.broken) console.warn(`[docs]   ${item}`);
  }
  if (report.broken.size) fail("存在失效的站内链接，见上面清单");
}

main();
