/**
 * 확인 화면 라우트 공용 — 로그인 + 작업 주인 또는 원장 확인, 거절 응답. 서버 전용(service_role).
 *
 * RPC 도 p_actor·p_is_admin 으로 다시 보지만, 사진·그림 라우트는 RPC 없이 표를 읽으므로 여기서 먼저 막는다.
 */
import { NextResponse } from 'next/server';
import type { User } from '@supabase/supabase-js';
import { isAdminEmail } from '@/lib/constants';
import { requireSession } from '@/lib/require-session';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { UUID_RE } from './json-guards';
import type { JobActor } from './jobs';
import { readJob } from './jobs';
import type { AutoIngestFailure } from './rpc';
import { reviewHttpStatus, type ReviewErrorCode } from './review-view';
import { AUTO_INGEST_LIVE_STATES, type AutoIngestJob, type AutoIngestState, type SimilarTitleSuspect } from './types';

/** 비공개 응답 머리 — 학생 사진·초안이 캐시에 남지 않게 */
export const PRIVATE_NO_STORE = { 'Cache-Control': 'private, no-store' } as const;

/**
 * 거절 응답 `{ ok:false, code, part?, suspects? }` — 상태는 review-view 의 표 한 곳에서.
 * @param code - 거절 코드
 * @param extra - 덧붙일 칸(bad_draft 의 part · similar_title 의 suspects)
 * @returns 응답
 */
export function errorJson(code: ReviewErrorCode, extra: { part?: string; suspects?: SimilarTitleSuspect[] } = {}): NextResponse {
  return NextResponse.json({ ok: false, code, ...extra }, { status: reviewHttpStatus(code), headers: PRIVATE_NO_STORE });
}

/**
 * RPC 실패 → 거절 응답.
 * @param failure - 실패
 * @returns 응답
 */
export function failureJson(failure: AutoIngestFailure): NextResponse {
  return errorJson(failure.code, {
    ...(failure.part ? { part: failure.part } : {}),
    ...(failure.suspects ? { suspects: failure.suspects } : {}),
  });
}

/** 확인된 요청 */
export interface JobAccess { user: User; job: AutoIngestJob; actor: JobActor }

/** 확인 결과 */
export type JobAccessResult = { ok: true; access: JobAccess } | { ok: false; response: NextResponse };

/**
 * 로그인 + 작업 읽기 + 주인 또는 원장 확인.
 * @param request - 요청(Bearer)
 * @param rawJobId - 경로의 작업 id
 * @returns 확인된 요청 또는 거절 응답
 */
export async function requireJobAccess(request: Request, rawJobId: string): Promise<JobAccessResult> {
  const session = await requireSession(request);
  if (!session.ok) return { ok: false, response: session.response };
  const jobId = rawJobId.toLowerCase();
  if (!UUID_RE.test(jobId)) return { ok: false, response: errorJson('bad_id') };
  const read = await readJob(supabaseAdmin, jobId);
  if (!read.ok) return { ok: false, response: failureJson(read) };
  const job = read.value;
  if (!job) return { ok: false, response: errorJson('not_found') };
  const isAdmin = isAdminEmail(session.user.email);
  if (job.ownerId !== session.user.id && !isAdmin) return { ok: false, response: errorJson('forbidden') };
  return { ok: true, access: { user: session.user, job, actor: { jobId, actorId: session.user.id, isAdmin } } };
}

/**
 * 분석이 지워졌는데 아직 확인 전인 작업인가 — sql/145 트리거가 분석 삭제와 함께 '취소'로 닫으므로 보통은 없다(트리거 전에
 * 생긴 옛 행 · 정리 전 틈 대비). 초안 보기·고치기 라우트가 410 analysis_gone 으로 거절한다(코덱스 11R).
 * @param job - 작업
 * @returns 거절해야 하면 true
 */
export function isOrphanedLiveJob(job: Pick<AutoIngestJob, 'analysisId' | 'status'>): boolean {
  return job.analysisId === null && (AUTO_INGEST_LIVE_STATES as readonly AutoIngestState[]).includes(job.status);
}

/**
 * JSON 본문 읽기(못 읽으면 null).
 * @param request - 요청
 * @returns 본문 객체
 */
export async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    return typeof body === 'object' && body !== null && !Array.isArray(body) ? body as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

/**
 * JPEG 응답(비공개, 캐시 없음).
 * @param bytes - JPEG
 * @returns 응답
 */
export function jpegResponse(bytes: Buffer): Response {
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: { 'Content-Type': 'image/jpeg', ...PRIVATE_NO_STORE },
  });
}
