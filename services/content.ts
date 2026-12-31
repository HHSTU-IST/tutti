/**
 * 题目正文里的图片约定：`![图](images/408-2024-4-1.png)`，路径相对 `data/` 目录。
 * 题库真源（data/topic-*.ts）只存这段 markdown 文本，不存 HTML；两端渲染时各按
 * 自己的资源根把 `images/...` 解析成可访问地址（网页 `/images/...`，
 * 小程序 `/images/<课程>/images/...`——小程序按课程拆了分包，图片随课程分包下发）。
 */
export interface ContentTextSegment {
  kind: "text";
  text: string;
}

export interface ContentImageSegment {
  kind: "image";
  /** 已按调用方传入的 resolveImage 解析过的可访问地址；未传时保持 `images/...` 原样。 */
  src: string;
  alt: string;
}

export type ContentSegment = ContentTextSegment | ContentImageSegment;

const IMAGE_TOKEN = /!\[([^\]]*)\]\(([^)\s]+)\)/g;

/** 把一段含图片标记的正文切成「文本 / 图片」片段，供网页与小程序逐段渲染。 */
export function parseContentSegments(
  text: string,
  resolveImage?: (src: string) => string,
): ContentSegment[] {
  const source = String(text || "");
  const segments: ContentSegment[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  IMAGE_TOKEN.lastIndex = 0;

  while ((match = IMAGE_TOKEN.exec(source))) {
    if (match.index > cursor) {
      segments.push({ kind: "text", text: source.slice(cursor, match.index) });
    }
    const rawSrc = match[2];
    segments.push({
      kind: "image",
      src: resolveImage ? resolveImage(rawSrc) : rawSrc,
      alt: match[1] || "图",
    });
    cursor = match.index + match[0].length;
  }

  if (cursor < source.length) {
    segments.push({ kind: "text", text: source.slice(cursor) });
  }
  return segments;
}

/** 收集正文引用的图片相对路径（去重、保持出现顺序），供题库校验与导出使用。 */
export function collectContentImages(text: string): string[] {
  const source = String(text || "");
  const seen = new Set<string>();
  const result: string[] = [];
  let match: RegExpExecArray | null;
  IMAGE_TOKEN.lastIndex = 0;

  while ((match = IMAGE_TOKEN.exec(source))) {
    if (!seen.has(match[2])) {
      seen.add(match[2]);
      result.push(match[2]);
    }
  }
  return result;
}

/** 去掉图片标记、只保留可读文字（读屏标签、纯文本导出、错题去重键等场合用）。 */
export function stripContentImages(text: string): string {
  return String(text || "")
    .replace(IMAGE_TOKEN, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** 小程序分包根目录名：每个课程一个分包 `images/<课程>/`（由 scripts/build-miniprogram-packages.ts 生成）。 */
export const MINIPROGRAM_PACKAGE_ROOT = "images";

/**
 * 小程序端资源根：题库里的 `images/x.png` 属于当前课程的分包，落在 `<包根>/<课程>/images/x.png`
 * （包根即 `images`，完整路径 `/images/<课程>/images/x.png`）。
 * 微信规定主包与其它分包都不能使用该分包资源，所以课程 id 必须由调用方带上。
 */
export function resolveMiniProgramImage(src: string, courseId: string): string {
  return src.startsWith("images/") ? `/${MINIPROGRAM_PACKAGE_ROOT}/${courseId}/${src}` : src;
}
