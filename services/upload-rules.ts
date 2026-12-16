import type { UploadCheckResult, UploadRules } from "../types/homework";

/**
 * 小程序侧的默认上传规则。
 *
 * 网页端的规则由管理员在课程页改、存在服务端的运行数据目录里；小程序读不到那个文件，也不该
 * 为此申请备案域名，所以这里保留一份同值副本。两边必须一致：`scripts/miniprogram-homework.test.ts`
 * 会比对扩展名、大小上限与正则来源，改漂了会失败。
 */
export function defaultUploadRules(): UploadRules {
  return {
    allowedExtensions: [".pdf", ".docx"],
    maxSizeMb: 10,
    filenamePattern: "^[^_\\\\/]+_[^_\\\\/]+_[a-z]{2}\\.(?:pdf|docx)$",
    filenameHint: "学号_姓名_课程代码，例如 2023010101_张三_py.pdf",
  };
}

/** 界面展示用的规则文案；规则本身仍是 `UploadRules`，这里只做拼接。 */
export function describeUploadRules(rules: UploadRules): {
  extensionsText: string;
  maxSizeText: string;
  filenameHint: string;
} {
  return {
    extensionsText: rules.allowedExtensions.join("、"),
    maxSizeText: `${rules.maxSizeMb} MB`,
    filenameHint: rules.filenameHint,
  };
}

/** 文件名长度上限：ReDoS 的燃料是长输入，两端都先封顶再跑管理员配置的正则。 */
export const MAX_FILENAME_CHARS = 200;

/**
 * 上传校验的唯一实现：网页端在服务端调它，小程序在上传前调它。
 *
 * 用 lastIndexOf 而不是 path.extname：小程序里没有 path 模块；纯文件名下两者的边界行为一致
 * （`.pdf` 这种「只有扩展名」的名字算无扩展名）。
 */
export function checkUploadFile(
  fileName: string,
  sizeBytes: number,
  rules: UploadRules,
): UploadCheckResult {
  const name = String(fileName || "");
  const base = name.split(/[\\/]/).pop() || "";

  // 只接受纯文件名：挡掉 ../ 与带目录的写法。
  if (!base || base !== name || base === "." || base === "..") {
    return { ok: false, error: "文件名不合法", extension: "", safeName: "" };
  }

  const dotIndex = base.lastIndexOf(".");
  const extension = dotIndex > 0 ? base.slice(dotIndex).toLowerCase() : "";

  if (rules.allowedExtensions.indexOf(extension) < 0) {
    return {
      ok: false,
      error: `不支持的文件格式 ${extension || "（无扩展名）"}，仅允许 ${rules.allowedExtensions.join("、")}`,
      extension,
      safeName: base,
    };
  }

  const size = Number(sizeBytes) || 0;
  if (size > rules.maxSizeMb * 1024 * 1024) {
    return {
      ok: false,
      error: `文件超过 ${rules.maxSizeMb} MB 上限`,
      extension,
      safeName: base,
    };
  }

  if (base.length > MAX_FILENAME_CHARS) {
    return {
      ok: false,
      error: `文件名过长（最多 ${MAX_FILENAME_CHARS} 个字符）`,
      extension,
      safeName: base,
    };
  }

  if (rules.filenamePattern && !new RegExp(rules.filenamePattern).test(base)) {
    return {
      ok: false,
      error: rules.filenameHint ? `文件名不符合要求：${rules.filenameHint}` : "文件名不符合要求",
      extension,
      safeName: base,
    };
  }

  return {
    ok: true,
    error: "",
    extension,
    // 落盘 / 落云存储前把非法字符换成下划线，避免路径里出现奇怪字符。
    safeName: base.replace(/[\\/:*?"<>|\s]+/g, "_"),
  };
}

/** 小程序侧入口：规则与校验逻辑都和网页端共用，不再各留一份副本。 */
export function checkHomeworkFile(
  fileName: string,
  sizeBytes: number,
  rules: UploadRules,
): UploadCheckResult {
  return checkUploadFile(fileName, sizeBytes, rules);
}

/** 文件大小的可读文本，与网页端列表里的写法保持一致（1 MB 以上用 MB）。 */
export function describeFileSize(sizeBytes: number): string {
  const size = Number(sizeBytes) || 0;
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`;

  return `${Math.max(1, Math.round(size / 1024))} KB`;
}
