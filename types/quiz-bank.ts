export type QuestionType = "single" | "judge" | "fill" | "essay";
export type AnswerValue = "A" | "B" | "C" | "D" | "E" | "F";
export type DifficultyLevel = "易" | "中" | "难";

export interface ChoiceQuestion {
  /**
   * 题干/选项/解析：纯文本，可含内嵌图片标记 `![图](images/xxx.png)`（路径相对 data/，
   * 网页端由 web/app.ts 分段渲染，Go 服务端从 /images/<file> 提供）。换行用 `\n`。
   */
  question: string;
  options: string[];
  answer: number;
  explain?: string;
  explanation?: string;
  topic?: string;
  difficulty?: DifficultyLevel;
  /** 题目出处（如「2026 年 408 真题第 12 题」），真题导入题才有。 */
  source?: string;
  /**
   * 选项顺序有意义、不能打乱（典型：选项是 A/B/C/D 四个字母，图里的四棵树靠字母定位）。
   * 缺省时引擎会随机打乱选项；置 true 后保持题库原序并直接按原下标判分。
   */
  fixedOptions?: boolean;
}

export interface JudgeQuestion {
  question: string;
  answer: boolean;
  explain?: string;
  explanation?: string;
  topic?: string;
  difficulty?: DifficultyLevel;
}

export interface EssayQuestion {
  question: string;
  answer: string;
  explain?: string;
  explanation?: string;
  topic?: string;
  difficulty?: DifficultyLevel;
  /** 题目出处（如「2026 年 408 真题第 41 题」），真题导入题才有。 */
  source?: string;
}

export type RawQuestion = ChoiceQuestion | JudgeQuestion | EssayQuestion;

export interface TopicBank {
  single?: ChoiceQuestion[];
  judge?: JudgeQuestion[];
  fill?: EssayQuestion[];
  /** 解答题（408 综合应用题）：长答案，以「查看参考答案 + 自评」方式练习。 */
  essay?: EssayQuestion[];
}

export interface CalcQuestion extends EssayQuestion {
  prompt?: string;
}

export interface BankConfig {
  /** 课程标题，首页与网页端课程卡片直接用它。 */
  title?: string;
  /** 专题顺序（也是「有哪些专题」的白名单），缺省时按题库键顺序兜底。 */
  topicOrder?: string[];
  topicNameMap?: Record<string, string>;
}

export interface QuizBank {
  _config?: BankConfig;
  calcQuestions?: CalcQuestion[];
  combined?: EssayQuestion[];
  essay?: EssayQuestion[];
  [topic: string]: TopicBank | BankConfig | EssayQuestion[] | CalcQuestion[] | undefined;
}

export interface TopicItem {
  key: string;
  name: string;
  total: number;
  buttonClass: string;
}

/** 错题记录：小程序写进云数据库 `wrongQuestions` 的元素结构。 */
export interface WrongQuestionEntry {
  id: string;
  agent: string;
  topic: string;
  question: string;
  /** 正确答案的可读形式：判断题是「正确 / 错误」，单选题带上选项文本，填空题是答案本身。 */
  answer: string;
  /** 题目解析；填空题题库一般不写 explain，此时退化成参考答案。 */
  explain?: string;
  createdAt: number;
}

/** 练习队列的一段：某种题型抽多少道（试卷练习就是三段）。 */
export interface PracticeSection {
  type: QuestionType;
  count: number;
  label: string;
}

export interface PracticeQueue {
  questions: QuizQuestion[];
  /** 题量不足以凑满某一段时的说明，交给页面提示用户。 */
  shortfall: string[];
}

export interface QuestionOption {
  value: AnswerValue;
  text: string;
  isCorrect: boolean;
  buttonClass: string;
}

export interface QuizQuestion {
  id: string;
  raw: RawQuestion;
  topic: string;
  topicName: string;
  type: QuestionType;
  typeName: string;
  difficulty?: DifficultyLevel;
  question: string;
  correctAnswer: AnswerValue | string;
  /**
   * 单选选项的显示顺序（值为题库里的原下标）。网页端把进行中的练习落盘时只存它，
   * 复原时按它重排选项，正确答案照旧按最终顺序现算。其余题型没有选项顺序，缺省。
   */
  optionOrder?: number[];
  options: QuestionOption[];
}
