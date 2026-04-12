import type { QuestionRef } from "../types/app";

export function canonicalizeExamId(examId: string): string {
  return examId.replace(/-written-(a|b)$/i, "-written");
}

export function canonicalizeQuestionRef(ref: QuestionRef): QuestionRef {
  return {
    ...ref,
    examId: canonicalizeExamId(ref.examId),
  };
}

export function makeQuestionKey(ref: QuestionRef): string {
  const normalized = canonicalizeQuestionRef(ref);
  return `${normalized.examId}::${normalized.subjectCode}::${normalized.questionId}`;
}

export function parseQuestionKey(questionKey: string): QuestionRef | null {
  const [examId, subjectCode, questionId] = questionKey.split("::");
  if (!examId || !subjectCode || !questionId) {
    return null;
  }
  return canonicalizeQuestionRef({ examId, subjectCode, questionId });
}
