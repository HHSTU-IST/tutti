import type {
  AnswerValue,
  ChoiceQuestion,
  DifficultyLevel,
  PracticeQueue,
  PracticeSection,
  QuestionOption,
  QuestionType,
  QuizBank,
  QuizQuestion,
  RawQuestion,
  WrongQuestionEntry,
} from "../types/quiz-bank";

const LETTERS: AnswerValue[] = ["A", "B", "C", "D", "E", "F"];

/** 解答题没有客观判分：学员对照参考答案后自评，值即这两个口令之一。 */
export const ESSAY_SELF_RIGHT = "right";
export const ESSAY_SELF_WRONG = "wrong";

export function isEssaySelfMark(value: unknown): boolean {
  return value === ESSAY_SELF_RIGHT || value === ESSAY_SELF_WRONG;
}

function makeQuestionId(topic: string): string {
  return `${topic}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function shuffle<T>(list: T[]): T[] {
  const result = list.slice();
  for (let index = result.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    const current = result[index];
    result[index] = result[randomIndex];
    result[randomIndex] = current;
  }
  return result;
}

export function pickRandomMany<T>(list: T[], count: number): T[] {
  if (count <= 0) return [];
  // 部分 Fisher-Yates，只交换前 k 位；网页端通过 web/banks.ts 直接复用本文件。
  // 全 shuffle 再 slice 与它分布相同，但成本 O(n) vs O(k)，小程序题库越大越吃亏。
  const k = Math.min(count, list.length);
  const pool = list.slice();
  for (let i = 0; i < k; i += 1) {
    const j = i + Math.floor(Math.random() * (pool.length - i));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.slice(0, k);
}

export function formatExplain(question: RawQuestion): string {
  return question.explain || question.explanation || "暂无解析。";
}

export function getQuestions(bank: QuizBank, topicKey: string, type: QuestionType): RawQuestion[] {
  const topic = bank[topicKey] as { [key in QuestionType]?: RawQuestion[] } | undefined;
  if (!topic) return [];

  return (topic[type] || []).map((question) =>
    Object.assign({}, question, {
      topic: topicKey,
    }),
  );
}

export function getAllQuestions(
  bank: QuizBank,
  topicKeys: string[],
  type: QuestionType,
): RawQuestion[] {
  return topicKeys.reduce<RawQuestion[]>(
    (result, topicKey) => result.concat(getQuestions(bank, topicKey, type)),
    [],
  );
}

// 按给定的题库下标顺序重排选项；不是「长度相符且每个下标恰好用一次」的排列就返回 null。
function restoreOptionOrder<T>(order: number[] | undefined, list: T[]): T[] | null {
  if (!Array.isArray(order) || order.length !== list.length) return null;

  const used = new Set<number>();
  const result: T[] = [];
  for (const index of order) {
    if (!Number.isInteger(index) || index < 0 || index >= list.length || used.has(index)) return null;
    used.add(index);
    result.push(list[index]);
  }
  return result;
}

export function normalizeQuestion(
  question: RawQuestion,
  type: QuestionType,
  topicName: string,
  fallbackTopic = "",
  optionOrder?: number[],
): QuizQuestion {
  const topic = question.topic || fallbackTopic;
  const difficulty = (question as { difficulty?: DifficultyLevel }).difficulty;

  if (type === "judge") {
    const correctAnswer: AnswerValue = question.answer ? "A" : "B";
    const options: QuestionOption[] = [
      { value: "A", text: "正确", isCorrect: correctAnswer === "A", buttonClass: "option-btn" },
      { value: "B", text: "错误", isCorrect: correctAnswer === "B", buttonClass: "option-btn" },
    ];

    return {
      id: makeQuestionId(topic),
      raw: question,
      topic,
      topicName,
      type,
      typeName: "判断题",
      difficulty,
      question: question.question,
      correctAnswer,
      options,
    };
  }

  if (type === "fill") {
    return {
      id: makeQuestionId(topic),
      raw: question,
      topic,
      topicName,
      type,
      typeName: "填空题",
      difficulty,
      question: question.question,
      correctAnswer: String(question.answer),
      options: [],
    };
  }

  if (type === "essay") {
    // 解答题没有客观答案可自动判分：correctAnswer 存参考答案，作答由学员自评（right / wrong）。
    return {
      id: makeQuestionId(topic),
      raw: question,
      topic,
      topicName,
      type,
      typeName: "解答题",
      difficulty,
      question: question.question,
      correctAnswer: String(question.answer),
      options: [],
    };
  }

  const choiceQuestion = question as ChoiceQuestion;
  const answerIndex = choiceQuestion.answer;
  const optionCount = choiceQuestion.options.length;
  // 题库结构测试会在源头拦住这两种脏数据，这里再留一道运行时告警：
  // 静默把越界答案兜成 A 会让学员被教错题，得让人看见。
  if (!Number.isInteger(answerIndex) || answerIndex < 0 || answerIndex >= optionCount) {
    console.warn(
      `[题库异常] 单选答案索引越界：answer=${answerIndex}，选项数=${optionCount}，题干=${choiceQuestion.question}`,
    );
  }
  if (optionCount > LETTERS.length) {
    console.warn(
      `[题库异常] 单选选项超过 ${LETTERS.length} 个：${optionCount} 个，题干=${choiceQuestion.question}`,
    );
  }
  // fixedOptions：选项本身就是「A/B/C/D」这类定位标签（图里的四个选项靠字母指代），
  // 打乱后题意会错位，所以按题库原序输出；其余题目照旧随机打乱。
  const orderedOptions = choiceQuestion.options.map((text, originalIndex) => ({
    text,
    originalIndex,
  }));
  // optionOrder 是网页端复原进行中的练习用的：那边只落盘「题库下标的显示顺序」，
  // 于是换个进程/实例也能还原出同一套选项。顺序不合法就退回正常打乱——正确答案是按最终顺序算的，
  // 最坏只是换个标号，不会把对的判成错的。
  const shuffledOptions =
    restoreOptionOrder(optionOrder, orderedOptions) ??
    (choiceQuestion.fixedOptions ? orderedOptions : shuffle(orderedOptions));
  const correctIndex = Math.max(
    0,
    shuffledOptions.findIndex((option) => option.originalIndex === answerIndex),
  );
  const correctAnswer = LETTERS[correctIndex] || "A";

  return {
    id: makeQuestionId(topic),
    raw: question,
    topic,
    topicName,
    type,
    typeName: "单选题",
    difficulty,
    question: question.question,
    correctAnswer,
    optionOrder: shuffledOptions.map((option) => option.originalIndex),
    options: shuffledOptions.map((option, index) => ({
      value: LETTERS[index] || "A",
      text: option.text,
      isCorrect: index === correctIndex,
      buttonClass: "option-btn",
    })),
  };
}

export function getQuestionText(question: QuizQuestion, type: QuestionType): string {
  if (type === "fill") {
    return question.question.replace(/____/g, "______");
  }

  return question.question;
}

/**
 * 按「题型 × 题量」抽一整条练习队列。
 *
 * `topicKeys` 传一个专题就是专题练习，传全部专题就是随机练习；`sections` 传多段就是
 * 试卷练习（20 单选 + 10 判断 + 10 填空）。题量不足时照常返回已抽到的题，并把缺口
 * 写进 `shortfall`，由页面提示用户——静默截断会让人误以为卷子是全的。
 */
export function buildPracticeQueue(
  bank: QuizBank,
  topicKeys: string[],
  sections: PracticeSection[],
  resolveTopicName: (topicKey: string) => string,
): PracticeQueue {
  const questions: QuizQuestion[] = [];
  const shortfall: string[] = [];

  sections.forEach((section) => {
    const picked = pickRandomMany(getAllQuestions(bank, topicKeys, section.type), section.count);

    if (section.count > 0 && picked.length < section.count) {
      shortfall.push(`${section.label}仅 ${picked.length}/${section.count} 题`);
    }

    picked.forEach((question) => {
      const topic = question.topic || "";
      questions.push(normalizeQuestion(question, section.type, resolveTopicName(topic), topic));
    });
  });

  return { questions, shortfall };
}

/** 错题身份：同专题下的同一道题算同一条，与选项顺序、答题时刻无关。 */
function wrongQuestionKey(item: WrongQuestionEntry): string {
  return `${item.topic || ""}\u0000${item.question}`;
}

/** 收敛错题本：同一道题重复答错只保留列表里靠前（较新）的那条。 */
export function dedupeWrongQuestions(list: WrongQuestionEntry[]): WrongQuestionEntry[] {
  const seen = new Set<string>();

  return list.filter((item) => {
    const key = wrongQuestionKey(item);
    if (seen.has(key)) return false;

    seen.add(key);
    return true;
  });
}

/** 记一道错题：已在列表里的同题记录被替换并提到最前，避免错题本被同一题刷屏。 */
export function upsertWrongQuestion(
  list: WrongQuestionEntry[],
  item: WrongQuestionEntry,
): WrongQuestionEntry[] {
  const key = wrongQuestionKey(item);

  return [item].concat(list.filter((existing) => wrongQuestionKey(existing) !== key));
}
