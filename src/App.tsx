import { useEffect, useMemo, useState } from "react";
import {
  EXAM_VARIANT_LABEL,
  LICENSE_LABEL_BY_TYPE,
  LICENSE_META_LIST,
  OPTIONAL_SUBJECT_CODES,
  SUBJECTS,
} from "./constants/domain";
import { YEAR_OPTIONS } from "./data";
import {
  createAttemptFromSession,
  createRandomMixedSession,
  createWrongNoteSession,
  createYearBasedSession,
  ensureSessionAnswer,
  formatExamLabel,
  getQuestionAnswerKind,
  getSubjectLabel,
  getSubjectListText,
  getUnansweredCount,
  regradeAttempt,
  updateWrongNotesOnSubmit,
} from "./domain/exam";
import { makeQuestionKey } from "./domain/keys";
import {
  createInitialOptionalSelection,
  getOptionalMaxCount,
  getRequiredSubjectCodes,
  isValidSelection,
  resolveSubjectCodes,
} from "./domain/rules";
import { createId } from "./lib/id";
import { useHashRouter } from "./lib/router";
import {
  getProfileData,
  mergeImportedState,
  parseImportPayloadText,
  saveAppState,
  toExportPayload,
  withProfileData,
  loadAppState,
} from "./lib/storage";
import type {
  ChoiceNumber,
  ExamVariant,
  Profile,
  SessionQuestion,
  LicenseType,
  QuestionGradeResult,
} from "./types";

type ConfigMode = "year";
type SubjectPickMode = "license-rule" | "single-subject";
type QuestionSetMode = "year-based" | "all-random";
type ConfigStep = "setup" | "subjects";

const MODE_LABEL: Record<ConfigMode | "wrong-note", string> = {
  year: "연도/과목 풀이",
  "wrong-note": "오답노트",
};

function formatDateTime(value: string): string {
  const date = new Date(value);
  return date.toLocaleString("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatChoices(values: ChoiceNumber[]): string {
  if (values.length === 0) {
    return "미응답";
  }
  return values.join(", ");
}

function getFocusMessage(): string {
  const hour = new Date().getHours();
  if (hour < 12) {
    return "가볍게 시작해 집중 리듬을 만드세요.";
  }
  if (hour < 18) {
    return "지금 풀이 1회가 오늘 학습량을 크게 올려줍니다.";
  }
  return "마무리 복습으로 오답 패턴을 정리해 보세요.";
}

function getResultTone(accuracy: number): string {
  if (accuracy >= 90) {
    return "안정적인 점수입니다. 유지가 핵심입니다.";
  }
  if (accuracy >= 75) {
    return "좋은 흐름입니다. 오답 과목만 좁혀서 보완하세요.";
  }
  if (accuracy >= 60) {
    return "기초는 잡혔습니다. 오답노트 재풀이가 효과적입니다.";
  }
  return "과목을 좁혀 한 번 더 풀면 점수 회복이 빠릅니다.";
}

function buildAssetAltText(params: {
  subjectCode: string;
  questionNumber: number;
  questionId: string;
  assetOrder: number;
}): string {
  return `${getSubjectLabel(params.subjectCode)} ${params.questionNumber}번(${params.questionId}) 원문 이미지 ${params.assetOrder}`;
}

function resolveAssetPath(path: string): string {
  if (/^(?:https?:)?\/\//.test(path)) {
    return path;
  }

  const normalizedPath = path.startsWith("/") ? path.slice(1) : path;
  return `${import.meta.env.BASE_URL}${normalizedPath}`;
}

function createEmptyProfileName(): string {
  return "";
}

export default function App() {
  const { route, navigate } = useHashRouter();
  const [state, setState] = useState(() => loadAppState());

  const [newProfileName, setNewProfileName] = useState(createEmptyProfileName);
  const [newProfileLicenseType, setNewProfileLicenseType] = useState<LicenseType>("professional-2");
  const [renameDraftById, setRenameDraftById] = useState<Record<string, string>>({});

  const latestYear = YEAR_OPTIONS[YEAR_OPTIONS.length - 1]?.year ?? 2025;
  const [selectedYear, setSelectedYear] = useState<number>(latestYear);
  const [selectedVariant, setSelectedVariant] = useState<ExamVariant>("integrated");
  const [optionalSelectedCodes, setOptionalSelectedCodes] = useState<string[]>(createInitialOptionalSelection);
  const [subjectPickMode, setSubjectPickMode] = useState<SubjectPickMode>("license-rule");
  const [questionSetMode, setQuestionSetMode] = useState<QuestionSetMode>("year-based");
  const [configStep, setConfigStep] = useState<ConfigStep>("setup");
  const [configError, setConfigError] = useState<string | null>(null);
  const [singleSubjectCode, setSingleSubjectCode] = useState<string>("11");

  const [submitConfirmOpen, setSubmitConfirmOpen] = useState(false);
  const [editingCorrectionKey, setEditingCorrectionKey] = useState<string | null>(null);
  const [correctionDraftByKey, setCorrectionDraftByKey] = useState<Record<string, ChoiceNumber[]>>({});

  const [notice, setNotice] = useState<string | null>(null);

  const configMode: ConfigMode = "year";

  const activeProfile = useMemo(
    () => state.profiles.find((profile) => profile.id === state.activeProfileId) ?? null,
    [state.activeProfileId, state.profiles]
  );

  const profileData = useMemo(
    () => getProfileData(state, activeProfile?.id ?? null),
    [state, activeProfile?.id]
  );

  const currentAttemptId = route.searchParams.get("attemptId");

  const currentAttempt = useMemo(() => {
    if (profileData.history.length === 0) {
      return null;
    }
    if (!currentAttemptId) {
      return profileData.history[0];
    }
    return profileData.history.find((item) => item.id === currentAttemptId) ?? null;
  }, [profileData.history, currentAttemptId]);

  const recentYearAttempt = useMemo(
    () => profileData.history.find((item) => item.mode === "year") ?? null,
    [profileData.history]
  );

  const currentAttemptQuestionByKey = useMemo(() => {
    const map = new Map<string, SessionQuestion>();
    if (!currentAttempt) {
      return map;
    }
    for (const question of currentAttempt.questions) {
      map.set(makeQuestionKey(question.ref), question);
    }
    return map;
  }, [currentAttempt]);

  const requiredCodes = activeProfile ? getRequiredSubjectCodes(activeProfile.licenseType) : [];
  const optionalMaxCount = activeProfile ? getOptionalMaxCount(activeProfile.licenseType) : 0;
  const singleSubjectCandidates = SUBJECTS.map((subject) => subject.code);
  const resolvedSubjectCodes = activeProfile
    ? subjectPickMode === "single-subject"
      ? singleSubjectCode
        ? [singleSubjectCode]
        : []
      : resolveSubjectCodes(activeProfile.licenseType, optionalSelectedCodes)
    : [];

  const isSelectionValid = activeProfile
    ? subjectPickMode === "single-subject"
      ? Boolean(singleSubjectCode)
      : isValidSelection(activeProfile.licenseType, optionalSelectedCodes)
    : false;

  const yearOption = YEAR_OPTIONS.find((item) => item.year === selectedYear) ?? null;
  const variantOptions = yearOption?.variants ?? [];

  useEffect(() => {
    saveAppState(state);
  }, [state]);

  useEffect(() => {
    if (!notice) {
      return;
    }
    const timer = window.setTimeout(() => setNotice(null), 2800);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!activeProfile && route.path !== "/") {
      navigate("/");
    }
  }, [activeProfile, route.path, navigate]);

  useEffect(() => {
    if (route.path !== "/config") {
      return;
    }
    if (!activeProfile) {
      return;
    }
    setOptionalSelectedCodes(createInitialOptionalSelection());
    setSubjectPickMode("license-rule");
    setQuestionSetMode("year-based");
    setConfigStep("setup");
    setConfigError(null);
    setSingleSubjectCode("11");
    const fallbackYear = YEAR_OPTIONS[YEAR_OPTIONS.length - 1]?.year ?? latestYear;
    setSelectedYear(fallbackYear);
  }, [route.path, activeProfile, latestYear]);

  useEffect(() => {
    if (variantOptions.length === 0) {
      setSelectedVariant("integrated");
      return;
    }
    if (!variantOptions.includes(selectedVariant)) {
      setSelectedVariant(variantOptions[0]);
    }
  }, [selectedVariant, variantOptions]);

  const withState = (updater: (prev: typeof state) => typeof state) => {
    setState((prev) => updater(prev));
  };

  const handleCreateProfile = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newProfileName.trim();
    if (!name) {
      setNotice("프로필 이름을 입력해 주세요.");
      return;
    }

    const now = new Date().toISOString();
    const profile: Profile = {
      id: createId("profile"),
      name,
      licenseType: newProfileLicenseType,
      createdAt: now,
      updatedAt: now,
    };

    withState((prev) => ({
      ...prev,
      profiles: [...prev.profiles, profile],
      activeProfileId: profile.id,
      profileDataById: {
        ...prev.profileDataById,
        [profile.id]: { activeSession: null, wrongNotes: [], history: [] },
      },
    }));

    setNewProfileName(createEmptyProfileName());
    navigate("/home");
  };

  const handleSelectProfile = (profileId: string) => {
    withState((prev) => ({ ...prev, activeProfileId: profileId }));
    navigate("/home");
  };

  const handleRenameProfile = (profileId: string) => {
    const nextName = (renameDraftById[profileId] ?? "").trim();
    if (!nextName) {
      setNotice("변경할 이름을 입력해 주세요.");
      return;
    }
    withState((prev) => ({
      ...prev,
      profiles: prev.profiles.map((profile) =>
        profile.id === profileId ? { ...profile, name: nextName, updatedAt: new Date().toISOString() } : profile
      ),
    }));
    setNotice("프로필 이름을 변경했습니다.");
  };

  const handleDeleteProfile = (profileId: string) => {
    const confirmed = window.confirm("프로필을 삭제하면 진행중 시험/오답노트/기록이 함께 삭제됩니다.");
    if (!confirmed) {
      return;
    }

    withState((prev) => {
      const nextProfiles = prev.profiles.filter((profile) => profile.id !== profileId);
      const nextProfileDataById = { ...prev.profileDataById };
      delete nextProfileDataById[profileId];

      const nextActiveProfileId =
        prev.activeProfileId === profileId ? (nextProfiles[0] ? nextProfiles[0].id : null) : prev.activeProfileId;

      return {
        ...prev,
        profiles: nextProfiles,
        activeProfileId: nextActiveProfileId,
        profileDataById: nextProfileDataById,
      };
    });

    if (activeProfile?.id === profileId) {
      navigate("/");
    }
  };

  const handleToggleOptionalSubject = (subjectCode: string) => {
    setConfigError(null);
    setOptionalSelectedCodes((prev) => {
      if (prev.includes(subjectCode)) {
        return prev.filter((code) => code !== subjectCode);
      }
      if (prev.length >= optionalMaxCount) {
        return prev;
      }
      return [...prev, subjectCode];
    });
  };

  const handleSelectSingleSubject = (subjectCode: string) => {
    setConfigError(null);
    setSingleSubjectCode(subjectCode);
  };

  const handleMoveToSubjectsStep = () => {
    if (questionSetMode === "year-based") {
      if (!selectedYear) {
        setConfigError("연도를 선택해 주세요.");
        return;
      }
      if (!variantOptions.includes(selectedVariant)) {
        setConfigError("시험 형식을 선택해 주세요.");
        return;
      }
    }

    setConfigError(null);
    setConfigStep("subjects");
  };

  const maybeResumeExistingSession = (): boolean => {
    if (!profileData.activeSession) {
      return false;
    }

    const resume = window.confirm(
      "진행 중 시험이 있습니다.\n확인: 이어풀기\n취소: 새 시험 시작(기존 진행분 폐기)"
    );
    if (resume) {
      navigate("/exam");
      return true;
    }
    return false;
  };

  const handleStartConfiguredSession = () => {
    if (!activeProfile) {
      return;
    }

    if (!isSelectionValid) {
      setConfigError("응시유형 규칙에 맞게 과목을 선택해 주세요.");
      return;
    }

    if (maybeResumeExistingSession()) {
      return;
    }

    let nextSession;

    if (questionSetMode === "all-random") {
      nextSession = createRandomMixedSession({
        profileId: activeProfile.id,
        licenseType: activeProfile.licenseType,
        subjectCodes: resolvedSubjectCodes,
      });
    } else {
      if (!selectedYear) {
        setConfigError("연도를 선택해 주세요.");
        return;
      }
      if (!variantOptions.includes(selectedVariant)) {
        setConfigError("시험 형식을 선택해 주세요.");
        return;
      }
      nextSession = createYearBasedSession({
        profileId: activeProfile.id,
        licenseType: activeProfile.licenseType,
        year: selectedYear,
        variant: selectedVariant,
        subjectCodes: resolvedSubjectCodes,
      });
    }

    setConfigError(null);

    withState((prev) =>
      withProfileData(prev, activeProfile.id, (profileState) => ({
        ...profileState,
        activeSession: nextSession,
      }))
    );

    navigate("/exam");
  };

  const handleStartRecentSession = () => {
    if (!activeProfile || !recentYearAttempt) {
      setNotice("최근 연도/과목 풀이 기록이 없습니다.");
      return;
    }

    if (maybeResumeExistingSession()) {
      return;
    }

    const subjectCodes = recentYearAttempt.subjectCodes;
    if (subjectCodes.length === 0) {
      setNotice("최근 기록의 과목 정보가 없어 시작할 수 없습니다.");
      return;
    }

    const nextSession =
      recentYearAttempt.year && recentYearAttempt.variant
        ? createYearBasedSession({
            profileId: activeProfile.id,
            licenseType: activeProfile.licenseType,
            year: recentYearAttempt.year,
            variant: recentYearAttempt.variant,
            subjectCodes,
          })
        : createRandomMixedSession({
            profileId: activeProfile.id,
            licenseType: activeProfile.licenseType,
            subjectCodes,
          });

    withState((prev) =>
      withProfileData(prev, activeProfile.id, (profileState) => ({
        ...profileState,
        activeSession: nextSession,
      }))
    );

    navigate("/exam");
  };

  const handleStartWrongNoteSession = (subjectCode: string | null) => {
    if (!activeProfile) {
      return;
    }

    const filtered = subjectCode
      ? profileData.wrongNotes.filter((item) => item.subjectCode === subjectCode)
      : profileData.wrongNotes;

    if (filtered.length === 0) {
      setNotice("해당 조건의 오답 문항이 없습니다.");
      return;
    }

    if (maybeResumeExistingSession()) {
      return;
    }

    const nextSession = createWrongNoteSession({
      profileId: activeProfile.id,
      licenseType: activeProfile.licenseType,
      wrongNotes: profileData.wrongNotes,
      subjectCode,
    });

    withState((prev) =>
      withProfileData(prev, activeProfile.id, (profileState) => ({
        ...profileState,
        activeSession: nextSession,
      }))
    );

    navigate("/exam");
  };

  const handleUpdateAnswer = (question: SessionQuestion, nextValues: ChoiceNumber[]) => {
    if (!activeProfile || !profileData.activeSession) {
      return;
    }

    withState((prev) =>
      withProfileData(prev, activeProfile.id, (profileState) => {
        if (!profileState.activeSession) {
          return profileState;
        }
        return {
          ...profileState,
          activeSession: ensureSessionAnswer(profileState.activeSession, question.ref, nextValues),
        };
      })
    );
  };

  const handleRequestSubmit = () => {
    if (!profileData.activeSession) {
      return;
    }
    setSubmitConfirmOpen(true);
  };

  const handleConfirmSubmit = () => {
    if (!activeProfile || !profileData.activeSession) {
      return;
    }

    const attempt = createAttemptFromSession(profileData.activeSession, state.correctionsByQuestionKey);

    withState((prev) =>
      withProfileData(prev, activeProfile.id, (profileState) => {
        return {
          ...profileState,
          activeSession: null,
          history: [attempt, ...profileState.history],
          wrongNotes: updateWrongNotesOnSubmit({ current: profileState.wrongNotes, attempt }),
        };
      })
    );

    setSubmitConfirmOpen(false);
    navigate("/result", { attemptId: attempt.id });
  };

  const handleCancelSubmit = () => {
    setSubmitConfirmOpen(false);
  };

  const handleRegradeAttempt = () => {
    if (!activeProfile || !currentAttempt) {
      return;
    }

    withState((prev) =>
      withProfileData(prev, activeProfile.id, (profileState) => ({
        ...profileState,
        history: profileState.history.map((item) =>
          item.id === currentAttempt.id ? regradeAttempt(item, prev.correctionsByQuestionKey) : item
        ),
      }))
    );

    setNotice("현재 결과를 최신 정답 보정 기준으로 재채점했습니다.");
  };

  const openCorrectionEditor = (result: QuestionGradeResult) => {
    if (!result.isAllCorrectSpecial) {
      return;
    }
    const existing = state.correctionsByQuestionKey[result.questionKey]?.answer;
    setCorrectionDraftByKey((prev) => ({
      ...prev,
      [result.questionKey]: existing ? [...existing] : [...result.correctAnswer],
    }));
    setEditingCorrectionKey(result.questionKey);
  };

  const toggleCorrectionChoice = (questionKey: string, choice: ChoiceNumber) => {
    setCorrectionDraftByKey((prev) => {
      const base = prev[questionKey] ?? [];
      const next = base.includes(choice) ? base.filter((item) => item !== choice) : [...base, choice];
      return {
        ...prev,
        [questionKey]: next.sort((a, b) => a - b),
      };
    });
  };

  const saveCorrection = (result: QuestionGradeResult) => {
    if (!result.isAllCorrectSpecial) {
      return;
    }

    const questionKey = result.questionKey;
    const nextAnswer = correctionDraftByKey[questionKey] ?? [];
    if (nextAnswer.length === 0) {
      setNotice("보정 정답은 최소 1개를 선택해 주세요.");
      return;
    }

    withState((prev) => ({
      ...prev,
      correctionsByQuestionKey: {
        ...prev.correctionsByQuestionKey,
        [questionKey]: {
          questionKey,
          answer: nextAnswer,
          updatedAt: new Date().toISOString(),
        },
      },
    }));

    setEditingCorrectionKey(null);
    setNotice("정답 보정값을 저장했습니다.");
  };

  const clearCorrection = (result: QuestionGradeResult) => {
    if (!result.isAllCorrectSpecial) {
      return;
    }

    const questionKey = result.questionKey;
    withState((prev) => {
      const nextCorrections = { ...prev.correctionsByQuestionKey };
      delete nextCorrections[questionKey];
      return {
        ...prev,
        correctionsByQuestionKey: nextCorrections,
      };
    });
    setEditingCorrectionKey(null);
    setNotice("정답 보정을 제거했습니다.");
  };

  const handleResetProfileData = () => {
    if (!activeProfile) {
      return;
    }
    const confirmed = window.confirm("현재 프로필의 진행중 시험/오답노트/기록을 모두 초기화합니다.");
    if (!confirmed) {
      return;
    }

    withState((prev) =>
      withProfileData(prev, activeProfile.id, () => ({
        activeSession: null,
        wrongNotes: [],
        history: [],
      }))
    );

    setNotice("현재 프로필 데이터를 초기화했습니다.");
  };

  const handleExportData = () => {
    const payload = toExportPayload(state);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `life-sports-backup-${Date.now()}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const handleImportData = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    try {
      const text = await file.text();
      const parsed = parseImportPayloadText(text);
      withState((prev) => mergeImportedState(prev, parsed));
      setNotice("데이터 가져오기를 완료했습니다.");
    } catch {
      setNotice("가져오기 파일 형식이 올바르지 않습니다.");
    } finally {
      event.target.value = "";
    }
  };

  const wrongNoteCountBySubject = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of profileData.wrongNotes) {
      map.set(item.subjectCode, (map.get(item.subjectCode) ?? 0) + 1);
    }
    return map;
  }, [profileData.wrongNotes]);

  const renderEntryPage = () => (
    <section className="panel panel-wide">
      <h1>스포츠지도사 문제풀이</h1>
      <p className="muted">프로필을 선택하거나 새로 생성해 시작하세요.</p>

      <div className="section">
        <h2>프로필 생성</h2>
        <form className="form-grid" onSubmit={handleCreateProfile}>
          <input
            type="text"
            placeholder="이름"
            value={newProfileName}
            onChange={(event) => setNewProfileName(event.target.value)}
          />
          <select
            value={newProfileLicenseType}
            onChange={(event) => setNewProfileLicenseType(event.target.value as LicenseType)}
          >
            {LICENSE_META_LIST.map((meta) => (
              <option key={meta.type} value={meta.type}>
                {meta.label}
              </option>
            ))}
          </select>
          <button type="submit">프로필 생성</button>
        </form>
      </div>

      <div className="section">
        <h2>프로필 목록</h2>
        {state.profiles.length === 0 && <p className="muted">등록된 프로필이 없습니다.</p>}
        {state.profiles.map((profile) => (
          <article key={profile.id} className="row-card">
            <div>
              <strong>{profile.name}</strong>
              <p className="muted">{LICENSE_LABEL_BY_TYPE[profile.licenseType]}</p>
            </div>
            <div className="row-actions">
              <button type="button" onClick={() => handleSelectProfile(profile.id)}>
                선택
              </button>
              <input
                type="text"
                placeholder="새 이름"
                value={renameDraftById[profile.id] ?? ""}
                onChange={(event) =>
                  setRenameDraftById((prev) => ({ ...prev, [profile.id]: event.target.value }))
                }
              />
              <button type="button" onClick={() => handleRenameProfile(profile.id)}>
                이름변경
              </button>
              <button type="button" className="danger" onClick={() => handleDeleteProfile(profile.id)}>
                삭제
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );

  const renderHomePage = () => {
    if (!activeProfile) {
      return null;
    }

    return (
      <section className="panel panel-wide">
        <header className="section-row">
          <div>
            <h1>{activeProfile.name}</h1>
            <p className="muted">{LICENSE_LABEL_BY_TYPE[activeProfile.licenseType]}</p>
            <p className="accent-note">{getFocusMessage()}</p>
          </div>
          <button type="button" onClick={() => navigate("/")}>
            프로필 변경
          </button>
        </header>

        {profileData.activeSession && (
          <article className="alert-card">
            <strong>진행 중 시험이 있습니다.</strong>
            <p>{profileData.activeSession.title}</p>
            <button type="button" onClick={() => navigate("/exam")}>
              이어풀기
            </button>
          </article>
        )}

        {recentYearAttempt && (
          <article className="alert-card quick-start-card">
            <strong>최근 설정으로 바로 시작</strong>
            <p>{recentYearAttempt.title}</p>
            <button type="button" onClick={handleStartRecentSession}>
              최근 설정 시작
            </button>
          </article>
        )}

        <div className="menu-grid">
          <button type="button" onClick={() => navigate("/config")}>
            연도/과목 풀이
          </button>
          <button type="button" onClick={() => navigate("/wrong-note")}>
            오답노트
          </button>
          <button type="button" onClick={() => navigate("/history")}>
            기록
          </button>
          <button type="button" onClick={() => navigate("/settings")}>
            설정/데이터
          </button>
        </div>
      </section>
    );
  };

  const renderConfigPage = () => {
    if (!activeProfile) {
      return null;
    }

    return (
      <section className="panel panel-wide">
        <header className="section-row">
          <div>
            <h1>{MODE_LABEL[configMode]}</h1>
            <p className="muted">응시유형 규칙에 맞춰 과목을 선택하세요.</p>
          </div>
          <button type="button" onClick={() => navigate("/home")}>
            홈
          </button>
        </header>

        <details className="help-box">
          <summary>처음 사용 안내</summary>
          <p className="muted">1단계에서 문항 구성을 정한 뒤 2단계에서 과목을 선택하면 바로 시작할 수 있습니다.</p>
        </details>

        <div className="section">
          <div className="section-row">
            <h2>1단계 · 문항 구성</h2>
            {configStep === "subjects" && (
              <button type="button" onClick={() => setConfigStep("setup")}>
                이전 단계로
              </button>
            )}
          </div>

          <div className="row-inline">
            <label className={`choice-item ${questionSetMode === "year-based" ? "checked" : ""}`}>
              <input
                type="radio"
                name="question-set-mode"
                checked={questionSetMode === "year-based"}
                onChange={() => {
                  setQuestionSetMode("year-based");
                  setConfigError(null);
                  setConfigStep("setup");
                }}
              />
              <span>연도 그대로</span>
            </label>
            <label className={`choice-item ${questionSetMode === "all-random" ? "checked" : ""}`}>
              <input
                type="radio"
                name="question-set-mode"
                checked={questionSetMode === "all-random"}
                onChange={() => {
                  setQuestionSetMode("all-random");
                  setConfigError(null);
                  setConfigStep("setup");
                }}
              />
              <span>전체 섞기</span>
            </label>
          </div>
          <p className="muted">
            {questionSetMode === "year-based"
              ? "선택한 연도/형의 원문 순서로 출제합니다."
              : "선택 과목별로 전체 연도 문항에서 20문항씩 무작위 출제합니다."}
          </p>

          {questionSetMode === "year-based" && (
            <div className="row-inline">
              <select
                value={selectedYear}
                onChange={(event) => {
                  setSelectedYear(Number(event.target.value));
                  setConfigError(null);
                }}
              >
                {YEAR_OPTIONS.map((item) => (
                  <option key={item.year} value={item.year}>
                    {item.year}
                  </option>
                ))}
              </select>
              {variantOptions.length > 1 ? (
                <select
                  value={selectedVariant}
                  onChange={(event) => {
                    setSelectedVariant(event.target.value as ExamVariant);
                    setConfigError(null);
                  }}
                >
                  {variantOptions.map((variant) => (
                    <option key={variant} value={variant}>
                      {EXAM_VARIANT_LABEL[variant]}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="chip">{EXAM_VARIANT_LABEL[variantOptions[0] ?? "integrated"]}</div>
              )}
            </div>
          )}

          {configStep === "setup" && (
            <div className="section-row">
              <button type="button" onClick={() => navigate("/home")}>
                취소
              </button>
              <button type="button" onClick={handleMoveToSubjectsStep}>
                다음: 과목 선택
              </button>
            </div>
          )}
          {configStep === "setup" && configError && (
            <p className="inline-error" role="alert">
              {configError}
            </p>
          )}
        </div>

        {configStep === "subjects" && (
          <div className="section">
            <h2>2단계 · 과목 선택</h2>
            <div className="row-inline">
              <label className={`choice-item ${subjectPickMode === "license-rule" ? "checked" : ""}`}>
                <input
                  type="radio"
                  name="subject-pick-mode"
                  checked={subjectPickMode === "license-rule"}
                  onChange={() => {
                    setSubjectPickMode("license-rule");
                    setConfigError(null);
                  }}
                />
                <span>응시유형 규칙</span>
              </label>
              <label className={`choice-item ${subjectPickMode === "single-subject" ? "checked" : ""}`}>
                <input
                  type="radio"
                  name="subject-pick-mode"
                  checked={subjectPickMode === "single-subject"}
                  onChange={() => {
                    setSubjectPickMode("single-subject");
                    setConfigError(null);
                  }}
                />
                <span>단일 과목</span>
              </label>
            </div>

            {subjectPickMode === "license-rule" ? (
              <>
                <p className="muted">필수과목은 자동 포함됩니다.</p>
                <div className="subject-grid">
                  {SUBJECTS.map((subject) => {
                    const isRequired = requiredCodes.includes(subject.code);
                    const isOptional = OPTIONAL_SUBJECT_CODES.includes(subject.code);
                    const checked = isRequired || optionalSelectedCodes.includes(subject.code);
                    const disabled = isRequired || !isOptional;

                    return (
                      <label key={subject.code} className={`subject-item ${checked ? "checked" : ""}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          onChange={() => handleToggleOptionalSubject(subject.code)}
                        />
                        <span>{subject.name}</span>
                        {isRequired && <em>필수</em>}
                      </label>
                    );
                  })}
                </div>
                <p className="muted">
                  선택과목 선택 수: {optionalSelectedCodes.length}/{optionalMaxCount}
                </p>
              </>
            ) : (
              <>
                <p className="muted">단일 과목 모드는 1과목만 선택해 바로 시작합니다.</p>
                <div className="subject-grid">
                  {SUBJECTS.filter((subject) => singleSubjectCandidates.includes(subject.code)).map((subject) => {
                    const checked = singleSubjectCode === subject.code;
                    return (
                      <label key={subject.code} className={`subject-item ${checked ? "checked" : ""}`}>
                        <input
                          type="radio"
                          name="single-subject-code"
                          checked={checked}
                          onChange={() => handleSelectSingleSubject(subject.code)}
                        />
                        <span>{subject.name}</span>
                      </label>
                    );
                  })}
                </div>
              </>
            )}
            <p className="muted">최종 과목: {getSubjectListText(resolvedSubjectCodes)}</p>
            {configError && (
              <p className="inline-error" role="alert">
                {configError}
              </p>
            )}
            <div className="section-row">
              <button type="button" onClick={() => setConfigStep("setup")}>
                이전
              </button>
              <button type="button" onClick={handleStartConfiguredSession} disabled={!isSelectionValid}>
                시작
              </button>
            </div>
          </div>
        )}
      </section>
    );
  };

  const renderExamPage = () => {
    if (!activeProfile) {
      return null;
    }

    if (!profileData.activeSession) {
      return (
        <section className="panel">
          <h1>진행 중 시험이 없습니다.</h1>
          <p className="muted">홈에서 시험을 시작해 주세요.</p>
          <div className="section-row">
            <button type="button" onClick={() => navigate("/home")}>
              홈
            </button>
          </div>
        </section>
      );
    }

    const session = profileData.activeSession;
    const unansweredCount = getUnansweredCount(session);
    const answeredCount = Math.max(0, session.questions.length - unansweredCount);
    const progressPercent =
      session.questions.length === 0 ? 0 : Math.round((answeredCount / session.questions.length) * 100);

    return (
      <section className="panel panel-wide">
        <header className="section-row">
          <div>
            <h1>{session.title}</h1>
            <p className="muted">
              총 {session.questions.length}문항 · 미응답 {unansweredCount}문항
            </p>
            <div className="progress-wrap" aria-label="풀이 진행률">
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${progressPercent}%` }} />
              </div>
              <span className="progress-text">
                진행률 {progressPercent}% ({answeredCount}/{session.questions.length})
              </span>
            </div>
          </div>
          <button type="button" className="submit-top-btn" onClick={handleRequestSubmit}>
            제출
          </button>
        </header>

        <div className="question-list">
          {session.questions.map((question, index) => {
            const questionKey = makeQuestionKey(question.ref);
            const selected = session.answers[questionKey] ?? [];
            const kind = getQuestionAnswerKind(question);

            return (
              <article key={questionKey} className="question-card">
                <header className="question-header">
                  <strong>
                    {index + 1}. {getSubjectLabel(question.ref.subjectCode)} ({question.ref.questionId})
                  </strong>
                </header>

                <div className="asset-list">
                  {question.assets
                    .slice()
                    .sort((a, b) => a.order - b.order)
                    .map((asset) => (
                      <img
                        key={asset.id}
                        src={resolveAssetPath(asset.path)}
                        alt={buildAssetAltText({
                          subjectCode: question.ref.subjectCode,
                          questionNumber: question.number,
                          questionId: question.ref.questionId,
                          assetOrder: asset.order,
                        })}
                        loading="lazy"
                      />
                    ))}
                </div>

                <div className="choice-row">
                  {[1, 2, 3, 4].map((choice) => {
                    const choiceValue = choice as ChoiceNumber;
                    const checked = selected.includes(choiceValue);

                    if (kind === "single") {
                      return (
                        <label key={choice} className={`choice-item ${checked ? "checked" : ""}`}>
                          <input
                            type="radio"
                            name={questionKey}
                            checked={checked}
                            onChange={() => handleUpdateAnswer(question, [choiceValue])}
                          />
                          <span>{choice}번</span>
                        </label>
                      );
                    }

                    return (
                      <label key={choice} className={`choice-item ${checked ? "checked" : ""}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const next = checked
                              ? selected.filter((item) => item !== choiceValue)
                              : [...selected, choiceValue];
                            handleUpdateAnswer(question, next);
                          }}
                        />
                        <span>{choice}번</span>
                      </label>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>

        <div className="submit-dock">
          <p className="muted">미응답 {unansweredCount}문항</p>
          <button type="button" onClick={handleRequestSubmit}>
            제출
          </button>
        </div>

        {submitConfirmOpen && (
          <div className="modal-backdrop">
            <div className="modal-panel">
              <h2>제출 확인</h2>
              <p>미응답 문항 {unansweredCount}개가 있습니다. 그대로 제출할까요?</p>
              <div className="section-row">
                <button type="button" onClick={handleCancelSubmit}>
                  돌아가서 수정
                </button>
                <button type="button" onClick={handleConfirmSubmit}>
                  제출
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    );
  };

  const renderResultPage = () => {
    if (!activeProfile) {
      return null;
    }

    if (!currentAttempt) {
      return (
        <section className="panel">
          <h1>결과</h1>
          <p className="muted">표시할 결과가 없습니다.</p>
          <button type="button" onClick={() => navigate("/home")}>
            홈
          </button>
        </section>
      );
    }

    return (
      <section className="panel panel-wide">
        <header className="section-row">
          <div>
            <h1>결과</h1>
            <p className="muted">{currentAttempt.title}</p>
            <p className="muted">제출: {formatDateTime(currentAttempt.submittedAt)}</p>
          </div>
          <div className="row-actions">
            <button type="button" onClick={handleRegradeAttempt}>
              재채점
            </button>
            <button type="button" onClick={() => navigate("/home")}>
              홈
            </button>
          </div>
        </header>

        <div className="stat-grid">
          <article className="stat-card stat-card-main">
            <h2>전체</h2>
            <p>
              정답 {currentAttempt.gradeSummary.correctCount} · 오답 {currentAttempt.gradeSummary.wrongCount}
            </p>
            <p>
              채점문항 {currentAttempt.gradeSummary.totalCounted} · 정답률 {currentAttempt.gradeSummary.accuracy}%
            </p>
            <p className="accent-note">{getResultTone(currentAttempt.gradeSummary.accuracy)}</p>
          </article>

          {currentAttempt.gradeSummary.subjectSummaries.map((summary) => (
            <article key={summary.subjectCode} className="stat-card">
              <h2>{getSubjectLabel(summary.subjectCode)}</h2>
              <p>
                정답 {summary.correctCount} · 오답 {summary.wrongCount}
              </p>
              <p>
                채점문항 {summary.totalCounted} · 정답률 {summary.accuracy}%
              </p>
            </article>
          ))}
        </div>

        <div className="question-list">
          {currentAttempt.questionResults.map((result, index) => {
            const question = currentAttemptQuestionByKey.get(result.questionKey);
            const correction = state.correctionsByQuestionKey[result.questionKey];
            const draft = correctionDraftByKey[result.questionKey] ?? correction?.answer ?? result.correctAnswer;

            return (
              <article key={result.questionKey} className="question-card">
                <header className="question-header">
                  <strong>
                    {index + 1}. {getSubjectLabel(result.ref.subjectCode)} ({result.ref.questionId})
                  </strong>
                  <div className="row-actions">
                    {result.status === "correct" && <span className="badge success">정답</span>}
                    {result.status === "wrong" && <span className="badge danger">오답</span>}
                    {result.status === "excluded" && <span className="badge neutral">채점 제외</span>}
                    {result.isAllCorrectSpecial && <span className="badge neutral">답 1,2,3,4 문항</span>}
                    {result.correctionApplied && <span className="badge info">보정 적용</span>}
                  </div>
                </header>

                {question && (
                  <div className="asset-list">
                    {question.assets
                    .slice()
                    .sort((a, b) => a.order - b.order)
                    .map((asset) => (
                        <img
                          key={asset.id}
                          src={resolveAssetPath(asset.path)}
                          alt={buildAssetAltText({
                            subjectCode: result.ref.subjectCode,
                            questionNumber: question.number,
                            questionId: result.ref.questionId,
                            assetOrder: asset.order,
                          })}
                          loading="lazy"
                        />
                    ))}
                  </div>
                )}

                <p>
                  내 답: <strong>{formatChoices(result.selected)}</strong>
                </p>
                <p>
                  정답: <strong>{formatChoices(result.correctAnswer)}</strong>
                </p>

                {result.isAllCorrectSpecial && editingCorrectionKey === result.questionKey ? (
                  <div className="correction-box">
                    <p className="muted">정답 보정(연도/형/문항 단위, 전체 프로필 공통 적용)</p>
                    <div className="choice-row">
                      {[1, 2, 3, 4].map((choice) => {
                        const choiceValue = choice as ChoiceNumber;
                        const checked = draft.includes(choiceValue);
                        return (
                          <label key={choice} className={`choice-item ${checked ? "checked" : ""}`}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleCorrectionChoice(result.questionKey, choiceValue)}
                            />
                            <span>{choice}번</span>
                          </label>
                        );
                      })}
                    </div>
                    <div className="section-row">
                      <button type="button" onClick={() => saveCorrection(result)}>
                        보정 저장
                      </button>
                      <button type="button" onClick={() => clearCorrection(result)}>
                        보정 제거
                      </button>
                      <button type="button" onClick={() => setEditingCorrectionKey(null)}>
                        닫기
                      </button>
                    </div>
                  </div>
                ) : result.isAllCorrectSpecial ? (
                  <button type="button" onClick={() => openCorrectionEditor(result)}>
                    정답 보정
                  </button>
                ) : null}
              </article>
            );
          })}
        </div>
      </section>
    );
  };

  const renderWrongNotePage = () => {
    if (!activeProfile) {
      return null;
    }

    return (
      <section className="panel panel-wide">
        <header className="section-row">
          <div>
            <h1>오답노트</h1>
            <p className="muted">오답 문항은 문항 단위로 누적 관리됩니다.</p>
          </div>
          <button type="button" onClick={() => navigate("/home")}>
            홈
          </button>
        </header>

        <p>
          전체 오답 문항: <strong>{profileData.wrongNotes.length}</strong>
        </p>

        <div className="section-row">
          <button
            type="button"
            onClick={() => handleStartWrongNoteSession(null)}
            disabled={profileData.wrongNotes.length === 0}
          >
            전체 다시풀기
          </button>
        </div>

        <div className="stat-grid">
          {SUBJECTS.map((subject) => {
            const count = wrongNoteCountBySubject.get(subject.code) ?? 0;
            return (
              <article key={subject.code} className="stat-card">
                <h2>{subject.name}</h2>
                <p>오답 {count}문항</p>
                <button type="button" onClick={() => handleStartWrongNoteSession(subject.code)} disabled={count === 0}>
                  과목 다시풀기
                </button>
              </article>
            );
          })}
        </div>
      </section>
    );
  };

  const renderHistoryPage = () => {
    if (!activeProfile) {
      return null;
    }

    return (
      <section className="panel panel-wide">
        <header className="section-row">
          <div>
            <h1>기록</h1>
            <p className="muted">총 {profileData.history.length}회</p>
          </div>
          <button type="button" onClick={() => navigate("/home")}>
            홈
          </button>
        </header>

        {profileData.history.length === 0 && <p className="muted">아직 제출 기록이 없습니다.</p>}

        {profileData.history.map((attempt) => (
          <article key={attempt.id} className="row-card">
            <div>
              <strong>{attempt.title}</strong>
              <p className="muted">{formatDateTime(attempt.submittedAt)}</p>
              <p className="muted">
                정답 {attempt.gradeSummary.correctCount} / {attempt.gradeSummary.totalCounted} ({attempt.gradeSummary.accuracy}%)
              </p>
              <p className="muted">과목: {getSubjectListText(attempt.subjectCodes)}</p>
              <p className="muted">시험: {formatExamLabel(attempt.year, attempt.variant)}</p>
            </div>
            <div className="row-actions">
              <button type="button" onClick={() => navigate("/result", { attemptId: attempt.id })}>
                결과 보기
              </button>
            </div>
          </article>
        ))}
      </section>
    );
  };

  const renderSettingsPage = () => {
    if (!activeProfile) {
      return null;
    }

    return (
      <section className="panel panel-wide">
        <header className="section-row">
          <div>
            <h1>설정/데이터</h1>
            <p className="muted">프로필 초기화 및 백업 파일 관리</p>
          </div>
          <button type="button" onClick={() => navigate("/home")}>
            홈
          </button>
        </header>

        <div className="section">
          <h2>프로필 데이터 초기화</h2>
          <p className="muted">
            현재 프로필({activeProfile.name})의 진행중 시험, 오답노트, 기록을 초기화합니다.
          </p>
          <button type="button" className="danger" onClick={handleResetProfileData}>
            프로필 전체 초기화
          </button>
        </div>

        <div className="section">
          <h2>데이터 내보내기/가져오기</h2>
          <div className="section-row">
            <button type="button" onClick={handleExportData}>
              JSON 내보내기
            </button>
            <label className="file-input-label">
              JSON 가져오기
              <input type="file" accept="application/json" onChange={handleImportData} />
            </label>
          </div>
        </div>
      </section>
    );
  };

  let content: JSX.Element | null = null;

  switch (route.path) {
    case "/":
      content = renderEntryPage();
      break;
    case "/home":
      content = renderHomePage();
      break;
    case "/config":
      content = renderConfigPage();
      break;
    case "/exam":
      content = renderExamPage();
      break;
    case "/result":
      content = renderResultPage();
      break;
    case "/wrong-note":
      content = renderWrongNotePage();
      break;
    case "/history":
      content = renderHistoryPage();
      break;
    case "/settings":
      content = renderSettingsPage();
      break;
    default:
      content = renderEntryPage();
      break;
  }

  return (
    <main className="app-root">
      {notice && (
        <div className="toast" role="status" aria-live="polite">
          {notice}
        </div>
      )}
      {content}
    </main>
  );
}
