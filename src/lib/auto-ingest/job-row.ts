/**
 * DB 응답 읽기 — 작업 행(snake_case) → AutoIngestJob, 카드·상태 바뀜·정리 수. 모양이 틀리면 null(던지지 않는다).
 */
import {
  AUTO_INGEST_CANCEL_REASONS, AUTO_INGEST_REASONS, AUTO_INGEST_STATES, DRAFT_LIMITS,
  type AutoIngestCancelReason, type AutoIngestJob, type AutoIngestReason, type AutoIngestState, type AutoIngestWarning, type JobIdentity,
  type JobTransition, type ReadyCard, type SimilarTitleSuspect, type SweepCounts,
} from './types';
import { parseDraft, warningOk } from './draft-schema';
import { isRecord, numIn } from './json-guards';

/** 상태 글자인가 */
export function isAutoIngestState(v: unknown): v is AutoIngestState {
  return typeof v === 'string' && (AUTO_INGEST_STATES as readonly string[]).includes(v);
}

/** 사유 코드인가 */
export function isAutoIngestReason(v: unknown): v is AutoIngestReason {
  return typeof v === 'string' && (AUTO_INGEST_REASONS as readonly string[]).includes(v);
}

/**
 * 취소 까닭 — 아는 코드만(모르는 값은 null = 까닭 없음).
 * @param v - DB 값
 * @returns 까닭 코드
 */
export function cancelReasonOf(v: unknown): AutoIngestCancelReason | null {
  return AUTO_INGEST_CANCEL_REASONS.find((r) => r === v) ?? null;
}

const isText = (v: unknown): v is string => typeof v === 'string';
const textOrNull = (v: unknown): string | null => (isText(v) ? v : null);
const intOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null);

/** 시험 정체 칸(건너뜀 행은 비어 있을 수 있다) */
function identityOf(r: Record<string, unknown>): Partial<JobIdentity> {
  const out: Partial<JobIdentity> = {};
  if (isText(r.school_name)) out.schoolName = r.school_name;
  const year = intOrNull(r.year);
  if (year !== null) out.year = year;
  if (isText(r.grade)) out.grade = r.grade;
  const semester = intOrNull(r.semester);
  if (semester !== null) out.semester = semester;
  if (isText(r.exam_type)) out.examType = r.exam_type;
  return out;
}

/** 정체가 다 있으면 JobIdentity */
export function jobIdentity(job: Partial<JobIdentity>): JobIdentity | undefined {
  const { schoolName, year, grade, semester, examType } = job;
  if (schoolName === undefined || year === undefined || grade === undefined
    || semester === undefined || examType === undefined) return undefined;
  return { schoolName, year, grade, semester, examType };
}

function warningsOf(v: unknown): AutoIngestWarning[] {
  if (!Array.isArray(v)) return [];
  return v.filter((w): w is AutoIngestWarning => warningOk(w, DRAFT_LIMITS.pages));
}

function draftOf(v: unknown, identity: JobIdentity | undefined): Pick<AutoIngestJob, 'draft' | 'draftInvalid'> {
  if (v === null || v === undefined) return { draft: null, draftInvalid: false };
  const parsed = parseDraft(v, identity);
  return parsed.ok ? { draft: parsed.draft, draftInvalid: false } : { draft: null, draftInvalid: true };
}

/** 작업 행 하나 — id·주인·상태가 없으면 null */
export function parseJobRow(value: unknown): AutoIngestJob | null {
  if (!isRecord(value) || !isText(value.id) || !isText(value.owner_id) || !isAutoIngestState(value.status)) return null;
  const ident = identityOf(value);
  return {
    id: value.id,
    analysisId: textOrNull(value.analysis_id),
    uploadId: textOrNull(value.upload_id),
    ownerId: value.owner_id,
    ...ident,
    subject: textOrNull(value.subject),
    sourceId: textOrNull(value.source_id),
    status: value.status,
    skipReason: isAutoIngestReason(value.skip_reason) ? value.skip_reason : null,
    cancelReason: cancelReasonOf(value.cancel_reason),
    leaseUntil: textOrNull(value.lease_until),
    leaseToken: textOrNull(value.lease_token),
    retryAfter: textOrNull(value.retry_after),
    attempts: intOrNull(value.attempts) ?? 0,
    batches: isRecord(value.batches) ? value.batches : {},
    ...draftOf(value.draft, jobIdentity(ident)),
    draftRev: intOrNull(value.draft_rev) ?? 0,
    warnings: warningsOf(value.warnings),
    notifiedAt: textOrNull(value.notified_at),
    confirmedBy: textOrNull(value.confirmed_by),
    confirmedAt: textOrNull(value.confirmed_at),
    assetsPending: value.assets_pending === true,
    assetsAttempts: intOrNull(value.assets_attempts) ?? 0,
    assetsToken: textOrNull(value.assets_token),
    assetsAfter: textOrNull(value.assets_after),
    assetsAbandonedAt: textOrNull(value.assets_abandoned_at),
    expiresAt: textOrNull(value.expires_at),
    createdAt: isText(value.created_at) ? value.created_at : '',
    updatedAt: isText(value.updated_at) ? value.updated_at : '',
  };
}

const COUNT_MAX = 1000;

/** 초안 준비 카드 — 관리자센터 bankDraftCardOf 와 같은 범위 검사 */
export function parseReadyCard(value: unknown): ReadyCard | null {
  if (!isRecord(value)) return null;
  const { status, owner_id: ownerId, school_name: schoolName, year, grade, semester, exam_type: examType } = value;
  if (!isAutoIngestState(status) || !isText(ownerId) || !isText(schoolName) || !numIn(year, 2000, 2100, true)
    || !isText(grade) || !numIn(semester, 1, 2, true) || !isText(examType)) return null;
  const { problems, passages, warnings } = value;
  if (!numIn(problems, 0, COUNT_MAX, true) || !numIn(passages, 0, COUNT_MAX, true) || !numIn(warnings, 0, COUNT_MAX, true)) {
    return null;
  }
  return { status, ownerId, schoolName, year, grade, semester, examType, problems, passages, warnings };
}

/** {status, reason} — finish·fail 의 성공 응답 */
export function parseTransition(value: unknown): JobTransition | null {
  if (!isRecord(value) || !isAutoIngestState(value.status)) return null;
  if (value.reason !== null && value.reason !== undefined && !isAutoIngestReason(value.reason)) return null;
  return { status: value.status, reason: isAutoIngestReason(value.reason) ? value.reason : null };
}

/** 정리 수 */
export function parseSweepCounts(value: unknown): SweepCounts | null {
  if (!isRecord(value)) return null;
  const { canceled, expired, retried, failed } = value;
  const max = Number.MAX_SAFE_INTEGER;
  if (!numIn(canceled, 0, max, true) || !numIn(expired, 0, max, true) || !numIn(retried, 0, max, true)
    || !numIn(failed, 0, max, true)) return null;
  return { canceled, expired, retried, failed };
}

/** 닮은 작품명 목록(오류 DETAIL 의 JSON) — 못 읽으면 빈 목록 */
export function parseSuspects(detail: unknown): SimilarTitleSuspect[] {
  if (!isText(detail)) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(detail);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((s): s is SimilarTitleSuspect => isRecord(s)
    && isText(s.title) && isText(s.similar) && isText(s.author) && isText(s.reason));
}
