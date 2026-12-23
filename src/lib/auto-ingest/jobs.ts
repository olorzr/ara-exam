/**
 * 자동 적재 작업 래퍼 — 서버 전용. sql/145 의 RPC 를 부르고 판별 유니온으로 돌려준다(오류는 코드로만).
 * 클라이언트는 주입받는다(보통 supabaseAdmin — service_role, db 스키마 exam). 브라우저에서 쓰지 말 것:
 * 함수는 service_role 에만 열려 있다.
 */
import type {
  AutoIngestDraft, AutoIngestFailReason, AutoIngestJob, AutoIngestState, JobTransition, ReadyCard, SweepCounts,
} from './types';
import { parseDraft } from './draft-schema';
import { isAutoIngestState, jobIdentity, parseJobRow, parseReadyCard, parseSweepCounts, parseTransition } from './job-row';
import {
  BAD_RESPONSE, callAction, callRpc, rpcErrorFailure,
  type AutoIngestResult, type AutoIngestRpcClient,
} from './rpc';
import type { ExamSchemaClient } from '@/lib/supabase';

/** 확인 화면 동작의 주체 — 라우트가 로그인·주인 또는 원장을 본 뒤 넘긴다(함수도 다시 본다) */
export interface JobActor { jobId: string; actorId: string; isAdmin: boolean }

const PROGRESS_KEY_RE = /^[a-z0-9_-]{1,40}$/;

/** 대기 작업을 집는다(동시에 진행 중 2건까지 — 서버가 정한다). 집은 작업 목록 */
export async function claimJobs(client: AutoIngestRpcClient, limit = 1): Promise<AutoIngestResult<AutoIngestJob[]>> {
  const res = await callRpc(client, 'auto_ingest_claim', { p_limit: limit });
  if (!res.ok) return res;
  if (!Array.isArray(res.value)) return BAD_RESPONSE;
  const jobs = res.value.map(parseJobRow);
  if (jobs.some((j) => j === null)) return BAD_RESPONSE;
  return { ok: true, value: jobs.filter((j): j is AutoIngestJob => j !== null) };
}

/** 묶음 결과 하나 저장 — 임대를 잃었으면 lease_lost */
export async function saveProgress(
  client: AutoIngestRpcClient, jobId: string, token: string, key: string, value: unknown,
): Promise<AutoIngestResult<true>> {
  if (!PROGRESS_KEY_RE.test(key) || value === undefined) return { ok: false, code: 'invalid_argument' };
  const res = await callRpc(client, 'auto_ingest_save_progress', { p_job_id: jobId, p_token: token, p_key: key, p_value: value });
  return booleanStep(res);
}

/** 시간 예산이 끝나 다음 실행에 넘긴다(대기로, 시도 횟수 그대로) */
export async function yieldJob(client: AutoIngestRpcClient, jobId: string, token: string): Promise<AutoIngestResult<true>> {
  return booleanStep(await callRpc(client, 'auto_ingest_yield', { p_job_id: jobId, p_token: token }));
}

/** 초안 준비 DM 이 닿았다 — 이미 적혔거나 확인대기가 아니면 false */
export async function markNotified(client: AutoIngestRpcClient, jobId: string): Promise<AutoIngestResult<boolean>> {
  const res = await callRpc(client, 'auto_ingest_mark_notified', { p_job_id: jobId });
  if (!res.ok) return res;
  return typeof res.value === 'boolean' ? { ok: true, value: res.value } : BAD_RESPONSE;
}

function booleanStep(res: AutoIngestResult<unknown>): AutoIngestResult<true> {
  if (!res.ok) return res;
  if (res.value === true) return { ok: true, value: true };
  return res.value === false ? { ok: false, code: 'lease_lost' } : BAD_RESPONSE;
}

/**
 * 초안 완성 → 확인대기(은행에 그 사이 같은 시험이 들어왔으면 건너뜀). 보내기 전에 앱에서도 모양을 본다 — 작품명 나누기·
 * 동의어 합치기는 서버(finish_draft)가 맞추므로 여기서는 거르지 않는다(코덱스 5R).
 */
export async function finishDraft(
  client: AutoIngestRpcClient, job: AutoIngestJob, token: string, draft: AutoIngestDraft,
): Promise<AutoIngestResult<JobTransition>> {
  const parsed = parseDraft(draft, jobIdentity(job), { serverFixesWorks: true });
  if (!parsed.ok) return { ok: false, code: 'bad_draft', part: parsed.part };
  return callAction(client, 'auto_ingest_finish_draft', { p_job_id: job.id, p_token: token, p_draft: draft }, parseTransition);
}

/** 실패·멈춤 — 사유에 따라 다시 대기·보류·취소·실패(sql/145 auto_ingest_fail) */
export async function failJob(
  client: AutoIngestRpcClient, jobId: string, token: string, reason: AutoIngestFailReason,
): Promise<AutoIngestResult<JobTransition>> {
  return callAction(client, 'auto_ingest_fail', { p_job_id: jobId, p_token: token, p_reason: reason }, parseTransition);
}

/** 확인 화면에서 초안 고치기 — 본 판(rev)과 같을 때만. 새 판 번호 */
export async function updateDraft(
  client: AutoIngestRpcClient, actor: JobActor, rev: number, draft: AutoIngestDraft,
): Promise<AutoIngestResult<number>> {
  const parsed = parseDraft(draft);
  if (!parsed.ok) return { ok: false, code: 'bad_draft', part: parsed.part };
  return callAction(client, 'auto_ingest_update_draft', {
    p_job_id: actor.jobId, p_actor: actor.actorId, p_is_admin: actor.isAdmin, p_rev: rev, p_draft: draft,
  }, (v) => (typeof v.rev === 'number' && Number.isInteger(v.rev) ? v.rev : null));
}

/**
 * 확인하고 문제은행에 넣기 — 넣은 출처 id. 닮은 작품명이면 similar_title(+suspects),
 * 그 사이 은행에 같은 시험이 들어왔으면 already_in_bank(작업은 건너뜀으로 닫힌다 — 임대는 남아 end_confirm 으로 푼다),
 * 확인 임대를 잃었으면 confirm_lost. 쪽 사진·그림은 이 호출이 성공한 **뒤에** 고정 열쇠로 올린다(코덱스 3R —
 * sources/{id}/pages/{n}.jpg · passages|problems/{id}/figure-{n}.jpg). 성공하면 작업은 '완료' + assets_pending 이고
 * 올리기 묶음은 assets_done 이 놓는다(post-commit-assets.ts).
 */
export async function commitJob(
  client: AutoIngestRpcClient, actor: JobActor, rev: number, token: string,
): Promise<AutoIngestResult<string>> {
  return callAction(client, 'auto_ingest_commit', {
    p_job_id: actor.jobId, p_actor: actor.actorId, p_is_admin: actor.isAdmin, p_rev: rev, p_token: token,
  }, (v) => (typeof v.source_id === 'string' ? v.source_id : null));
}

/** 버리기 — 살아 있는 작업만 */
export async function discardJob(client: AutoIngestRpcClient, actor: JobActor): Promise<AutoIngestResult<AutoIngestState>> {
  return callAction(client, 'auto_ingest_discard', {
    p_job_id: actor.jobId, p_actor: actor.actorId, p_is_admin: actor.isAdmin,
  }, (v) => (isAutoIngestState(v.status) ? v.status : null));
}

/** 정리(매 크론 앞) — 분석 없어짐 취소 · 기한 지난 확인대기 만료 · 끝난 임대 회수 */
export async function sweepJobs(client: AutoIngestRpcClient, limit = 200): Promise<AutoIngestResult<SweepCounts>> {
  const res = await callRpc(client, 'auto_ingest_sweep', { p_limit: limit });
  if (!res.ok) return res;
  const counts = parseSweepCounts(res.value);
  return counts === null ? BAD_RESPONSE : { ok: true, value: counts };
}

/** 작업 행 하나(없으면 null) — 표 읽기라 실제 클라이언트(supabaseAdmin)를 받는다 */
export async function readJob(client: ExamSchemaClient, jobId: string): Promise<AutoIngestResult<AutoIngestJob | null>> {
  const { data, error } = await client.from('auto_ingest_jobs').select('*').eq('id', jobId).maybeSingle();
  if (error) return rpcErrorFailure(error);
  if (data === null) return { ok: true, value: null };
  const job = parseJobRow(data);
  return job === null ? BAD_RESPONSE : { ok: true, value: job };
}

/** 초안 준비 카드(없으면 null) */
export async function readReadyCard(client: AutoIngestRpcClient, jobId: string): Promise<AutoIngestResult<ReadyCard | null>> {
  const res = await callRpc(client, 'auto_ingest_ready_card', { p_job_id: jobId });
  if (!res.ok) return res;
  if (res.value === null) return { ok: true, value: null };
  const card = parseReadyCard(res.value);
  return card === null ? BAD_RESPONSE : { ok: true, value: card };
}
