import exam2020 from "./2020-2nd-written.json";
import exam2021 from "./2021-2nd-written.json";
import exam2022 from "./2022-2nd-written.json";
import exam2023 from "./2023-2nd-written.json";
import exam2024 from "./2024-2nd-written.json";
import exam2025 from "./2025-2nd-written.json";
import type { WrittenExam } from "../types";
import type { QuestionRef, SessionQuestion } from "../types/app";
import { canonicalizeQuestionRef } from "../domain/keys";

const WRITTEN_EXAMS = [
  exam2020,
  exam2021,
  exam2022,
  exam2023,
  exam2024,
  exam2025,
] as WrittenExam[];

export interface ExamMeta {
  examId: string;
  year: number;
  title: string;
}

export const EXAM_META_LIST: ExamMeta[] = WRITTEN_EXAMS.map((exam) => ({
  examId: exam.id,
  year: exam.year,
  title: exam.title,
}));

export const EXAM_BY_ID = WRITTEN_EXAMS.reduce<Record<string, WrittenExam>>((acc, exam) => {
  acc[exam.id] = exam;
  return acc;
}, {});

export const YEAR_OPTIONS: number[] = EXAM_META_LIST.map((meta) => meta.year).sort((a, b) => a - b);

export function findExamByYear(year: number): WrittenExam | null {
  const targetMeta = EXAM_META_LIST.find((meta) => meta.year === year);
  return targetMeta ? EXAM_BY_ID[targetMeta.examId] ?? null : null;
}

export function listAvailableSubjectCodesByYear(year: number): string[] {
  const exam = findExamByYear(year);
  if (!exam) {
    return [];
  }
  return exam.subjects.map((subject) => subject.code);
}

export function findQuestionByRef(ref: QuestionRef): SessionQuestion | null {
  const normalizedRef = canonicalizeQuestionRef(ref);
  const exam = EXAM_BY_ID[normalizedRef.examId];
  if (!exam) {
    return null;
  }
  const subject = exam.subjects.find((item) => item.code === normalizedRef.subjectCode);
  if (!subject) {
    return null;
  }
  const question = subject.questions.find((item) => item.id === normalizedRef.questionId);
  if (!question) {
    return null;
  }
  return {
    ref: normalizedRef,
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

export function listQuestionsByYearSubjects(year: number, subjectCodes: string[]): SessionQuestion[] {
  const exam = findExamByYear(year);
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

export function getExamTitle(year: number): string {
  const exam = findExamByYear(year);
  return exam ? exam.title : `${year}년`;
}

export { WRITTEN_EXAMS };
