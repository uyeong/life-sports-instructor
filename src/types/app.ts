import type { AnswerValue, ChoiceNumber, ExamOption, QuestionAsset } from "./exam";

export type LicenseType =
  | "professional-2"
  | "life-2"
  | "disabled-2"
  | "youth"
  | "senior";

export type PracticeMode = "year" | "mock-year" | "mock-random" | "wrong-note";

export type ExamVariant = "a" | "b" | "integrated";

export type RoutePath =
  | "/"
  | "/home"
  | "/config"
  | "/exam"
  | "/result"
  | "/wrong-note"
  | "/history"
  | "/settings";

export interface Profile {
  id: string;
  name: string;
  licenseType: LicenseType;
  createdAt: string;
  updatedAt: string;
}

export interface QuestionRef {
  examId: string;
  subjectCode: string;
  questionId: string;
}

export interface SessionQuestion {
  ref: QuestionRef;
  number: number;
  prompt: string;
  options: ExamOption[];
  assets: QuestionAsset[];
  sourceAnswer: AnswerValue;
}

export interface ExamSession {
  id: string;
  profileId: string;
  mode: PracticeMode;
  title: string;
  licenseType: LicenseType;
  year: number | null;
  variant: ExamVariant | null;
  subjectCodes: string[];
  questions: SessionQuestion[];
  answers: Record<string, ChoiceNumber[]>;
  startedAt: string;
  updatedAt: string;
}

export type GradeStatus = "correct" | "wrong" | "excluded";

export interface QuestionGradeResult {
  questionKey: string;
  ref: QuestionRef;
  selected: ChoiceNumber[];
  correctAnswer: ChoiceNumber[];
  status: GradeStatus;
  isAllCorrectSpecial: boolean;
  correctionApplied: boolean;
}

export interface SubjectGradeSummary {
  subjectCode: string;
  totalCounted: number;
  correctCount: number;
  wrongCount: number;
  accuracy: number;
}

export interface GradeSummary {
  totalCounted: number;
  correctCount: number;
  wrongCount: number;
  accuracy: number;
  subjectSummaries: SubjectGradeSummary[];
}

export interface AttemptRecord {
  id: string;
  profileId: string;
  sessionId: string;
  mode: PracticeMode;
  title: string;
  year: number | null;
  variant: ExamVariant | null;
  subjectCodes: string[];
  submittedAt: string;
  questions: SessionQuestion[];
  answers: Record<string, ChoiceNumber[]>;
  gradeSummary: GradeSummary;
  questionResults: QuestionGradeResult[];
}

export interface WrongNoteItem {
  questionKey: string;
  ref: QuestionRef;
  subjectCode: string;
  wrongCount: number;
  lastWrongAt: string;
}

export interface AnswerCorrection {
  questionKey: string;
  answer: ChoiceNumber[];
  updatedAt: string;
}

export interface ProfileData {
  activeSession: ExamSession | null;
  wrongNotes: WrongNoteItem[];
  history: AttemptRecord[];
}

export interface AppStorageState {
  version: number;
  profiles: Profile[];
  activeProfileId: string | null;
  profileDataById: Record<string, ProfileData>;
  correctionsByQuestionKey: Record<string, AnswerCorrection>;
}

export interface ExportPayload {
  version: number;
  exportedAt: string;
  data: AppStorageState;
}
