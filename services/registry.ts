import { AgentKind } from "./purchase";
import { COURSE_CATALOG } from "../data/catalog";

// 小程序只做微信身份识别、授权展示与 web-view 入口跳转，不再内置答题页或题库。
// 课程目录由 data/catalog.ts 提供（标题 / 专题数 / 题量，由题库真源生成并对齐）。
// 题库真源仍是 data/topic-*.ts：网页端、组卷脚本与 Go 单文件产物读的都是它。

export interface CourseOption {
  id: AgentKind;
  title: string;
  topicCount: number;
  questionTotal: number;
}

export function getAvailableAgentIds(): AgentKind[] {
  return COURSE_CATALOG.map((course) => course.id);
}

export function getAgentTitle(kind: AgentKind): string {
  const entry = COURSE_CATALOG.find((course) => course.id === kind);
  return entry ? entry.title : String(kind).toUpperCase();
}

export function getAgentCourse(kind: AgentKind): { title: string } | null {
  return COURSE_CATALOG.some((course) => course.id === kind)
    ? { title: getAgentTitle(kind) }
    : null;
}

export function listAgentCourses(): CourseOption[] {
  return COURSE_CATALOG.map((course) => ({
    id: course.id,
    title: course.title,
    topicCount: course.topicCount,
    questionTotal: course.questionTotal,
  }));
}
