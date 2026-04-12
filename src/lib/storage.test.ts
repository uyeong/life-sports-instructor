import { describe, expect, it } from "vitest";
import type {
  AnswerCorrection,
  AppStorageState,
  AttemptRecord,
  ExamSession,
  Profile,
  WrongNoteItem,
} from "../types";
import {
  createEmptyAppState,
  mergeImportedState,
  parseImportPayloadText,
  toExportPayload,
} from "./storage";

function createProfile(id: string, name: string): Profile {
  return {
    id,
    name,
    licenseType: "professional-2",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function createSession(profileId: string): ExamSession {
  return {
    id: "session-1",
    profileId,
    mode: "year",
    title: "연도/과목 풀이(연도 그대로) · 2024년 · 스포츠사회학",
    licenseType: "professional-2",
    year: 2024,
    variant: "b",
    subjectCodes: ["11"],
    questions: [
      {
        ref: { examId: "2024-2nd-written-b", subjectCode: "11", questionId: "11-01" },
        number: 1,
        prompt: "문항",
        options: [],
        assets: [],
        sourceAnswer: 2,
      },
    ],
    answers: {
      "2024-2nd-written-b::11::11-01": [2],
    },
    startedAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function createAttempt(profileId: string): AttemptRecord {
  return {
    id: "attempt-1",
    profileId,
    sessionId: "session-1",
    mode: "year",
    title: "연도/과목 풀이(연도 그대로) · 2024년 · 스포츠사회학",
    year: 2024,
    variant: "b",
    subjectCodes: ["11"],
    submittedAt: "2026-01-01T00:10:00.000Z",
    questions: [
      {
        ref: { examId: "2024-2nd-written-b", subjectCode: "11", questionId: "11-01" },
        number: 1,
        prompt: "문항",
        options: [],
        assets: [],
        sourceAnswer: 2,
      },
    ],
    answers: {
      "2024-2nd-written-b::11::11-01": [2],
    },
    gradeSummary: {
      totalCounted: 1,
      correctCount: 1,
      wrongCount: 0,
      accuracy: 100,
      subjectSummaries: [
        {
          subjectCode: "11",
          totalCounted: 1,
          correctCount: 1,
          wrongCount: 0,
          accuracy: 100,
        },
      ],
    },
    questionResults: [
      {
        questionKey: "2024-2nd-written-b::11::11-01",
        ref: { examId: "2024-2nd-written-b", subjectCode: "11", questionId: "11-01" },
        selected: [2],
        correctAnswer: [2],
        status: "correct",
        isAllCorrectSpecial: false,
        correctionApplied: false,
      },
    ],
  };
}

function createWrongNote(): WrongNoteItem {
  return {
    questionKey: "2024-2nd-written-b::11::11-01",
    ref: { examId: "2024-2nd-written-b", subjectCode: "11", questionId: "11-01" },
    subjectCode: "11",
    wrongCount: 2,
    lastWrongAt: "2026-01-01T00:20:00.000Z",
  };
}

function createCorrection(updatedAt: string, answer: AnswerCorrection["answer"]): AnswerCorrection {
  return {
    questionKey: "2024-2nd-written-b::11::11-01",
    answer,
    updatedAt,
  };
}

describe("storage export/import", () => {
  it("exports current state into payload envelope and parses it back", () => {
    const state = createEmptyAppState();
    const payload = toExportPayload(state);
    const parsed = parseImportPayloadText(JSON.stringify(payload));

    expect(payload.version).toBe(1);
    expect(typeof payload.exportedAt).toBe("string");
    expect(parsed).toEqual(state);
  });

  it("merges imported profiles while remapping conflicting profile ids", () => {
    const current = createEmptyAppState();
    current.profiles = [createProfile("profile-1", "현재 프로필")];
    current.activeProfileId = "profile-1";
    current.profileDataById["profile-1"] = {
      activeSession: null,
      wrongNotes: [],
      history: [],
    };

    const incoming: AppStorageState = {
      version: 1,
      profiles: [createProfile("profile-1", "가져온 프로필")],
      activeProfileId: "profile-1",
      profileDataById: {
        "profile-1": {
          activeSession: createSession("profile-1"),
          wrongNotes: [createWrongNote()],
          history: [createAttempt("profile-1")],
        },
      },
      correctionsByQuestionKey: {
        "2024-2nd-written-b::11::11-01": createCorrection("2026-01-01T00:30:00.000Z", [1, 2]),
      },
    };

    const merged = mergeImportedState(current, incoming);

    expect(merged.profiles).toHaveLength(2);
    expect(merged.profiles[0]?.id).toBe("profile-1");
    expect(merged.profiles[1]?.id).not.toBe("profile-1");

    const importedProfileId = merged.profiles[1]?.id;
    expect(importedProfileId).toBeTruthy();
    expect(importedProfileId && merged.profileDataById[importedProfileId].history).toHaveLength(1);
    expect(importedProfileId && merged.profileDataById[importedProfileId].wrongNotes).toHaveLength(1);
  });

  it("normalizes legacy b-form exam ids to canonical yearly ids during import merge", () => {
    const incoming: AppStorageState = {
      version: 1,
      profiles: [createProfile("profile-legacy", "레거시 프로필")],
      activeProfileId: "profile-legacy",
      profileDataById: {
        "profile-legacy": {
          activeSession: createSession("profile-legacy"),
          wrongNotes: [createWrongNote()],
          history: [createAttempt("profile-legacy")],
        },
      },
      correctionsByQuestionKey: {
        "2024-2nd-written-b::11::11-01": createCorrection("2026-01-01T00:30:00.000Z", [1, 2]),
      },
    };

    const merged = mergeImportedState(createEmptyAppState(), incoming);
    const profileData = merged.profileDataById["profile-legacy"];

    expect(profileData.activeSession?.variant).toBeNull();
    expect(profileData.activeSession?.questions[0]?.ref.examId).toBe("2024-2nd-written");
    expect(Object.keys(profileData.activeSession?.answers ?? {})).toEqual(["2024-2nd-written::11::11-01"]);
    expect(profileData.history[0]?.questionResults[0]?.questionKey).toBe("2024-2nd-written::11::11-01");
    expect(profileData.wrongNotes[0]?.questionKey).toBe("2024-2nd-written::11::11-01");
    expect(Object.keys(merged.correctionsByQuestionKey)).toEqual(["2024-2nd-written::11::11-01"]);
  });

  it("keeps the newest correction when merging imported data", () => {
    const current = createEmptyAppState();
    current.correctionsByQuestionKey["2024-2nd-written::11::11-01"] = {
      questionKey: "2024-2nd-written::11::11-01",
      answer: [3],
      updatedAt: "2026-01-01T00:40:00.000Z",
    };

    const incoming: AppStorageState = {
      version: 1,
      profiles: [],
      activeProfileId: null,
      profileDataById: {},
      correctionsByQuestionKey: {
        "2024-2nd-written-b::11::11-01": createCorrection("2026-01-01T00:30:00.000Z", [1, 2]),
      },
    };

    const merged = mergeImportedState(current, incoming);

    expect(merged.correctionsByQuestionKey["2024-2nd-written::11::11-01"]).toEqual({
      questionKey: "2024-2nd-written::11::11-01",
      answer: [3],
      updatedAt: "2026-01-01T00:40:00.000Z",
    });
  });
});
