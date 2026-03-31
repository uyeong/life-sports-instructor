import { SUBJECTS, SUBJECT_NAME_BY_CODE } from "../constants/domain";
import {
  findQuestionByRef,
  getExamTitle,
  listQuestionsBySubjectCode,
  listQuestionsByYearVariantSubjects,
} from "../data";
import { makeQuestionKey } from "./keys";
import { createId } from "../lib/id";
import type { AnswerValue, ChoiceNumber } from "../types";
import type {
  AnswerCorrection,
  AttemptRecord,
  ExamSession,
  ExamVariant,
  GradeSummary,
  QuestionGradeResult,
  QuestionRef,
  SessionQuestion,
  SubjectGradeSummary,
  LicenseType,
  WrongNoteItem,
} from "../types/app";

function sortChoiceNumbers(values: ChoiceNumber[]): ChoiceNumber[] {
  return [...values].sort((a, b) => a - b);
}

export function normalizeAnswerValue(answer: AnswerValue): ChoiceNumber[] {
  if (typeof answer === "number") {
    return [answer];
  }
  if (Array.isArray(answer)) {
    return sortChoiceNumbers(answer);
  }
  return [];
}

function normalizeSelectedValues(values: ChoiceNumber[]): ChoiceNumber[] {
  return sortChoiceNumbers([...new Set(values)] as ChoiceNumber[]);
}

function arraysEqual(a: ChoiceNumber[], b: ChoiceNumber[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  return a.every((value, index) => value === b[index]);
}

function isCorrectSelection(selected: ChoiceNumber[], effectiveAnswer: ChoiceNumber[]): boolean {
  if (effectiveAnswer.length <= 1) {
    return arraysEqual(selected, effectiveAnswer);
  }

  // 복수 정답 인정 문항: 정답 후보 집합 안에서 하나 이상 고르면 정답으로 본다.
  return selected.length > 0 && selected.every((value) => effectiveAnswer.includes(value));
}

export function isAllCorrectSpecial(answer: ChoiceNumber[]): boolean {
  return arraysEqual(sortChoiceNumbers(answer), [1, 2, 3, 4]);
}

function calculateAccuracy(correctCount: number, totalCounted: number): number {
  if (totalCounted === 0) {
    return 0;
  }
  return Math.round((correctCount / totalCounted) * 1000) / 10;
}

function buildSummary(questionResults: QuestionGradeResult[]): GradeSummary {
  const totalCounted = questionResults.filter((item) => item.status !== "excluded").length;
  const correctCount = questionResults.filter((item) => item.status === "correct").length;
  const wrongCount = questionResults.filter((item) => item.status === "wrong").length;

  const subjectMap = new Map<string, SubjectGradeSummary>();

  for (const item of questionResults) {
    const subjectCode = item.ref.subjectCode;
    const prev = subjectMap.get(subjectCode) ?? {
      subjectCode,
      totalCounted: 0,
      correctCount: 0,
      wrongCount: 0,
      accuracy: 0,
    };

    if (item.status !== "excluded") {
      prev.totalCounted += 1;
    }
    if (item.status === "correct") {
      prev.correctCount += 1;
    }
    if (item.status === "wrong") {
      prev.wrongCount += 1;
    }

    prev.accuracy = calculateAccuracy(prev.correctCount, prev.totalCounted);
    subjectMap.set(subjectCode, prev);
  }

  const subjectSummaries = [...subjectMap.values()].sort((a, b) => a.subjectCode.localeCompare(b.subjectCode));

  return {
    totalCounted,
    correctCount,
    wrongCount,
    accuracy: calculateAccuracy(correctCount, totalCounted),
    subjectSummaries,
  };
}

export function gradeSession(
  questions: SessionQuestion[],
  answers: Record<string, ChoiceNumber[]>,
  correctionsByQuestionKey: Record<string, AnswerCorrection>
): { summary: GradeSummary; results: QuestionGradeResult[] } {
  const results: QuestionGradeResult[] = questions.map((question) => {
    const questionKey = makeQuestionKey(question.ref);
    const selected = normalizeSelectedValues(answers[questionKey] ?? []);
    const originalAnswer = normalizeAnswerValue(question.sourceAnswer);
    const isSpecial = isAllCorrectSpecial(originalAnswer);
    const correction = isSpecial ? correctionsByQuestionKey[questionKey] : undefined;
    const correctionApplied = Boolean(correction);
    const effectiveAnswer = correction ? sortChoiceNumbers(correction.answer) : originalAnswer;

    if (isSpecial && !correction) {
      return {
        questionKey,
        ref: question.ref,
        selected,
        correctAnswer: originalAnswer,
        status: "excluded",
        isAllCorrectSpecial: true,
        correctionApplied: false,
      };
    }

    const status = isCorrectSelection(selected, effectiveAnswer) ? "correct" : "wrong";

    return {
      questionKey,
      ref: question.ref,
      selected,
      correctAnswer: effectiveAnswer,
      status,
      isAllCorrectSpecial: isSpecial,
      correctionApplied,
    };
  });

  return {
    summary: buildSummary(results),
    results,
  };
}

function shuffleList<T>(list: T[]): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildSessionTitle(year: number | null, variant: ExamVariant | null, subjectCodes: string[], modeLabel: string) {
  const subjects = subjectCodes.map((code) => SUBJECT_NAME_BY_CODE[code]).join(", ");
  if (year && variant) {
    return `${modeLabel} · ${year}년 ${variant.toUpperCase()} · ${subjects}`;
  }
  return `${modeLabel} · ${subjects}`;
}

export function createYearBasedSession(params: {
  profileId: string;
  licenseType: LicenseType;
  year: number;
  variant: ExamVariant;
  subjectCodes: string[];
}): ExamSession {
  const questions = listQuestionsByYearVariantSubjects(params.year, params.variant, params.subjectCodes);
  const modeLabel = "연도/과목 풀이(연도 그대로)";

  return {
    id: createId("session"),
    profileId: params.profileId,
    mode: "year",
    title: buildSessionTitle(params.year, params.variant, params.subjectCodes, modeLabel),
    licenseType: params.licenseType,
    year: params.year,
    variant: params.variant,
    subjectCodes: params.subjectCodes,
    questions,
    answers: {},
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function createRandomMixedSession(params: {
  profileId: string;
  licenseType: LicenseType;
  subjectCodes: string[];
}): ExamSession {
  const questions: SessionQuestion[] = [];

  for (const subjectCode of params.subjectCodes) {
    const pool = listQuestionsBySubjectCode(subjectCode);
    const sampled = shuffleList(pool).slice(0, 20);
    questions.push(...sampled);
  }

  return {
    id: createId("session"),
    profileId: params.profileId,
    mode: "year",
    title: buildSessionTitle(null, null, params.subjectCodes, "연도/과목 풀이(전체 섞기)"),
    licenseType: params.licenseType,
    year: null,
    variant: null,
    subjectCodes: params.subjectCodes,
    questions,
    answers: {},
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function createWrongNoteSession(params: {
  profileId: string;
  licenseType: LicenseType;
  wrongNotes: WrongNoteItem[];
  subjectCode: string | null;
}): ExamSession {
  const filtered = params.subjectCode
    ? params.wrongNotes.filter((item) => item.subjectCode === params.subjectCode)
    : params.wrongNotes;

  const questions = filtered
    .map((item) => findQuestionByRef(item.ref))
    .filter((item): item is SessionQuestion => Boolean(item));

  const subjectCodes = params.subjectCode ? [params.subjectCode] : [...new Set(questions.map((item) => item.ref.subjectCode))];

  const title =
    params.subjectCode && SUBJECT_NAME_BY_CODE[params.subjectCode]
      ? `오답노트 · ${SUBJECT_NAME_BY_CODE[params.subjectCode]}`
      : "오답노트 · 전체";

  return {
    id: createId("session"),
    profileId: params.profileId,
    mode: "wrong-note",
    title,
    licenseType: params.licenseType,
    year: null,
    variant: null,
    subjectCodes,
    questions,
    answers: {},
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function createAttemptFromSession(
  session: ExamSession,
  correctionsByQuestionKey: Record<string, AnswerCorrection>
): AttemptRecord {
  const graded = gradeSession(session.questions, session.answers, correctionsByQuestionKey);
  return {
    id: createId("attempt"),
    profileId: session.profileId,
    sessionId: session.id,
    mode: session.mode,
    title: session.title,
    year: session.year,
    variant: session.variant,
    subjectCodes: session.subjectCodes,
    submittedAt: new Date().toISOString(),
    questions: session.questions,
    answers: session.answers,
    gradeSummary: graded.summary,
    questionResults: graded.results,
  };
}

export function regradeAttempt(
  attempt: AttemptRecord,
  correctionsByQuestionKey: Record<string, AnswerCorrection>
): AttemptRecord {
  const graded = gradeSession(attempt.questions, attempt.answers, correctionsByQuestionKey);
  return {
    ...attempt,
    gradeSummary: graded.summary,
    questionResults: graded.results,
  };
}

export function updateWrongNotesOnSubmit(params: {
  current: WrongNoteItem[];
  attempt: AttemptRecord;
}): WrongNoteItem[] {
  const map = new Map<string, WrongNoteItem>();
  for (const item of params.current) {
    map.set(item.questionKey, item);
  }

  for (const result of params.attempt.questionResults) {
    if (result.status !== "wrong") {
      continue;
    }
    const current = map.get(result.questionKey);
    if (!current) {
      map.set(result.questionKey, {
        questionKey: result.questionKey,
        ref: result.ref,
        subjectCode: result.ref.subjectCode,
        wrongCount: 1,
        lastWrongAt: params.attempt.submittedAt,
      });
      continue;
    }

    map.set(result.questionKey, {
      ...current,
      wrongCount: current.wrongCount + 1,
      lastWrongAt: params.attempt.submittedAt,
    });
  }

  if (params.attempt.mode === "wrong-note") {
    for (const result of params.attempt.questionResults) {
      if (result.status === "correct") {
        map.delete(result.questionKey);
      }
    }
  }

  return [...map.values()].sort((a, b) => b.lastWrongAt.localeCompare(a.lastWrongAt));
}

export function getQuestionAnswerKind(question: SessionQuestion): "single" | "multi" {
  return Array.isArray(question.sourceAnswer) ? "multi" : "single";
}

export function formatExamLabel(year: number | null, variant: ExamVariant | null): string {
  if (!year || !variant) {
    return "-";
  }
  return getExamTitle(year, variant);
}

export function getSubjectLabel(subjectCode: string): string {
  return SUBJECT_NAME_BY_CODE[subjectCode] ?? subjectCode;
}

export function getSubjectListText(subjectCodes: string[]): string {
  const ordered = SUBJECTS.filter((item) => subjectCodes.includes(item.code));
  return ordered.map((item) => item.name).join(", ");
}

export function ensureSessionAnswer(
  session: ExamSession,
  questionRef: QuestionRef,
  nextValues: ChoiceNumber[]
): ExamSession {
  const questionKey = makeQuestionKey(questionRef);
  return {
    ...session,
    answers: {
      ...session.answers,
      [questionKey]: normalizeSelectedValues(nextValues),
    },
    updatedAt: new Date().toISOString(),
  };
}

export function getUnansweredCount(session: ExamSession): number {
  let unanswered = 0;
  for (const question of session.questions) {
    const questionKey = makeQuestionKey(question.ref);
    const selected = session.answers[questionKey] ?? [];
    if (selected.length === 0) {
      unanswered += 1;
    }
  }
  return unanswered;
}
