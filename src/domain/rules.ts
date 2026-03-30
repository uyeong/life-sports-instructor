import {
  LICENSE_META_LIST,
  OPTIONAL_SUBJECT_CODES,
  REQUIRED_SUBJECT_CODES,
  SUBJECTS,
} from "../constants/domain";
import type { LicenseType } from "../types/app";

export function getLicenseRule(licenseType: LicenseType) {
  return LICENSE_META_LIST.find((item) => item.type === licenseType)?.rule;
}

export function getRequiredSubjectCodes(licenseType: LicenseType): string[] {
  return getLicenseRule(licenseType)?.requiredSubjectCodes ?? [];
}

export function getOptionalMaxCount(licenseType: LicenseType): number {
  return getLicenseRule(licenseType)?.optionalSelectCount ?? 0;
}

export function resolveSubjectCodes(licenseType: LicenseType, optionalSelectedCodes: string[]): string[] {
  const required = getRequiredSubjectCodes(licenseType);
  const optionalCount = getOptionalMaxCount(licenseType);

  const optionalFiltered = optionalSelectedCodes.filter((code) => OPTIONAL_SUBJECT_CODES.includes(code));
  const optionalUnique = [...new Set(optionalFiltered)].slice(0, optionalCount);

  const allCodes = [...required, ...optionalUnique];
  return SUBJECTS.filter((subject) => allCodes.includes(subject.code)).map((subject) => subject.code);
}

export function isValidSelection(licenseType: LicenseType, optionalSelectedCodes: string[]): boolean {
  const required = getRequiredSubjectCodes(licenseType);
  const optionalCount = getOptionalMaxCount(licenseType);
  const optionalUnique = [...new Set(optionalSelectedCodes)].filter((code) => OPTIONAL_SUBJECT_CODES.includes(code));
  return optionalUnique.length === optionalCount && required.every((code) => REQUIRED_SUBJECT_CODES.includes(code));
}

export function createInitialOptionalSelection(): string[] {
  return [];
}
