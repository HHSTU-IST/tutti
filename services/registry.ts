import { AgentKind } from "./purchase";
import { BankConfig, QuizBank, TopicBank, TopicItem } from "../types/quiz-bank";
import { COURSE_CATALOG } from "../data/catalog";
import { MINIPROGRAM_PACKAGE_ROOT } from "./content";

// 小程序按课程拆了分包（images/<课程>/，见 scripts/build-miniprogram-packages.ts）：
// 主包里的这份注册表不能再静态 require 任何题库，否则 7 份题库会被整体打进主包、挤爆 2MB。
// 每门课的完整题库随各自分包下发，分包答题页加载时调 registerAgentBank 注册进来；
// 主包只带 data/catalog.ts 那份轻量课程目录（标题 / 专题数 / 题量），供首页展示。
// 题库真源仍是 data/topic-*.ts（网页端、组卷脚本与分包生成脚本读的都是它）。

export interface CourseOption {
  id: AgentKind;
  title: string;
  topicCount: number;
  questionTotal: number;
}

const AGENT_BANKS: Record<string, QuizBank> = {};

export function registerAgentBank(kind: AgentKind, bank: QuizBank): void {
  AGENT_BANKS[kind] = bank;
}

export function getAvailableAgentIds(): AgentKind[] {
  return COURSE_CATALOG.map((course) => course.id);
}

export function getAgentBank(kind: AgentKind): QuizBank | null {
  return AGENT_BANKS[kind] || null;
}

function findCatalogEntry(kind: AgentKind) {
  return COURSE_CATALOG.find((course) => course.id === kind) || null;
}

function getAgentConfig(kind: AgentKind): BankConfig {
  const bank = getAgentBank(kind);
  return (bank && bank._config) || {};
}

export function getAgentTitle(kind: AgentKind): string {
  const entry = findCatalogEntry(kind);
  if (entry) return entry.title;
  return getAgentConfig(kind).title || String(kind).toUpperCase();
}

export function getAgentCourse(kind: AgentKind): { title: string } | null {
  return findCatalogEntry(kind) ? { title: getAgentTitle(kind) } : null;
}

/** 首页点课程后的跳转地址：该课程的答题页在它自己的分包里（images/<课程>/pages/quiz/quiz）。 */
export function getCourseEntryUrl(kind: AgentKind): string {
  return `/${MINIPROGRAM_PACKAGE_ROOT}/${kind}/pages/quiz/quiz?kind=${encodeURIComponent(kind)}`;
}

function isTopicBank(value: unknown): value is TopicBank {
  return Boolean(value && typeof value === "object" && ("single" in value || "judge" in value));
}

// 专题顺序来自 `_config.topicOrder`（同时是「有哪些专题」的白名单）；缺省时按题库键顺序兜底。
function declaredTopicKeys(kind: AgentKind): string[] {
  const bank = getAgentBank(kind);
  if (!bank) return [];

  const order = getAgentConfig(kind).topicOrder;
  const keys = Array.isArray(order) && order.length ? order : Object.keys(bank);
  return keys.filter((key) => key !== "_config" && isTopicBank(bank[key]));
}

export function getTopicName(kind: AgentKind, key: string): string {
  const names = getAgentConfig(kind).topicNameMap || {};
  return names[key] || key;
}

export function buildAgentTopics(kind: AgentKind): TopicItem[] {
  const bank = getAgentBank(kind);
  if (!bank) return [];

  return declaredTopicKeys(kind).map((key) => {
    const topic = bank[key] as TopicBank;

    return {
      key,
      name: getTopicName(kind, key),
      // 进度分母与「这题练过没有」都按全部题型算：漏掉任一题型都会让含该题型的专题永远到不了 100%。
      total: (topic.single || []).length + (topic.judge || []).length + (topic.fill || []).length + (topic.essay || []).length,
      buttonClass: "topic-btn",
    };
  });
}

// 课程清单用于首页展示：全部课程都能在小程序里进入，是否可进入由后台授权决定。
// 数量口径来自生成好的 data/catalog.ts（与题库逐题核对由 scripts/miniprogram-packages.test.ts 守）。
export function listAgentCourses(): CourseOption[] {
  return COURSE_CATALOG.map((course) => ({
    id: course.id,
    title: course.title,
    topicCount: course.topicCount,
    questionTotal: course.questionTotal,
  }));
}
