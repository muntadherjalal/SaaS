import { Locale } from '../ui/i18n';
import { AccentPreset } from '../ui/theme';

export type HrLocale = Locale;
export type HrAccent = AccentPreset;

export interface HrCompany {
  id: string;
  displayName: string;
  preferredLocale: HrLocale;
  accent: HrAccent;
  version: number;
}

export interface HrCompanyUpdateInput {
  displayName: string;
  preferredLocale: HrLocale;
  accent: HrAccent;
  version: number;
}

export interface HrBranch {
  id: string;
  name: string;
  version: number;
}

export interface HrDepartment {
  id: string;
  name: string;
  version: number;
}

export interface HrNamedCreateInput {
  id: string;
  name: string;
}

export interface HrNamedUpdateInput {
  name: string;
  version: number;
}

/**
 * Employee DTO projected by /api/v1/hr/employees endpoints.
 * Pay policy and pay rate are intentionally omitted from HR list/detail DTOs.
 */
export interface HrEmployee {
  id: string;
  displayName: string;
  branchId: string;
  departmentId: string | null;
  jobTitle: string | null;
  version: number;
}

export interface HrEmployeeUpdateInput {
  displayName: string;
  departmentId: string | null;
  jobTitle: string | null;
  version: number;
}

export interface HrListResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface HrListQuery {
  page?: number;
  pageSize?: number;
  q?: string;
}

export interface HrEmployeeListQuery extends HrListQuery {
  branchId?: string;
  departmentId?: string;
}

export type TextValidationFailure = 'required' | 'control_chars' | 'max_length';

export type TextValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: TextValidationFailure };

export const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export const LOOKUP_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

// Rejects C0 (00-1F), C1 (7F-9F), and bidirectional override/isolate/embedding controls.
const DISALLOWED_CONTROL_OR_BIDI_REGEX =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/;

export const MAX_TEXT_CODE_POINTS = 120;
export const MAX_HR_PAGE = 10_000;
export const MAX_HR_PAGE_SIZE = 100;
export const DEFAULT_HR_PAGE_SIZE = 25;

export function isValidUuidV4(value: string): boolean {
  return UUID_V4_REGEX.test(value);
}

export function isValidLookupId(value: string): boolean {
  return value !== 'me' && LOOKUP_ID_REGEX.test(value);
}

export function hasControlOrBidiChars(value: string): boolean {
  return DISALLOWED_CONTROL_OR_BIDI_REGEX.test(value);
}

export function countCodePoints(value: string): number {
  return [...value].length;
}

export function validateRequiredText(raw: string): TextValidationResult<string> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, reason: 'required' };
  }
  if (hasControlOrBidiChars(trimmed)) {
    return { ok: false, reason: 'control_chars' };
  }
  if (countCodePoints(trimmed) > MAX_TEXT_CODE_POINTS) {
    return { ok: false, reason: 'max_length' };
  }
  return { ok: true, value: trimmed };
}

export function validateOptionalJobTitle(raw: string): TextValidationResult<string | null> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  if (hasControlOrBidiChars(trimmed)) {
    return { ok: false, reason: 'control_chars' };
  }
  if (countCodePoints(trimmed) > MAX_TEXT_CODE_POINTS) {
    return { ok: false, reason: 'max_length' };
  }
  return { ok: true, value: trimmed };
}

/**
 * Generates a secure lowercase UUIDv4 using the platform Web Crypto API.
 * Throws explicitly when crypto.randomUUID is unavailable (no weak fallback).
 */
export function generateSecureUuidV4(): string {
  const randomUuidFn = globalThis.crypto?.randomUUID;
  if (typeof randomUuidFn !== 'function') {
    throw new Error('SECURE_UUID_UNAVAILABLE');
  }
  const id = randomUuidFn.call(globalThis.crypto).toLowerCase();
  if (!isValidUuidV4(id)) {
    throw new Error('SECURE_UUID_UNAVAILABLE');
  }
  return id;
}
