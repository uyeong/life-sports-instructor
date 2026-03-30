import exam2021A from "./2021-2nd-written-a.json";
import exam2021B from "./2021-2nd-written-b.json";
import exam2022A from "./2022-2nd-written-a.json";
import exam2022B from "./2022-2nd-written-b.json";
import exam2023A from "./2023-2nd-written-a.json";
import exam2023B from "./2023-2nd-written-b.json";
import exam2024A from "./2024-2nd-written-a.json";
import exam2024B from "./2024-2nd-written-b.json";
import exam2025 from "./2025-2nd-written.json";
import type { WrittenExam } from "../types";
import type { ExamVariant, QuestionRef, SessionQuestion } from "../types/app";

export interface YearOption {
  year: number;
  variants: ExamVariant[];
}

const WRITTEN_EXAMS = [
  exam2021A,
  exam2021B,
  exam2022A,
  exam2022B,
  exam2023A,
  exam2023B,
  exam2024A,
  exam2024B,
  exam2025,
] as WrittenExam[];

function parseVariant(value: string): ExamVariant {
  if (value === "A") {
    return "a";
  }
  if (value === "B") {
    return "b";
  }
  return "integrated";
}

export interface ExamMeta {
  examId: string;
  year: number;
  variant: ExamVariant;
  title: string;
}

export const EXAM_META_LIST: ExamMeta[] = WRITTEN_EXAMS.map((exam) => ({
  examId: exam.id,
  year: exam.year,
  variant: parseVariant(exam.type),
  title: exam.title,
}));

export const EXAM_BY_ID = WRITTEN_EXAMS.reduce<Record<string, WrittenExam>>((acc, exam) => {
  acc[exam.id] = exam;
  return acc;
}, {});

export const YEAR_OPTIONS: YearOption[] = EXAM_META_LIST.reduce<YearOption[]>((acc, meta) => {
  const existing = acc.find((item) => item.year === meta.year);
  if (existing) {
    if (!existing.variants.includes(meta.variant)) {
      existing.variants.push(meta.variant);
    }
    return acc;
  }
  acc.push({ year: meta.year, variants: [meta.variant] });
  return acc;
}, []).sort((a, b) => a.year - b.year);

for (const item of YEAR_OPTIONS) {
  item.variants.sort((a, b) => {
    const order: Record<ExamVariant, number> = { a: 1, b: 2, integrated: 3 };
    return order[a] - order[b];
  });
}

export function findExamByYearVariant(year: number, variant: ExamVariant): WrittenExam | null {
  const targetMeta = EXAM_META_LIST.find((meta) => meta.year === year && meta.variant === variant);
  if (!targetMeta) {
    return null;
  }
  return EXAM_BY_ID[targetMeta.examId] ?? null;
}

export function findQuestionByRef(ref: QuestionRef): SessionQuestion | null {
  const exam = EXAM_BY_ID[ref.examId];
  if (!exam) {
    return null;
  }
  const subject = exam.subjects.find((item) => item.code === ref.subjectCode);
  if (!subject) {
    return null;
  }
  const question = subject.questions.find((item) => item.id === ref.questionId);
  if (!question) {
    return null;
  }
  return {
    ref,
    number: question.number,
    prompt: question.prompt,
    options: question.options,
    assets: question.assets,
    sourceAnswer: question.answer,
  };
}

export function listQuestionsBySubjectCode(subjectCode: string): SessionQuestion[] {
  const questions: SessionQuestion[] = [];
  for (const exam of WRITTEN_EXAMS) {
    const subject = exam.subjects.find((item) => item.code === subjectCode);
    if (!subject) {
      continue;
    }
    for (const question of subject.questions) {
      questions.push({
        ref: { examId: exam.id, subjectCode, questionId: question.id },
        number: question.number,
        prompt: question.prompt,
        options: question.options,
        assets: question.assets,
        sourceAnswer: question.answer,
      });
    }
  }
  return questions;
}

export function listQuestionsByYearVariantSubjects(
  year: number,
  variant: ExamVariant,
  subjectCodes: string[]
): SessionQuestion[] {
  const exam = findExamByYearVariant(year, variant);
  if (!exam) {
    return [];
  }

  const questions: SessionQuestion[] = [];
  for (const subjectCode of subjectCodes) {
    const subject = exam.subjects.find((item) => item.code === subjectCode);
    if (!subject) {
      continue;
    }
    for (const question of subject.questions) {
      questions.push({
        ref: { examId: exam.id, subjectCode, questionId: question.id },
        number: question.number,
        prompt: question.prompt,
        options: question.options,
        assets: question.assets,
        sourceAnswer: question.answer,
      });
    }
  }
  return questions;
}

export function getExamTitle(year: number, variant: ExamVariant): string {
  const exam = findExamByYearVariant(year, variant);
  return exam ? exam.title : `${year}년 ${variant}`;
}

export { WRITTEN_EXAMS };
