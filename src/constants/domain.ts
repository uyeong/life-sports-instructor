import type { ExamVariant, LicenseType } from "../types/app";

export interface SubjectMeta {
  code: string;
  name: string;
  category: "optional" | "required";
}

export interface LicenseRule {
  optionalSelectCount: number;
  requiredSubjectCodes: string[];
}

export interface LicenseMeta {
  type: LicenseType;
  label: string;
  rule: LicenseRule;
}

export const OPTIONAL_SUBJECT_CODES = ["11", "22", "33", "44", "55", "66", "77"];
export const REQUIRED_SUBJECT_CODES = ["01", "02", "03"];

export const SUBJECTS: SubjectMeta[] = [
  { code: "11", name: "스포츠사회학", category: "optional" },
  { code: "22", name: "스포츠교육학", category: "optional" },
  { code: "33", name: "스포츠심리학", category: "optional" },
  { code: "44", name: "한국체육사", category: "optional" },
  { code: "55", name: "운동생리학", category: "optional" },
  { code: "66", name: "운동역학", category: "optional" },
  { code: "77", name: "스포츠윤리", category: "optional" },
  { code: "01", name: "특수체육론", category: "required" },
  { code: "02", name: "유아체육론", category: "required" },
  { code: "03", name: "노인체육론", category: "required" },
];

export const SUBJECT_NAME_BY_CODE = SUBJECTS.reduce<Record<string, string>>((acc, subject) => {
  acc[subject.code] = subject.name;
  return acc;
}, {});

export const LICENSE_META_LIST: LicenseMeta[] = [
  {
    type: "professional-2",
    label: "2급 전문",
    rule: { optionalSelectCount: 5, requiredSubjectCodes: [] },
  },
  {
    type: "life-2",
    label: "2급 생활",
    rule: { optionalSelectCount: 5, requiredSubjectCodes: [] },
  },
  {
    type: "disabled-2",
    label: "2급 장애인",
    rule: { optionalSelectCount: 4, requiredSubjectCodes: ["01"] },
  },
  {
    type: "youth",
    label: "유소년",
    rule: { optionalSelectCount: 4, requiredSubjectCodes: ["02"] },
  },
  {
    type: "senior",
    label: "노인",
    rule: { optionalSelectCount: 4, requiredSubjectCodes: ["03"] },
  },
];

export const LICENSE_LABEL_BY_TYPE = LICENSE_META_LIST.reduce<Record<string, string>>((acc, meta) => {
  acc[meta.type] = meta.label;
  return acc;
}, {});

export const EXAM_VARIANT_LABEL: Record<ExamVariant, string> = {
  a: "A형",
  b: "B형",
  integrated: "통합",
};
