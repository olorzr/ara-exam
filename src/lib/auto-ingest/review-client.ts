/**
 * 확인 화면 → `/api/auto-ingest/*` 부르기(브라우저 전용 — authFetch 로 로그인 토큰을 싣는다).
 * 응답은 모양을 보고 판별 유니온으로 돌려준다. 실패는 코드(review-view 의 글로 바꿔 보인다).
 */
import { authFetch } from '@/lib/auth-fetch';
import { parseDraft } from './draft-schema';
import type { DraftEdit } from './draft-edits';
import { isRecord } from './json-guards';
import { parseSuspects } from './job-row';
import type { AutoIngestJobView, AutoIngestListItem } from './review-view';
import type { AutoIngestDraft, SimilarTitleSuspect } from './types';

/** 실패(코드는 서버가 준 것, 못 읽으면 'failed') */
export interface ReviewFailure { ok: false; code: string; suspects?: SimilarTitleSuspect[] }
/** 결과 */
export type ReviewResult<T> = ({ ok: true } & T) | ReviewFailure;

async function call(url: string, init: RequestInit = {}): Promise<{ ok: true; body: Record<string, unknown> } | ReviewFailure> {
  let res: Response;
  try {
    res = await authFetch(url, init);
  } catch {
    return { ok: false, code: 'failed' };
  }
  const body: unknown = await res.json().catch(() => null);
  if (!isRecord(body)) return { ok: false, code: res.status === 401 ? 'unauthorized' : 'failed' };
  if (res.ok && body.ok === true) return { ok: true, body };
  const code = typeof body.code === 'string' ? body.code : res.status === 401 ? 'unauthorized' : 'failed';
  const failure: ReviewFailure = { ok: false, code };
  if (Array.isArray(body.suspects)) failure.suspects = parseSuspects(JSON.stringify(body.suspects));
  return failure;
}

const draftOrNull = (v: unknown): AutoIngestDraft | null => {
  if (v === null || v === undefined) return null;
  const parsed = parseDraft(v);
  return parsed.ok ? parsed.draft : null;
};

/**
 * 내 대기 목록.
 * @returns 줄 목록과 원장인가
 */
export async function fetchMyJobs(): Promise<ReviewResult<{ jobs: AutoIngestListItem[]; isAdmin: boolean }>> {
  const res = await call('/api/auto-ingest/mine');
  if (!res.ok) return res;
  const jobs = Array.isArray(res.body.jobs) ? res.body.jobs as AutoIngestListItem[] : [];
  return { ok: true, jobs, isAdmin: res.body.isAdmin === true };
}

/**
 * 초안 하나.
 * @param jobId - 작업 id
 * @returns 작업 모양과 초안(없거나 모양이 틀리면 null)
 */
export async function fetchReview(jobId: string): Promise<ReviewResult<{ job: AutoIngestJobView; draft: AutoIngestDraft | null }>> {
  const res = await call(`/api/auto-ingest/${jobId}`);
  if (!res.ok) return res;
  if (!isRecord(res.body.job)) return { ok: false, code: 'bad_response' };
  return { ok: true, job: res.body.job as unknown as AutoIngestJobView, draft: draftOrNull(res.body.draft) };
}

/**
 * 고친 것 저장.
 * @param jobId - 작업 id
 * @param rev - 본 판
 * @param edits - 고친 것
 * @returns 새 판과 저장된 초안
 */
export async function saveReviewEdits(
  jobId: string, rev: number, edits: readonly DraftEdit[],
): Promise<ReviewResult<{ rev: number; draft: AutoIngestDraft }>> {
  const res = await call(`/api/auto-ingest/${jobId}`, { method: 'PATCH', body: JSON.stringify({ rev, edits }) });
  if (!res.ok) return res;
  const draft = draftOrNull(res.body.draft);
  if (typeof res.body.rev !== 'number' || !draft) return { ok: false, code: 'bad_response' };
  return { ok: true, rev: res.body.rev, draft };
}

/**
 * 확인하고 문제은행에 넣기.
 * @param jobId - 작업 id
 * @param rev - 본 판
 * @returns 넣은 출처 id · 쪽 사진·그림이 아직 남았는지(assetsPending — 크론이 곧 채운다)
 */
export async function confirmReview(jobId: string, rev: number): Promise<ReviewResult<{ sourceId: string; assetsPending: boolean }>> {
  const res = await call(`/api/auto-ingest/${jobId}/confirm`, { method: 'POST', body: JSON.stringify({ rev }) });
  if (!res.ok) return res;
  if (typeof res.body.sourceId !== 'string') return { ok: false, code: 'bad_response' };
  return { ok: true, sourceId: res.body.sourceId, assetsPending: res.body.assetsPending === true };
}

/**
 * 초안 버리기.
 * @param jobId - 작업 id
 * @returns 성공 여부
 */
export async function discardReview(jobId: string): Promise<ReviewResult<object>> {
  const res = await call(`/api/auto-ingest/${jobId}/discard`, { method: 'POST' });
  return res.ok ? { ok: true } : res;
}

/**
 * 로그인이 필요한 사진을 받아 Blob 으로(img src 에는 Bearer 를 실을 수 없다).
 * @param url - 사진 주소
 * @param signal - 그만두기
 * @returns Blob, 실패면 null
 */
export async function fetchImageBlob(url: string, signal?: AbortSignal): Promise<Blob | null> {
  try {
    const res = await authFetch(url, { signal });
    if (!res.ok) return null;
    return await res.blob();
  } catch {
    return null;
  }
}
