#!/usr/bin/env node
"use strict";

// Node.js DOCX exporter: Markdown normalization, pandoc conversion and OOXML rewriting.
// Reads a Markdown exam, normalizes it, converts with pandoc, then rewrites the
// resulting OOXML package to apply the fixed paper typography defined in
// templates/export.json. No Python runtime is required.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { DOMParser, XMLSerializer, DOMImplementation } = require("@xmldom/xmldom");
const JSZip = require("jszip");

const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG_REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const CT_NS = "http://schemas.openxmlformats.org/package/2006/content-types";
const XML_NS = "http://www.w3.org/XML/1998/namespace";

const ROOT = path.resolve(__dirname, "..");
const EXPORT_CONFIG_PATH = path.join(ROOT, "templates", "export.json");
const EXPORT_SCHEMA_PATH = path.join(ROOT, "templates", "export-schema.json");
const LATEX_REPLACEMENTS_PATH = path.join(ROOT, "templates", "latex-replace.json");
const DEFAULT_INPUT_MD = path.join(ROOT, "outputs", "ai-ml-2025-2-B.md");

const OPTION_MARKER_PATTERN = /\(([A-D])\)\s*/g;
const QUESTION_SECTION_PATTERN = /^[一二三四五六七八九十]+、/;
const SECOND_TITLE_PATTERN = /^《(?<course>[^》]+)》(?<suffix>.+)$/;
const ANSWER_BLANK_GAP_TWIPS = 200;
const OPTION_WIDTH_SAFETY = 1.06;
const OPTION_WRAP_TOLERANCE = 1.02;
const INLINE_MATH_PUNCT_PATTERN = /\$([^$\n]+)\$([，。；：,.!?）)])/g;
const INLINE_MATH_PATTERN = /\$([^$\n]+)\$/g;
const MATRIX_ENV_PATTERN = /\\begin\{((?:b|p|v|B|V)?matrix)\}([\s\S]*?)\\end\{\1\}/g;
const MATRIX_DELIMITERS = {
  b: ["[", "]"],
  p: ["(", ")"],
  v: ["|", "|"],
  B: ["{", "}"],
  V: ["‖", "‖"],
  "": ["[", "]"],
};
const SCRIPT_TOKEN_PATTERN = /([A-Za-z]+)_([A-Za-z0-9]+)|([A-Za-z0-9()]+)\^([A-Za-z0-9]+)/g;

const PPR_CHILD_ORDER = [
  "pStyle",
  "keepNext",
  "keepLines",
  "pageBreakBefore",
  "framePr",
  "widowControl",
  "numPr",
  "suppressLineNumbers",
  "pBdr",
  "shd",
  "tabs",
  "suppressAutoHyphens",
  "kinsoku",
  "wordWrap",
  "overflowPunct",
  "topLinePunct",
  "autoSpaceDE",
  "autoSpaceDN",
  "bidi",
  "adjustRightInd",
  "snapToGrid",
  "spacing",
  "ind",
  "contextualSpacing",
  "mirrorIndents",
  "suppressOverlap",
  "jc",
  "textDirection",
  "textAlignment",
  "textboxTightWrap",
  "outlineLvl",
  "divId",
  "cnfStyle",
  "rPr",
  "sectPr",
  "pPrChange",
];
const PPR_CHILD_RANK = new Map(PPR_CHILD_ORDER.map((name, index) => [name, index]));

let EXPORT_CONFIG = loadExportConfig();
let LATEX_REPLACEMENTS = loadLatexReplacements();

// ---------------------------------------------------------------------------
// XML helpers (xmldom works with namespaceURI + localName, mirroring ElementTree)
// ---------------------------------------------------------------------------

function isElement(node) {
  return Boolean(node) && node.nodeType === 1;
}

function childElements(parent) {
  const out = [];
  for (let node = parent.firstChild; node; node = node.nextSibling) {
    if (isElement(node)) out.push(node);
  }
  return out;
}

function findChild(parent, ns, local) {
  if (!parent) return null;
  for (let node = parent.firstChild; node; node = node.nextSibling) {
    if (isElement(node) && node.namespaceURI === ns && node.localName === local) return node;
  }
  return null;
}

function findChildW(parent, local) {
  return findChild(parent, W_NS, local);
}

function findAll(parent, ns, local) {
  const out = [];
  if (!parent) return out;
  for (const node of childElements(parent)) {
    if (node.namespaceURI === ns && node.localName === local) out.push(node);
  }
  return out;
}

function findAllW(parent, local) {
  return findAll(parent, W_NS, local);
}

function findAllDeep(parent, ns, local) {
  const out = [];
  if (!parent) return out;
  const walk = (node) => {
    for (const child of childElements(node)) {
      if (child.namespaceURI === ns && child.localName === local) out.push(child);
      walk(child);
    }
  };
  walk(parent);
  return out;
}

function findAllDeepW(parent, local) {
  return findAllDeep(parent, W_NS, local);
}

function createW(doc, local) {
  return doc.createElementNS(W_NS, `w:${local}`);
}

function createNs(doc, ns, qualifiedName) {
  return doc.createElementNS(ns, qualifiedName);
}

function setWAttr(el, local, value) {
  el.setAttributeNS(W_NS, `w:${local}`, String(value));
}

function getWAttr(el, local) {
  return el.getAttributeNS(W_NS, local);
}

function hasWAttr(el, local) {
  return el.hasAttributeNS(W_NS, local);
}

function removeWAttr(el, local) {
  el.removeAttributeNS(W_NS, local);
}

function setRAttr(el, local, value) {
  el.setAttributeNS(R_NS, `r:${local}`, String(value));
}

function setPlainAttr(el, name, value) {
  el.setAttribute(String(name), String(value));
}

function getPlainAttr(el, name) {
  return el.getAttribute(String(name));
}

function getText(el) {
  return el ? el.textContent || "" : "";
}

function setText(el, value) {
  el.appendChild(el.ownerDocument.createTextNode(String(value)));
}

function parseXml(text, label) {
  let fatal = null;
  const doc = new DOMParser({
    onError: (level, message) => {
      if (level === "error" || level === "fatalError") fatal = fatal || message;
    },
  }).parseFromString(text, "text/xml");
  if (fatal || !doc || !doc.documentElement) {
    throw new Error(`${label} XML 解析失败${fatal ? `: ${fatal}` : ""}`);
  }
  return doc;
}

function serializeXml(doc) {
  // xmldom keeps the original declaration node on parsed documents; strip it
  // before emitting one canonical declaration, otherwise Word sees two.
  const body = new XMLSerializer().serializeToString(doc).replace(/^\s*<\?xml[^?]*\?>\s*/, "");
  return `<?xml version='1.0' encoding='utf-8'?>\n${body}`;
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

function loadJson(filePath, label) {
  if (!fs.existsSync(filePath)) throw new Error(`Missing ${label}: ${filePath}`);
  const value = JSON.parse(fs.readFileSync(filePath, "utf8"));
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${label} must be a JSON object`);
  }
  return value;
}

function validateConfig(node, schema, configPath = "") {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) {
    if (node === null || node === undefined) {
      throw new Error(`Missing export config key: ${configPath}`);
    }
    return;
  }
  if (!node || typeof node !== "object" || Array.isArray(node)) {
    throw new TypeError(`Expected dict at ${configPath}, got ${typeof node}`);
  }
  for (const [key, childSchema] of Object.entries(schema)) {
    const childPath = configPath ? `${configPath}.${key}` : key;
    if (!(key in node)) throw new Error(`Missing export config key: ${childPath}`);
    validateConfig(node[key], childSchema, childPath);
  }
}

function loadExportConfig() {
  const config = loadJson(EXPORT_CONFIG_PATH, "export config");
  validateConfig(config, loadJson(EXPORT_SCHEMA_PATH, "export schema"));
  return config;
}

function loadLatexReplacements() {
  const config = loadJson(LATEX_REPLACEMENTS_PATH, "LaTeX replacements config");
  for (const key of ["normalizeMathMarkdown", "latexInlineReadable"]) {
    if (!config[key] || typeof config[key] !== "object" || Array.isArray(config[key])) {
      throw new Error(`Missing LaTeX replacements config key: ${key}`);
    }
  }
  return config;
}

function styleCfg(role) {
  return EXPORT_CONFIG.styles[role];
}

function headingStyleId(level) {
  return `Heading${level}`;
}

function headingLevelFromStyle(styleId) {
  if (typeof styleId !== "string" || !styleId.startsWith("Heading")) return null;
  const suffix = styleId.slice("Heading".length);
  return /^\d+$/.test(suffix) ? Number(suffix) : null;
}

// ---------------------------------------------------------------------------
// Formatting primitives
// ---------------------------------------------------------------------------

function setFont(rpr, fontCfg, bold = false) {
  let rfonts = findChildW(rpr, "rFonts");
  if (!rfonts) {
    rfonts = createW(rpr.ownerDocument, "rFonts");
    rpr.appendChild(rfonts);
  }
  setWAttr(rfonts, "ascii", fontCfg.latin);
  setWAttr(rfonts, "hAnsi", fontCfg.latin);
  setWAttr(rfonts, "cs", fontCfg.latin);
  setWAttr(rfonts, "eastAsia", fontCfg.eastAsia);
  setWAttr(rfonts, "hint", "eastAsia");

  let sz = findChildW(rpr, "sz");
  if (!sz) {
    sz = createW(rpr.ownerDocument, "sz");
    rpr.appendChild(sz);
  }
  setWAttr(sz, "val", fontCfg.sizeHalfPoints);

  let szcs = findChildW(rpr, "szCs");
  if (!szcs) {
    szcs = createW(rpr.ownerDocument, "szCs");
    rpr.appendChild(szcs);
  }
  setWAttr(szcs, "val", fontCfg.sizeHalfPoints);

  let lang = findChildW(rpr, "lang");
  if (!lang) {
    lang = createW(rpr.ownerDocument, "lang");
    rpr.appendChild(lang);
  }
  setWAttr(lang, "eastAsia", "zh-CN");

  const existingBold = findChildW(rpr, "b");
  if (bold) {
    const node = existingBold || createW(rpr.ownerDocument, "b");
    setWAttr(node, "val", "1");
    if (!existingBold) rpr.appendChild(node);
  } else if (existingBold) {
    rpr.removeChild(existingBold);
  }
}

function setColor(rpr, value = "000000") {
  let color = findChildW(rpr, "color");
  if (!color) {
    color = createW(rpr.ownerDocument, "color");
    rpr.appendChild(color);
  }
  setWAttr(color, "val", value);
  for (const themeAttr of ["themeColor", "themeShade", "themeTint"]) {
    if (hasWAttr(color, themeAttr)) removeWAttr(color, themeAttr);
  }
}

function ensurePpr(parent) {
  let ppr = findChildW(parent, "pPr");
  if (!ppr) {
    ppr = createW(parent.ownerDocument, "pPr");
    parent.appendChild(ppr);
  }
  return ppr;
}

function ensureRpr(parent) {
  let rpr = findChildW(parent, "rPr");
  if (!rpr) {
    rpr = createW(parent.ownerDocument, "rPr");
    parent.appendChild(rpr);
  }
  return rpr;
}

function normalizePprOrder(ppr) {
  const children = childElements(ppr);
  const ordered = children.slice().sort((a, b) => {
    const ra = PPR_CHILD_RANK.has(a.localName)
      ? PPR_CHILD_RANK.get(a.localName)
      : PPR_CHILD_ORDER.length;
    const rb = PPR_CHILD_RANK.has(b.localName)
      ? PPR_CHILD_RANK.get(b.localName)
      : PPR_CHILD_ORDER.length;
    return ra - rb;
  });
  if (ordered.some((node, index) => node !== children[index])) {
    for (const node of children) ppr.removeChild(node);
    for (const node of ordered) ppr.appendChild(node);
  }
}

function setSpacing(ppr, { before = 0, after = 0, line = 240, lineRule = "auto" } = {}) {
  let spacing = findChildW(ppr, "spacing");
  if (!spacing) {
    spacing = createW(ppr.ownerDocument, "spacing");
    ppr.appendChild(spacing);
  }
  setWAttr(spacing, "before", before);
  setWAttr(spacing, "after", after);
  setWAttr(spacing, "line", line);
  setWAttr(spacing, "lineRule", lineRule);
}

function spacingKwargs(cfg) {
  const out = { lineRule: "auto" };
  for (const key of ["before", "after", "line"]) if (key in cfg) out[key] = cfg[key];
  if ("lineRule" in cfg) out.lineRule = cfg.lineRule;
  return out;
}

function setAlignment(ppr, value) {
  let jc = findChildW(ppr, "jc");
  if (!jc) {
    jc = createW(ppr.ownerDocument, "jc");
    ppr.appendChild(jc);
  }
  setWAttr(jc, "val", value);
}

function setIndent(ppr, { left = 0, firstLine = 0, hanging = 0, firstLineChars }: any = {}) {
  let ind = findChildW(ppr, "ind");
  if (!ind) {
    ind = createW(ppr.ownerDocument, "ind");
    ppr.appendChild(ind);
  }
  setWAttr(ind, "left", left);
  setWAttr(ind, "firstLine", firstLine);
  setWAttr(ind, "hanging", hanging);
  if (firstLineChars) {
    setWAttr(ind, "firstLineChars", firstLineChars);
  } else if (hasWAttr(ind, "firstLineChars")) {
    removeWAttr(ind, "firstLineChars");
  }
}

function dropListNumbering(ppr) {
  const numPr = findChildW(ppr, "numPr");
  if (numPr) ppr.removeChild(numPr);
}

function setTableAlignment(table, value) {
  let tblPr = findChildW(table, "tblPr");
  if (!tblPr) {
    tblPr = createW(table.ownerDocument, "tblPr");
    table.appendChild(tblPr);
  }
  let jc = findChildW(tblPr, "jc");
  if (!jc) {
    jc = createW(table.ownerDocument, "jc");
    tblPr.appendChild(jc);
  }
  setWAttr(jc, "val", value);
}

function setTableBorders(table, style) {
  let tblPr = findChildW(table, "tblPr");
  if (!tblPr) {
    tblPr = createW(table.ownerDocument, "tblPr");
    table.appendChild(tblPr);
  }
  let tblBorders = findChildW(tblPr, "tblBorders");
  if (!tblBorders) {
    tblBorders = createW(table.ownerDocument, "tblBorders");
    tblPr.appendChild(tblBorders);
  }
  const borderVal =
    String(style).toLowerCase() === "none" || String(style).toLowerCase() === "nil" ? "nil" : style;
  for (const side of ["top", "left", "bottom", "right", "insideH", "insideV"]) {
    let border = findChildW(tblBorders, side);
    if (!border) {
      border = createW(table.ownerDocument, side);
      tblBorders.appendChild(border);
    }
    setWAttr(border, "val", borderVal);
    setWAttr(border, "sz", "8");
    setWAttr(border, "space", "0");
    setWAttr(border, "color", "auto");
  }
  if (borderVal === "nil") {
    for (const cell of findAllDeepW(table, "tc")) {
      let tcPr = findChildW(cell, "tcPr");
      if (!tcPr) {
        tcPr = createW(cell.ownerDocument, "tcPr");
        cell.appendChild(tcPr);
      }
      let tcBorders = findChildW(tcPr, "tcBorders");
      if (!tcBorders) {
        tcBorders = createW(cell.ownerDocument, "tcBorders");
        tcPr.appendChild(tcBorders);
      }
      for (const side of ["top", "left", "bottom", "right"]) {
        let border = findChildW(tcBorders, side);
        if (!border) {
          border = createW(cell.ownerDocument, side);
          tcBorders.appendChild(border);
        }
        setWAttr(border, "val", "nil");
      }
    }
  }
}

function applyTextFormat(parent, fontCfg) {
  const rpr = ensureRpr(parent);
  setFont(rpr, fontCfg, Boolean(fontCfg.bold));
  setColor(rpr);
}

function applyParagraphFormat(
  parent,
  fontCfg,
  spacingCfg,
  { alignment = null, indentCfg = null, before = null, after = null } = {},
) {
  const ppr = ensurePpr(parent);
  setSpacing(ppr, {
    before: before === null ? spacingCfg.before : before,
    after: after === null ? spacingCfg.after : after,
    line: spacingCfg.line,
    lineRule: spacingCfg.lineRule || "auto",
  });
  if (alignment !== null && alignment !== undefined) setAlignment(ppr, alignment);
  if (indentCfg) {
    setIndent(ppr, {
      left: indentCfg.left || 0,
      firstLine: indentCfg.firstLine || 0,
      hanging: indentCfg.hanging || 0,
      firstLineChars: indentCfg.firstLineChars,
    });
  }
  applyTextFormat(parent, fontCfg);
  normalizePprOrder(ppr);
}

// ---------------------------------------------------------------------------
// Paragraph text rebuilding
// ---------------------------------------------------------------------------

function paragraphText(paragraph) {
  return findAllDeepW(paragraph, "t").map(getText).join("").trim();
}

function stripRuns(paragraph) {
  for (const child of childElements(paragraph)) {
    if (child.namespaceURI === W_NS && child.localName === "r") paragraph.removeChild(child);
  }
}

function appendTextRun(paragraph, text, fontCfg) {
  if (!text) return;
  const run = createW(paragraph.ownerDocument, "r");
  paragraph.appendChild(run);
  applyTextFormat(run, fontCfg);
  const textNode = createW(paragraph.ownerDocument, "t");
  run.appendChild(textNode);
  if (/^\s/.test(text) || /\s$/.test(text)) {
    textNode.setAttributeNS(XML_NS, "xml:space", "preserve");
  }
  setText(textNode, text);
}

function setVerticalAlign(run, value) {
  const rpr = ensureRpr(run);
  let vertAlign = findChildW(rpr, "vertAlign");
  if (!vertAlign) {
    vertAlign = createW(run.ownerDocument, "vertAlign");
    rpr.appendChild(vertAlign);
  }
  setWAttr(vertAlign, "val", value);
}

function appendScriptedTextRuns(paragraph, text, fontCfg) {
  const matches = Array.from(text.matchAll(SCRIPT_TOKEN_PATTERN));
  if (!matches.length) return false;
  let cursor = 0;
  for (const match of matches) {
    const start = (match as RegExpExecArray).index;
    const end = start + match[0].length;
    if (start > cursor) appendTextRun(paragraph, text.slice(cursor, start), fontCfg);
    if (match[1] !== undefined) {
      appendTextRun(paragraph, match[1], fontCfg);
      const run = createW(paragraph.ownerDocument, "r");
      paragraph.appendChild(run);
      applyTextFormat(run, fontCfg);
      setVerticalAlign(run, "subscript");
      const node = createW(paragraph.ownerDocument, "t");
      run.appendChild(node);
      setText(node, match[2]);
    } else {
      appendTextRun(paragraph, match[3], fontCfg);
      const run = createW(paragraph.ownerDocument, "r");
      paragraph.appendChild(run);
      applyTextFormat(run, fontCfg);
      setVerticalAlign(run, "superscript");
      const node = createW(paragraph.ownerDocument, "t");
      run.appendChild(node);
      setText(node, match[4]);
    }
    cursor = end;
  }
  if (cursor < text.length) appendTextRun(paragraph, text.slice(cursor), fontCfg);
  return true;
}

function appendTabRun(paragraph, fontCfg) {
  const run = createW(paragraph.ownerDocument, "r");
  paragraph.appendChild(run);
  applyTextFormat(run, fontCfg);
  run.appendChild(createW(paragraph.ownerDocument, "tab"));
}

function splitSectionText(text) {
  const match = /^(.*?)([（(][^）)]*[）)])$/.exec(text);
  if (!match) return [text, ""];
  return [match[1].replace(/\s+$/, ""), match[2]];
}

function parseOptionSegments(text) {
  const matches = Array.from(text.matchAll(OPTION_MARKER_PATTERN));
  if (!matches.length || (matches[0] as RegExpExecArray).index !== 0) return null;
  const segments = [];
  for (let index = 0; index < matches.length; index += 1) {
    const nextStart =
      index + 1 < matches.length ? (matches[index + 1] as RegExpExecArray).index : text.length;
    const optionText = text
      .slice((matches[index] as RegExpExecArray).index + matches[index][0].length, nextStart)
      .trim();
    if (!optionText) return null;
    segments.push([matches[index][1], optionText]);
  }
  return segments.length > 1 ? segments : null;
}

function isOptionTable(table) {
  const tblPr = findChildW(table, "tblPr");
  const caption = tblPr ? findChildW(tblPr, "tblCaption") : null;
  return Boolean(caption) && getWAttr(caption, "val") === "option-layout";
}

function isQuestionSectionTitle(text) {
  return QUESTION_SECTION_PATTERN.test(text);
}

function isSectionHeading(styleId, text, sectionLevel) {
  const level = headingLevelFromStyle(styleId);
  return (
    styleId === headingStyleId(sectionLevel) ||
    /^(注意事项|[一二三四五六七八九十]+、)/.test(text) ||
    (level !== null && level > sectionLevel)
  );
}

function resolveParagraphRole(styleId, text, heading1Index) {
  const rules = EXPORT_CONFIG.rules;
  const titleStyleId = headingStyleId(Number(rules.titleLevel));
  const sectionLevel = Number(rules.sectionLevel);
  if (styleId === titleStyleId) return heading1Index === 1 ? "firstTitle" : "secondTitle";
  if (text.startsWith("试卷代码：")) return "paperCode";
  if (text.startsWith("适用对象：")) return "targetMajor";
  if (text.startsWith("注意事项")) return "noticeTitle";
  if (isSectionHeading(styleId, text, sectionLevel)) return "sectionTitle";
  return "body";
}

function rebuildSectionHeading(paragraph, text) {
  stripRuns(paragraph);
  const [titleText, noteText] = splitSectionText(text);
  if (!appendScriptedTextRuns(paragraph, titleText, styleCfg("sectionTitle").font)) {
    appendTextRun(paragraph, titleText, styleCfg("sectionTitle").font);
  }
  if (!appendScriptedTextRuns(paragraph, noteText, styleCfg("sectionNote").font)) {
    appendTextRun(paragraph, noteText, styleCfg("sectionNote").font);
  }
}

function rebuildSecondTitle(paragraph, text, cfg) {
  const match = SECOND_TITLE_PATTERN.exec(text.trim());
  if (!match) return false;
  const baseFont = cfg.font;
  const parts = cfg.parts || {};
  const sized = (key) => ({
    ...baseFont,
    sizeHalfPoints: Number(parts[key] !== undefined ? parts[key] : baseFont.sizeHalfPoints),
  });
  const bookFont = sized("bookMarkHalfPoints");
  const courseFont = sized("courseHalfPoints");
  const paperFont = sized("paperHalfPoints");
  stripRuns(paragraph);
  appendTextRun(paragraph, "《", bookFont);
  appendTextRun(paragraph, match.groups.course, courseFont);
  appendTextRun(paragraph, "》", bookFont);
  appendTextRun(paragraph, match.groups.suffix, paperFont);
  return true;
}

function formatOption(label, optionText) {
  return `${label}.${optionText}`;
}

function rebuildOptionParagraph(paragraph, text, fontCfg) {
  const segments = parseOptionSegments(text);
  if (!segments) return false;
  stripRuns(paragraph);
  for (let index = 0; index < segments.length; index += 1) {
    const [label, optionText] = segments[index];
    const merged = formatOption(label, optionText);
    if (!appendScriptedTextRuns(paragraph, merged, fontCfg))
      appendTextRun(paragraph, merged, fontCfg);
    if (index < segments.length - 1) {
      appendTabRun(paragraph, fontCfg);
      appendTabRun(paragraph, fontCfg);
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// Option layout (width estimation + adaptive tables)
// ---------------------------------------------------------------------------

function eastAsianWidth(ch) {
  const cp = ch.codePointAt(0);
  const wide =
    (cp >= 0x1100 && cp <= 0x115f) ||
    cp === 0x2329 ||
    cp === 0x232a ||
    (cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe19) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x20000 && cp <= 0x2fffd) ||
    (cp >= 0x30000 && cp <= 0x3fffd);
  return wide ? "W" : cp >= 0xff01 && cp <= 0xff60 ? "F" : "Na";
}

function estimateTextWidth(text, safety = OPTION_WIDTH_SAFETY) {
  let units = 0;
  for (const ch of text) {
    if (/\s/.test(ch)) units += 0.3;
    else if (["W", "F"].includes(eastAsianWidth(ch))) units += 1.0;
    else units += 0.6;
  }
  return units * safety;
}

function columnShares(columns, firstShare) {
  if (columns <= 1) return [1.0];
  const first = Math.min(Math.max(firstShare, 0.0), 1.0);
  const rest = (1.0 - first) / (columns - 1);
  return [first, ...Array(columns - 1).fill(rest)];
}

function buildOptionLayout(groups) {
  const layoutCfg = EXPORT_CONFIG.optionLayout;
  const documentCfg = EXPORT_CONFIG.document;
  let contentWidth =
    documentCfg.pageSize.width - documentCfg.margins.left - documentCfg.margins.right;
  const indent = Number(layoutCfg.indentTwips || 0);
  contentWidth -= indent;
  const cellMargin = Number(layoutCfg.cellMarginTwips);
  const minSize = Number(layoutCfg.minFontSizeHalfPoints);
  let columns = Math.max(1, Number(layoutCfg.columns));
  const allowWrap = Boolean(layoutCfg.allowWrap);
  const lineTwips = Number(layoutCfg.lineTwips || 0);
  const bodyFont = styleCfg("body").font;
  const bodySize = bodyFont.sizeHalfPoints;

  const slotUnits = (columnCount) => {
    const slots = Array(columnCount).fill(0.0);
    for (const segments of groups) {
      for (let index = 0; index < segments.length; index += 1) {
        const [label, optionText] = segments[index];
        const slot = index % columnCount;
        slots[slot] = Math.max(slots[slot], estimateTextWidth(formatOption(label, optionText)));
      }
    }
    return slots;
  };
  const requiredWidths = (units, size) => {
    const emTwips = size * 10;
    return units.map((value) => value * emTwips + 2 * cellMargin);
  };

  let units = slotUnits(columns);
  const fixedSize = Number(layoutCfg.fontSizeHalfPoints || 0);
  let size = fixedSize || bodySize;
  if (allowWrap) {
    const widths = columnShares(columns, 1.0 / columns).map((share) =>
      Math.floor(contentWidth * share),
    );
    widths[widths.length - 1] += contentWidth - widths.reduce((a, b) => a + b, 0);
    return {
      columns,
      cellMargin,
      contentWidth,
      widths,
      font: { ...bodyFont, sizeHalfPoints: size },
      indent,
      lineTwips,
    };
  }

  while (
    !fixedSize &&
    size > minSize &&
    requiredWidths(units, size).reduce((a, b) => a + b, 0) > contentWidth
  ) {
    size -= 2;
  }
  if (requiredWidths(units, size).reduce((a, b) => a + b, 0) > contentWidth) {
    columns = 1;
    units = slotUnits(columns);
    size = fixedSize || bodySize;
    while (
      !fixedSize &&
      size > minSize &&
      requiredWidths(units, size).reduce((a, b) => a + b, 0) > contentWidth
    ) {
      size -= 2;
    }
  }

  const required = requiredWidths(units, size);
  const totalRequired = required.reduce((a, b) => a + b, 0);
  const requestedShare = Number(
    layoutCfg.firstColumnShare !== undefined ? layoutCfg.firstColumnShare : 1.0 / columns,
  );
  const fits = (firstShare) => {
    const caps = columnShares(columns, firstShare).map((share) => contentWidth * share);
    return required.every((need, index) => need <= caps[index]);
  };

  let widths;
  if (fits(requestedShare)) {
    widths = columnShares(columns, requestedShare).map((share) => Math.floor(contentWidth * share));
  } else if (columns === 2 && fits(0.5)) {
    let low = 0.5;
    let high = requestedShare;
    for (let i = 0; i < 24; i += 1) {
      const mid = (low + high) / 2;
      if (fits(mid)) low = mid;
      else high = mid;
    }
    widths = columnShares(columns, low).map((share) => Math.floor(contentWidth * share));
  } else {
    const spare = Math.max(contentWidth - totalRequired, 0);
    widths = columnShares(columns, requestedShare).map((share, index) =>
      Math.floor(required[index] + spare * share),
    );
  }
  widths[widths.length - 1] += contentWidth - widths.reduce((a, b) => a + b, 0);

  return {
    columns,
    cellMargin,
    contentWidth,
    widths,
    font: { ...bodyFont, sizeHalfPoints: size },
    indent,
    lineTwips,
  };
}

function optionOverflow(segments, layout) {
  const columns = Number(layout.columns);
  if (columns <= 1) return false;
  const emTwips = Number(layout.font.sizeHalfPoints) * 10;
  return segments.some(([label, optionText], index) => {
    const need =
      estimateTextWidth(formatOption(label, optionText), OPTION_WRAP_TOLERANCE) * emTwips;
    return need > layout.widths[index % columns] - 2 * layout.cellMargin;
  });
}

function singleColumnLayout(layout) {
  return { ...layout, columns: 1, widths: [Math.floor(layout.contentWidth)] };
}

function buildOptionCell(
  doc,
  label,
  optionText,
  width,
  layout,
  { gridSpan = 1, keepWithNext = false } = {},
) {
  const cell = createW(doc, "tc");
  const tcPr = createW(doc, "tcPr");
  cell.appendChild(tcPr);

  const tcW = createW(doc, "tcW");
  setWAttr(tcW, "type", "dxa");
  setWAttr(tcW, "w", width);
  tcPr.appendChild(tcW);

  if (gridSpan > 1) {
    const span = createW(doc, "gridSpan");
    setWAttr(span, "val", gridSpan);
    tcPr.appendChild(span);
  }

  const tcBorders = createW(doc, "tcBorders");
  tcPr.appendChild(tcBorders);
  for (const side of ["top", "left", "bottom", "right"]) {
    const border = createW(doc, side);
    setWAttr(border, "val", "nil");
    tcBorders.appendChild(border);
  }

  const vAlign = createW(doc, "vAlign");
  setWAttr(vAlign, "val", "top");
  tcPr.appendChild(vAlign);

  const paragraph = createW(doc, "p");
  cell.appendChild(paragraph);
  const ppr = createW(doc, "pPr");
  paragraph.appendChild(ppr);
  if (keepWithNext) ppr.appendChild(createW(doc, "keepNext"));
  const snap = createW(doc, "snapToGrid");
  setWAttr(snap, "val", "0");
  ppr.appendChild(snap);

  const lineTwips = Number(layout.lineTwips || 0);
  const optionSpacing = lineTwips
    ? { before: 0, after: 0, line: lineTwips, lineRule: "exact" }
    : styleCfg("body").spacing;
  setSpacing(ppr, spacingKwargs(optionSpacing));
  setIndent(ppr, { left: 0, firstLine: 0, hanging: 0 });
  setAlignment(ppr, "left");

  const text = formatOption(label, optionText);
  if (!appendScriptedTextRuns(paragraph, text, layout.font))
    appendTextRun(paragraph, text, layout.font);
  return cell;
}

function buildOptionTable(doc, segments, layout) {
  const { columns, contentWidth, cellMargin, widths } = layout;
  const rows = [];
  for (let i = 0; i < segments.length; i += columns) rows.push(segments.slice(i, i + columns));

  const table = createW(doc, "tbl");
  const tblPr = createW(doc, "tblPr");
  table.appendChild(tblPr);

  const tblW = createW(doc, "tblW");
  setWAttr(tblW, "type", "dxa");
  setWAttr(
    tblW,
    "w",
    widths.reduce((a, b) => a + b, 0),
  );
  tblPr.appendChild(tblW);

  const indent = Number(layout.indent || 0);
  if (indent) {
    const tblInd = createW(doc, "tblInd");
    setWAttr(tblInd, "type", "dxa");
    setWAttr(tblInd, "w", indent);
    tblPr.appendChild(tblInd);
  }
  const tblJc = createW(doc, "jc");
  setWAttr(tblJc, "val", indent ? "left" : "center");
  tblPr.appendChild(tblJc);

  const tblBorders = createW(doc, "tblBorders");
  tblPr.appendChild(tblBorders);
  for (const side of ["top", "left", "bottom", "right", "insideH", "insideV"]) {
    const border = createW(doc, side);
    setWAttr(border, "val", "nil");
    tblBorders.appendChild(border);
  }
  const tblLayout = createW(doc, "tblLayout");
  setWAttr(tblLayout, "type", "fixed");
  tblPr.appendChild(tblLayout);

  const tblCellMar = createW(doc, "tblCellMar");
  tblPr.appendChild(tblCellMar);
  for (const [side, value] of [
    ["top", 0],
    ["left", cellMargin],
    ["bottom", 0],
    ["right", cellMargin],
  ]) {
    const node = createW(doc, side);
    setWAttr(node, "w", value);
    setWAttr(node, "type", "dxa");
    tblCellMar.appendChild(node);
  }
  const tblCaption = createW(doc, "tblCaption");
  setWAttr(tblCaption, "val", "option-layout");
  tblPr.appendChild(tblCaption);

  const tblGrid = createW(doc, "tblGrid");
  table.appendChild(tblGrid);
  for (const width of widths) {
    const gridCol = createW(doc, "gridCol");
    setWAttr(gridCol, "w", width);
    tblGrid.appendChild(gridCol);
  }

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const rowSegments = rows[rowIndex];
    const row = createW(doc, "tr");
    table.appendChild(row);
    const trPr = createW(doc, "trPr");
    row.appendChild(trPr);
    trPr.appendChild(createW(doc, "cantSplit"));
    const keepWithNext = rowIndex < rows.length - 1;

    if (rowSegments.length === 1 && columns > 1) {
      const [label, optionText] = rowSegments[0];
      row.appendChild(
        buildOptionCell(doc, label, optionText, contentWidth, layout, {
          gridSpan: columns,
          keepWithNext,
        }),
      );
      continue;
    }
    for (let slot = 0; slot < rowSegments.length; slot += 1) {
      const [label, optionText] = rowSegments[slot];
      row.appendChild(
        buildOptionCell(doc, label, optionText, widths[slot], layout, { keepWithNext }),
      );
    }
  }
  return table;
}

// ---------------------------------------------------------------------------
// Footer package
// ---------------------------------------------------------------------------

function nextRelationshipId(relsRoot) {
  let maxId = 0;
  for (const rel of findAll(relsRoot, PKG_REL_NS, "Relationship")) {
    const id = getPlainAttr(rel, "Id") || "";
    if (id.startsWith("rId") && /^\d+$/.test(id.slice(3))) {
      maxId = Math.max(maxId, Number(id.slice(3)));
    }
  }
  return `rId${maxId + 1}`;
}

function appendFieldRun(parent, instr, fontCfg) {
  const field = createW(parent.ownerDocument, "fldSimple");
  setWAttr(field, "instr", instr);
  parent.appendChild(field);
  const run = createW(parent.ownerDocument, "r");
  field.appendChild(run);
  applyTextFormat(run, fontCfg);
  const textNode = createW(parent.ownerDocument, "t");
  run.appendChild(textNode);
  setText(textNode, "1");
}

function createFooterXml() {
  const footerCfg = EXPORT_CONFIG.styles.footer || {};
  const bodyFont = footerCfg.font || styleCfg("body").font;
  const bodySpacing = footerCfg.spacing || styleCfg("body").spacing;
  const doc = new DOMImplementation().createDocument(W_NS, "w:ftr", null);
  const paragraph = createW(doc, "p");
  doc.documentElement.appendChild(paragraph);
  const ppr = createW(doc, "pPr");
  paragraph.appendChild(ppr);
  setAlignment(ppr, "center");
  setSpacing(ppr, spacingKwargs(bodySpacing));
  setIndent(ppr, { left: 0, firstLine: 0, hanging: 0 });
  appendTextRun(paragraph, "（第", bodyFont);
  appendFieldRun(paragraph, " PAGE ", bodyFont);
  appendTextRun(paragraph, "页 共", bodyFont);
  appendFieldRun(paragraph, " NUMPAGES ", bodyFont);
  appendTextRun(paragraph, "页）", bodyFont);
  return serializeXml(doc);
}

function patchContentTypes(text) {
  const doc = parseXml(text, "[Content_Types].xml");
  const root = doc.documentElement;
  const footerPart = "/word/footer1.xml";
  if (findAll(root, CT_NS, "Override").some((el) => getPlainAttr(el, "PartName") === footerPart))
    return text;
  const override = createNs(doc, CT_NS, "Override");
  setPlainAttr(override, "PartName", footerPart);
  setPlainAttr(
    override,
    "ContentType",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml",
  );
  root.appendChild(override);
  return serializeXml(doc);
}

function patchDocumentRelationships(text) {
  const doc = parseXml(text, "document.xml.rels");
  const root = doc.documentElement;
  const footerTarget = "footer1.xml";
  const footerType = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer";
  const existing = findAll(root, PKG_REL_NS, "Relationship").find(
    (rel) =>
      getPlainAttr(rel, "Type") === footerType && getPlainAttr(rel, "Target") === footerTarget,
  );
  if (existing) {
    const id = getPlainAttr(existing, "Id");
    if (!id) throw new Error("footer relationship missing Id");
    return { text: serializeXml(doc), relId: id };
  }
  const relId = nextRelationshipId(root);
  const rel = createNs(doc, PKG_REL_NS, "Relationship");
  setPlainAttr(rel, "Id", relId);
  setPlainAttr(rel, "Type", footerType);
  setPlainAttr(rel, "Target", footerTarget);
  root.appendChild(rel);
  return { text: serializeXml(doc), relId };
}

// ---------------------------------------------------------------------------
// Document body patching
// ---------------------------------------------------------------------------

function setKeepWithNext(paragraph) {
  const ppr = ensurePpr(paragraph);
  if (findChildW(ppr, "keepNext")) return;
  const node = createW(paragraph.ownerDocument, "keepNext");
  const pStyle = findChildW(ppr, "pStyle");
  const elementChildren = childElements(ppr);
  const index = pStyle ? elementChildren.indexOf(pStyle) + 1 : 0;
  const anchor = index < elementChildren.length ? elementChildren[index] : null;
  ppr.insertBefore(node, anchor);
}

function appendAnswerBlank(paragraph, fontCfg) {
  const left = createW(paragraph.ownerDocument, "r");
  paragraph.appendChild(left);
  applyTextFormat(left, fontCfg);
  const charSpacing = createW(paragraph.ownerDocument, "spacing");
  ensureRpr(left).appendChild(charSpacing);
  setWAttr(charSpacing, "val", ANSWER_BLANK_GAP_TWIPS);
  const leftText = createW(paragraph.ownerDocument, "t");
  left.appendChild(leftText);
  setText(leftText, "（");

  const right = createW(paragraph.ownerDocument, "r");
  paragraph.appendChild(right);
  applyTextFormat(right, fontCfg);
  const rightText = createW(paragraph.ownerDocument, "t");
  right.appendChild(rightText);
  setText(rightText, "）");
}

function patchChoiceQuestions(body) {
  const children = childElements(body);
  const fontCfg = styleCfg("body").font;
  for (let index = 0; index < children.length - 1; index += 1) {
    const child = children[index];
    if (!(child.namespaceURI === W_NS && child.localName === "p")) continue;
    const following = children[index + 1];
    if (
      !(following.namespaceURI === W_NS && following.localName === "tbl") ||
      !isOptionTable(following)
    ) {
      continue;
    }
    setKeepWithNext(child);
    const text = paragraphText(child);
    if (!text || text.endsWith("）") || text.endsWith(")")) continue;
    appendAnswerBlank(child, fontCfg);
  }
}

function replaceOptionParagraphs(body) {
  const targets = [];
  for (const child of childElements(body)) {
    if (!(child.namespaceURI === W_NS && child.localName === "p")) continue;
    const segments = parseOptionSegments(paragraphText(child));
    if (segments) targets.push([child, segments]);
  }
  if (!targets.length) return;
  const layout = buildOptionLayout(targets.map(([, segments]) => segments));
  const single = singleColumnLayout(layout);
  for (const [paragraph, segments] of targets) {
    const perQuestion = optionOverflow(segments, layout) ? single : layout;
    const table = buildOptionTable(body.ownerDocument, segments, perQuestion);
    body.insertBefore(table, paragraph);
    body.removeChild(paragraph);
  }
}

function materializeQuestionNumbers(body) {
  let questionIndex = 0;
  let inQuestionSection = false;
  for (const child of childElements(body)) {
    if (!(child.namespaceURI === W_NS && child.localName === "p")) continue;
    const text = paragraphText(child);
    if (text === "注意事项") {
      inQuestionSection = false;
      continue;
    }
    if (isQuestionSectionTitle(text)) {
      inQuestionSection = true;
      continue;
    }
    const ppr = ensurePpr(child);
    const numPr = findChildW(ppr, "numPr");
    if (!numPr || !inQuestionSection) continue;
    questionIndex += 1;
    ppr.removeChild(numPr);
    stripRuns(child);
    appendTextRun(child, `${questionIndex}. ${text}`, styleCfg("body").font);
  }
}

function removeEmptyParagraphs(body) {
  for (const paragraph of findAll(body, W_NS, "p")) {
    const text = paragraphText(paragraph);
    const hasContent =
      findAllDeepW(paragraph, "drawing").length > 0 ||
      findAllDeepW(paragraph, "object").length > 0 ||
      findAllDeepW(paragraph, "tbl").length > 0;
    if (!text && !hasContent) body.removeChild(paragraph);
  }
}

function patchParagraph(paragraph, heading1Index, inNotice = false, noticeIndex = 0) {
  const text = paragraphText(paragraph);
  const ppr = ensurePpr(paragraph);
  const pstyle = findChildW(ppr, "pStyle");
  let styleId = pstyle ? getWAttr(pstyle, "val") : "Normal";
  if (!styleId) styleId = "Normal";
  const rules = EXPORT_CONFIG.rules;
  if (styleId === headingStyleId(Number(rules.titleLevel))) heading1Index += 1;

  let role = resolveParagraphRole(styleId, text, heading1Index);
  if (inNotice && role === "body") role = "noticeBody";
  const cfg = styleCfg(role);
  const spacingCfg = cfg.spacing || styleCfg("body").spacing;
  let indentCfg = cfg.indent;

  let resolvedText = text;
  if (role === "noticeBody") {
    dropListNumbering(ppr);
    if (noticeIndex) resolvedText = `${noticeIndex}. ${text}`;
  }
  const after = role === "body" && !rules.questionGap ? 0 : spacingCfg.after;
  if (role === "body" && !rules.questionIndent) {
    indentCfg = { left: 0, firstLine: 0, hanging: 0 };
  }
  let before = spacingCfg.before;
  if (role === "sectionTitle" && !rules.sectionBeforeBlankLine) before = 0;

  applyParagraphFormat(paragraph, cfg.font, spacingCfg, {
    alignment: cfg.alignment,
    indentCfg,
    before,
    after,
  });

  if (role === "sectionTitle") {
    rebuildSectionHeading(paragraph, resolvedText);
  } else if (role === "secondTitle" && rebuildSecondTitle(paragraph, resolvedText, cfg)) {
    // handled by rebuildSecondTitle
  } else if (!rebuildOptionParagraph(paragraph, resolvedText, cfg.font)) {
    stripRuns(paragraph);
    if (!appendScriptedTextRuns(paragraph, resolvedText, cfg.font)) {
      appendTextRun(paragraph, resolvedText, cfg.font);
    }
  }
  return heading1Index;
}

function patchTables(body) {
  const rules = EXPORT_CONFIG.rules;
  const tableCfg = EXPORT_CONFIG.styles.table || {};
  const borderStyle = tableCfg.borderStyle || "single";
  for (const table of findAllDeep(body, W_NS, "tbl")) {
    if (isOptionTable(table)) continue;
    if (rules.tableCentered) setTableAlignment(table, tableCfg.alignment || "center");
    setTableBorders(table, borderStyle);
  }
}

function patchDocument(text, footerRelId) {
  const doc = parseXml(text, "document.xml");
  const root = doc.documentElement;
  let body = findChildW(root, "body");
  if (!body) throw new Error("DOCX document body not found");

  let sectPr = findChildW(body, "sectPr");
  if (!sectPr) {
    sectPr = createW(doc, "sectPr");
    body.appendChild(sectPr);
  }

  let pgSz = findChildW(sectPr, "pgSz");
  if (!pgSz) {
    pgSz = createW(doc, "pgSz");
    sectPr.appendChild(pgSz);
  }
  const pageSize = EXPORT_CONFIG.document.pageSize;
  setWAttr(pgSz, "w", pageSize.width);
  setWAttr(pgSz, "h", pageSize.height);

  let pgMar = findChildW(sectPr, "pgMar");
  if (!pgMar) {
    pgMar = createW(doc, "pgMar");
    sectPr.appendChild(pgMar);
  }
  for (const [attr, value] of Object.entries(EXPORT_CONFIG.document.margins)) {
    setWAttr(pgMar, attr, value);
  }

  const docGridCfg = EXPORT_CONFIG.document.docGrid;
  if (docGridCfg) {
    let docGrid = findChildW(sectPr, "docGrid");
    if (!docGrid) {
      docGrid = createW(doc, "docGrid");
      sectPr.appendChild(docGrid);
    }
    for (const [attr, value] of Object.entries(docGridCfg)) setWAttr(docGrid, attr, value);
  }

  let footerRef = findAllW(sectPr, "footerReference").find(
    (ref) => getWAttr(ref, "type") === "default",
  );
  if (!footerRef) {
    footerRef = createW(doc, "footerReference");
    sectPr.appendChild(footerRef);
  }
  setWAttr(footerRef, "type", "default");
  setRAttr(footerRef, "id", footerRelId);

  for (const ref of findAllW(sectPr, "footerReference")) {
    sectPr.removeChild(ref);
    sectPr.insertBefore(ref, sectPr.firstChild);
  }
  const grid = findChildW(sectPr, "docGrid");
  if (grid) {
    sectPr.removeChild(grid);
    sectPr.appendChild(grid);
  }

  removeEmptyParagraphs(body);
  materializeQuestionNumbers(body);
  replaceOptionParagraphs(body);

  const optionParagraphs = new Set();
  for (const table of findAllDeepW(body, "tbl")) {
    if (!isOptionTable(table)) continue;
    for (const paragraph of findAllDeepW(table, "p")) optionParagraphs.add(paragraph);
  }

  let heading1Index = 0;
  let inNotice = false;
  let noticeIndex = 0;
  for (const paragraph of findAllDeepW(body, "p")) {
    if (optionParagraphs.has(paragraph)) continue;
    const text = paragraphText(paragraph);
    if (text.startsWith("注意事项")) {
      inNotice = true;
      noticeIndex = 0;
    } else if (isQuestionSectionTitle(text)) {
      inNotice = false;
    } else if (inNotice) {
      noticeIndex += 1;
    }
    heading1Index = patchParagraph(paragraph, heading1Index, inNotice, inNotice ? noticeIndex : 0);
  }

  patchChoiceQuestions(body);
  patchTables(body);
  return serializeXml(doc);
}

function patchStyles(text) {
  const doc = parseXml(text, "styles.xml");
  const root = doc.documentElement;
  const rules = EXPORT_CONFIG.rules;
  const titleCfg = styleCfg("firstTitle");
  const sectionCfg = styleCfg("sectionTitle");
  const bodyCfg = styleCfg("body");
  const titleStyleId = headingStyleId(Number(rules.titleLevel));
  const sectionStyleId = headingStyleId(Number(rules.sectionLevel));

  const docDefaults = findChildW(root, "docDefaults");
  if (docDefaults) {
    let rprDefault = findChildW(docDefaults, "rPrDefault");
    if (!rprDefault) {
      rprDefault = createW(doc, "rPrDefault");
      docDefaults.appendChild(rprDefault);
    }
    applyTextFormat(rprDefault, bodyCfg.font);
    let pprDefault = findChildW(docDefaults, "pPrDefault");
    if (!pprDefault) {
      pprDefault = createW(doc, "pPrDefault");
      docDefaults.appendChild(pprDefault);
    }
    setSpacing(ensurePpr(pprDefault), spacingKwargs(bodyCfg.spacing));
  }

  for (const style of findAll(root, W_NS, "style")) {
    const styleId = getWAttr(style, "styleId");
    if (styleId === "Normal") {
      applyParagraphFormat(style, bodyCfg.font, bodyCfg.spacing, {
        alignment: bodyCfg.alignment,
        indentCfg: { left: 0, firstLine: 0, hanging: 0 },
      });
    } else if (styleId === titleStyleId) {
      applyParagraphFormat(style, titleCfg.font, titleCfg.spacing, {
        alignment: titleCfg.alignment || "left",
      });
    } else if (styleId === sectionStyleId) {
      applyParagraphFormat(style, sectionCfg.font, sectionCfg.spacing, {
        alignment: sectionCfg.alignment,
        indentCfg: { left: 0, firstLine: 0, hanging: 0 },
      });
    }
  }
  return serializeXml(doc);
}

// ---------------------------------------------------------------------------
// Markdown preprocessing
// ---------------------------------------------------------------------------

function trimExamMarkdown(text) {
  const marker = (EXPORT_CONFIG.trim || {}).marker || "## 制卷提示";
  if (text.includes(marker)) return `${text.split(marker, 1)[0].replace(/\s+$/, "")}\n`;
  return text;
}

function normalizeQuestionNumbering(text) {
  if (EXPORT_CONFIG.rules.questionNumbering !== "global") return text;
  const lines = text.split("\n");
  let questionZone = false;
  let questionIndex = 0;
  const normalized = [];
  for (const line of lines) {
    if (/^##\s+[一二三四五六七八九十]+、/.test(line)) {
      questionZone = true;
      normalized.push(line);
      continue;
    }
    if (questionZone) {
      const match = /^(\d+)\.\s+(.*)$/.exec(line);
      if (match) {
        questionIndex += 1;
        normalized.push(`${questionIndex}. ${match[2]}`);
        continue;
      }
    }
    normalized.push(line);
  }
  return normalized.join("\n");
}

function normalizeMathMarkdown(text) {
  let out = text.replace(INLINE_MATH_PUNCT_PATTERN, (_match, math, punct) => `$${math}$ ${punct}`);
  for (const [source, target] of Object.entries(LATEX_REPLACEMENTS.normalizeMathMarkdown)) {
    out = out.split(source).join(target);
  }
  return out;
}

function matrixToReadableText(expr) {
  return expr.replace(MATRIX_ENV_PATTERN, (_match, env, body) => {
    const key = env.replace(/matrix$/, "");
    const [left, right] = MATRIX_DELIMITERS[key] || MATRIX_DELIMITERS[""];
    const rows = body
      .split(/\\\\/)
      .map((row) => row.trim())
      .filter(Boolean);
    const cells = rows.map((row) =>
      row
        .split("&")
        .map((cell) => cell.trim())
        .join(", "),
    );
    return `${left}${cells.join("; ")}${right}`;
  });
}

function latexInlineToReadableText(expr) {
  let out = matrixToReadableText(expr.trim());
  for (const [source, target] of Object.entries(LATEX_REPLACEMENTS.latexInlineReadable)) {
    out = out.split(source).join(target);
  }
  const fracPattern = /\\frac\{([^{}]+)\}\{([^{}]+)\}/g;
  let previous;
  do {
    previous = out;
    out = out.replace(fracPattern, "($1)/($2)");
  } while (out !== previous);
  return out.replace(/([A-Za-z])_\{?([A-Za-z0-9]+)\}?/g, "$1_$2");
}

function replaceInlineMathWithReadableText(text) {
  const converted = text.replace(INLINE_MATH_PATTERN, (_match, expr) =>
    latexInlineToReadableText(expr),
  );
  return converted.replace(/[ \t]+([，。；：、）])/g, "$1");
}

// ---------------------------------------------------------------------------
// DOCX assembly
// ---------------------------------------------------------------------------

async function generateDocx(inputMd, outputDocx) {
  const sourceText = fs.readFileSync(inputMd, "utf8");
  let cleanedText = normalizeQuestionNumbering(trimExamMarkdown(sourceText));
  cleanedText = normalizeMathMarkdown(cleanedText);
  cleanedText = replaceInlineMathWithReadableText(cleanedText);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tutti-docx-"));
  try {
    const cleanedMd = path.join(tmpDir, path.basename(inputMd));
    fs.writeFileSync(cleanedMd, cleanedText, "utf8");

    const pandocBin = process.env.PANDOC || "pandoc";
    const result = spawnSync(
      pandocBin,
      ["-f", "gfm+tex_math_dollars", cleanedMd, "-o", outputDocx],
      { encoding: "utf8" },
    );
    if (result.error || result.status !== 0) {
      const detail = result.error
        ? result.error.message
        : (result.stderr || result.stdout || "").trim() || `exit code ${result.status}`;
      throw new Error(`pandoc 转换失败（${pandocBin}）：${detail}`);
    }

    const zip = await JSZip.loadAsync(fs.readFileSync(outputDocx));
    const readPart = async (name) => {
      const entry = zip.file(name);
      if (!entry) throw new Error(`DOCX 缺少部件：${name}`);
      return entry.async("string");
    };

    const relsPatched = patchDocumentRelationships(await readPart("word/_rels/document.xml.rels"));
    zip.file("word/footer1.xml", createFooterXml());
    zip.file("[Content_Types].xml", patchContentTypes(await readPart("[Content_Types].xml")));
    zip.file("word/_rels/document.xml.rels", relsPatched.text);
    zip.file("word/styles.xml", patchStyles(await readPart("word/styles.xml")));
    zip.file(
      "word/document.xml",
      patchDocument(await readPart("word/document.xml"), relsPatched.relId),
    );

    const buffer = await zip.generateAsync({
      type: "nodebuffer",
      compression: "DEFLATE",
      compressionOptions: { level: 6 },
    });
    fs.writeFileSync(outputDocx, buffer);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function parseArgs(argv) {
  let inputMd = null;
  let outputDocx = null;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "-o" || arg === "--output") {
      outputDocx = argv[index + 1];
      index += 1;
    } else if (!inputMd) {
      inputMd = arg;
    } else {
      throw new Error(`未知参数：${arg}`);
    }
  }
  const resolvedInput = path.resolve(inputMd || DEFAULT_INPUT_MD);
  return {
    inputMd: resolvedInput,
    outputDocx: outputDocx ? path.resolve(outputDocx) : resolvedInput.replace(/\.[^.]+$/, ".docx"),
  };
}

async function main() {
  EXPORT_CONFIG = loadExportConfig();
  LATEX_REPLACEMENTS = loadLatexReplacements();
  const { inputMd, outputDocx } = parseArgs(process.argv.slice(2));
  // outputs/ 是运行产物目录、不入库，新克隆下来是空的。不先查一下的话，只甩一句
  // `Missing input: ...` 的英文栈，容易被当成脚本坏了；这里直接给出生成命令。
  if (!fs.existsSync(inputMd)) {
    throw new Error(
      `找不到要转换的试卷 Markdown：${path.relative(ROOT, inputMd) || inputMd}\n` +
        "outputs/ 里的样卷不入库，先跑一次出卷（如 node scripts/generate-exam-ai-ml.ts），或显式传入已有文件的路径。",
    );
  }
  await generateDocx(inputMd, outputDocx);
  process.stdout.write(`${outputDocx}\n`);
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`${error && error.message ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}

module.exports = {
  generateDocx,
  normalizeQuestionNumbering,
  trimExamMarkdown,
  normalizeMathMarkdown,
  replaceInlineMathWithReadableText,
  estimateTextWidth,
  parseOptionSegments,
};
