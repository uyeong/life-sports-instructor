import type { QuestionRef } from "../types/app";

export function makeQuestionKey(ref: QuestionRef): string {
  return `${ref.examId}::${ref.subjectCode}::${ref.questionId}`;
}

export function parseQuestionKey(questionKey: string): QuestionRef | null {
  const [examId, subjectCode, questionId] = questionKey.split("::");
  if (!examId || !subjectCode || !questionId) {
    return null;
  }
  return { examId, subjectCode, questionId };
}
