import type {
  AppStorageState,
  ExportPayload,
  ProfileData,
  AnswerCorrection,
  WrongNoteItem,
  AttemptRecord,
  ExamSession,
  SessionQuestion,
  QuestionGradeResult,
  QuestionRef,
} from "../types/app";
import type { ChoiceNumber } from "../types";
import { createId } from "./id";
import { canonicalizeQuestionRef, makeQuestionKey, parseQuestionKey } from "../domain/keys";

const STORAGE_KEY = "life_sports_instructor_app_state";
const STORAGE_VERSION = 1;

function createEmptyProfileData(): ProfileData {
  return {
    activeSession: null,
    wrongNotes: [],
    history: [],
  };
}

export function createEmptyAppState(): AppStorageState {
  return {
    version: STORAGE_VERSION,
    profiles: [],
    activeProfileId: null,
    profileDataById: {},
    correctionsByQuestionKey: {},
  };
}

function normalizeQuestionRef(value: QuestionRef): QuestionRef {
  return canonicalizeQuestionRef(value);
}

function normalizeAnswersMap(value: unknown): Record<string, ChoiceNumber[]> {
  if (!value || typeof value !== "object") {
    return {};
  }

  const next: Record<string, ChoiceNumber[]> = {};
  for (const [questionKey, selected] of Object.entries(value as Record<string, ChoiceNumber[]>)) {
    const parsed = parseQuestionKey(questionKey);
    const normalizedKey = parsed ? makeQuestionKey(parsed) : questionKey;
    next[normalizedKey] = Array.isArray(selected) ? selected : [];
  }
  return next;
}

function normalizeSessionQuestion(question: SessionQuestion): SessionQuestion {
  return {
    ...question,
    ref: normalizeQuestionRef(question.ref),
  };
}

function normalizeQuestionGradeResult(result: QuestionGradeResult): QuestionGradeResult {
  const normalizedRef = normalizeQuestionRef(result.ref);
  return {
    ...result,
    ref: normalizedRef,
    questionKey: makeQuestionKey(normalizedRef),
  };
}

function normalizeExamSession(value: ExamSession | null | undefined): ExamSession | null {
  if (!value) {
    return null;
  }

  return {
    ...value,
    variant: null,
    questions: Array.isArray(value.questions) ? value.questions.map(normalizeSessionQuestion) : [],
    answers: normalizeAnswersMap(value.answers),
  };
}

function normalizeAttemptRecord(value: AttemptRecord): AttemptRecord {
  return {
    ...value,
    variant: null,
    questions: Array.isArray(value.questions) ? value.questions.map(normalizeSessionQuestion) : [],
    answers: normalizeAnswersMap(value.answers),
    questionResults: Array.isArray(value.questionResults) ? value.questionResults.map(normalizeQuestionGradeResult) : [],
  };
}

function normalizeWrongNotes(items: WrongNoteItem[]): WrongNoteItem[] {
  const map = new Map<string, WrongNoteItem>();
  for (const item of items) {
    const normalizedRef = normalizeQuestionRef(item.ref);
    const normalizedKey = makeQuestionKey(normalizedRef);
    const normalizedItem = {
      ...item,
      ref: normalizedRef,
      questionKey: normalizedKey,
    };
    const prev = map.get(normalizedKey);
    if (!prev) {
      map.set(normalizedKey, normalizedItem);
      continue;
    }
    map.set(normalizedKey, {
      ...normalizedItem,
      wrongCount: Math.max(prev.wrongCount, item.wrongCount),
      lastWrongAt: prev.lastWrongAt > item.lastWrongAt ? prev.lastWrongAt : item.lastWrongAt,
    });
  }
  return [...map.values()];
}

function sanitizeProfileData(value: unknown): ProfileData {
  const raw = typeof value === "object" && value ? (value as Partial<ProfileData>) : {};
  return {
    activeSession: normalizeExamSession(raw.activeSession ?? null),
    wrongNotes: normalizeWrongNotes(raw.wrongNotes ?? []),
    history: Array.isArray(raw.history) ? raw.history.map((item) => normalizeAttemptRecord(item as AttemptRecord)) : [],
  };
}

function sanitizeCorrections(value: unknown): Record<string, AnswerCorrection> {
  if (!value || typeof value !== "object") {
    return {};
  }

  const next: Record<string, AnswerCorrection> = {};
  for (const [questionKey, correction] of Object.entries(value as Record<string, AnswerCorrection>)) {
    const parsed = parseQuestionKey(questionKey);
    const normalizedKey = parsed ? makeQuestionKey(parsed) : questionKey;
    next[normalizedKey] = {
      ...correction,
      questionKey: normalizedKey,
    };
  }
  return next;
}

function ensureState(raw: unknown): AppStorageState {
  if (!raw || typeof raw !== "object") {
    return createEmptyAppState();
  }

  const candidate = raw as Partial<AppStorageState>;
  const base = createEmptyAppState();

  const profiles = Array.isArray(candidate.profiles) ? candidate.profiles : [];
  const profileDataByIdRaw = candidate.profileDataById ?? {};

  const profileDataById = Object.entries(profileDataByIdRaw).reduce<Record<string, ProfileData>>(
    (acc, [profileId, profileData]) => {
      acc[profileId] = sanitizeProfileData(profileData);
      return acc;
    },
    {}
  );

  for (const profile of profiles) {
    if (!profileDataById[profile.id]) {
      profileDataById[profile.id] = createEmptyProfileData();
    }
  }

  const activeProfileId =
    typeof candidate.activeProfileId === "string" && profiles.some((item) => item.id === candidate.activeProfileId)
      ? candidate.activeProfileId
      : profiles[0]?.id ?? null;

  return {
    ...base,
    version: STORAGE_VERSION,
    profiles,
    activeProfileId,
    profileDataById,
    correctionsByQuestionKey: sanitizeCorrections(candidate.correctionsByQuestionKey),
  };
}

export function loadAppState(): AppStorageState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return createEmptyAppState();
    }
    return ensureState(JSON.parse(raw));
  } catch {
    return createEmptyAppState();
  }
}

export function saveAppState(state: AppStorageState): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function getProfileData(state: AppStorageState, profileId: string | null): ProfileData {
  if (!profileId) {
    return createEmptyProfileData();
  }
  return state.profileDataById[profileId] ?? createEmptyProfileData();
}

export function withProfileData(
  state: AppStorageState,
  profileId: string,
  updater: (prev: ProfileData) => ProfileData
): AppStorageState {
  const prev = getProfileData(state, profileId);
  return {
    ...state,
    profileDataById: {
      ...state.profileDataById,
      [profileId]: updater(prev),
    },
  };
}

export function toExportPayload(state: AppStorageState): ExportPayload {
  return {
    version: STORAGE_VERSION,
    exportedAt: new Date().toISOString(),
    data: state,
  };
}

function mergeCorrections(
  current: Record<string, AnswerCorrection>,
  incoming: Record<string, AnswerCorrection>
): Record<string, AnswerCorrection> {
  const next = { ...current };
  for (const [questionKey, incomingItem] of Object.entries(incoming)) {
    const currentItem = next[questionKey];
    if (!currentItem || currentItem.updatedAt < incomingItem.updatedAt) {
      next[questionKey] = incomingItem;
    }
  }
  return next;
}

export function mergeImportedState(current: AppStorageState, incomingRaw: unknown): AppStorageState {
  const incoming = ensureState(incomingRaw);
  const existingIds = new Set(current.profiles.map((item) => item.id));
  const profileIdMap = new Map<string, string>();

  const incomingProfiles = incoming.profiles.map((profile) => {
    let nextId = profile.id;
    if (existingIds.has(nextId)) {
      nextId = createId("profile");
    }
    existingIds.add(nextId);
    profileIdMap.set(profile.id, nextId);
    return { ...profile, id: nextId };
  });

  const mergedProfiles = [...current.profiles, ...incomingProfiles];
  const mergedProfileDataById = { ...current.profileDataById };

  for (const [oldId, incomingProfileData] of Object.entries(incoming.profileDataById)) {
    const remappedId = profileIdMap.get(oldId);
    if (!remappedId) {
      continue;
    }
    const normalizedIncoming = sanitizeProfileData(incomingProfileData);
    const currentData = mergedProfileDataById[remappedId] ?? createEmptyProfileData();

    mergedProfileDataById[remappedId] = {
      activeSession: currentData.activeSession ?? normalizedIncoming.activeSession,
      wrongNotes: normalizeWrongNotes([...currentData.wrongNotes, ...normalizedIncoming.wrongNotes]),
      history: [...currentData.history, ...normalizedIncoming.history],
    };
  }

  for (const profile of mergedProfiles) {
    if (!mergedProfileDataById[profile.id]) {
      mergedProfileDataById[profile.id] = createEmptyProfileData();
    }
  }

  const incomingActiveProfileId = incoming.activeProfileId ? profileIdMap.get(incoming.activeProfileId) ?? null : null;

  return {
    version: STORAGE_VERSION,
    profiles: mergedProfiles,
    activeProfileId: current.activeProfileId ?? incomingActiveProfileId,
    profileDataById: mergedProfileDataById,
    correctionsByQuestionKey: mergeCorrections(
      current.correctionsByQuestionKey,
      incoming.correctionsByQuestionKey
    ),
  };
}

export function parseImportPayloadText(text: string): unknown {
  const parsed = JSON.parse(text) as ExportPayload | AppStorageState;
  if (parsed && typeof parsed === "object" && "data" in parsed) {
    return (parsed as ExportPayload).data;
  }
  return parsed;
}

export { STORAGE_KEY, STORAGE_VERSION };
