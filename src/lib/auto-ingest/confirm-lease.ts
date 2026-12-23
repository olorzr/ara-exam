/**
 * 확인 임대·넣은 뒤 올리기·알림 집기 RPC 래퍼 — 서버 전용(sql/145 의 begin_confirm·end_confirm·claim_assets·assets_done·claim_notify).
 *
 * 넣기는 확인 임대(6분)를 잡고 **아무것도 올리지 않은 채** 커밋한다(코덱스 3R — 먼저 커밋, 그다음 올리기).
 * 임대가 있는 동안 같은 작업·같은 시험의 다른 넣기는 `busy` 다(같은 시험을 동시에 넣지 않게 줄 세움).
 * 커밋한 작업은 `assets_pending` 이 켜지고, 쪽 사진·그림을 다 올리면 `assetsDone` 이 끄며 올리기 묶음을 놓는다.
 * 못 다 올렸으면 크론이 `claimAssets` 로 집어 다시 올린다(짧은 임대 · 시도 수 · 다음 시도 시각).
 * `assetsDone` 은 지금 올리기 권한을 쥔 쪽의 토큰으로만(코덱스 4R) — 라우트는 확인 임대 토큰(commit 이 옮겨 둔다),
 * 크론은 집을 때 받은 `job.assetsToken`. 크론이 집으면 토큰이 바뀌어 늦게 끝난 라우트는 끝내지 못한다.
 */
import type { JobActor } from './jobs';
import { parseJobRow } from './job-row';
import { BAD_RESPONSE, callAction, callRpc, type AutoIngestResult, type AutoIngestRpcClient } from './rpc';
import { UUID_RE } from './json-guards';
import type { AutoIngestJob } from './types';

/** 확인 임대 — token 으로 commit·end 를 부른다 */
export interface ConfirmLease { token: string }

const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);

/**
 * 확인 임대를 잡는다(커밋 전에 — 아무것도 올리지 않는다).
 * @param client - service_role 클라이언트
 * @param actor - 누른 사람
 * @param rev - 화면이 본 판
 * @returns 임대 또는 거절 코드(busy·analysis_changed 등)
 */
export async function beginConfirm(client: AutoIngestRpcClient, actor: JobActor, rev: number): Promise<AutoIngestResult<ConfirmLease>> {
  return callAction(client, 'auto_ingest_begin_confirm', {
    p_job_id: actor.jobId, p_actor: actor.actorId, p_is_admin: actor.isAdmin, p_rev: rev,
  }, (v) => (isUuid(v.token) ? { token: v.token } : null));
}

/**
 * 확인 임대를 푼다(커밋이 확실히 안 됐을 때).
 * @param client - service_role 클라이언트
 * @param jobId - 작업 id
 * @param token - 임대 토큰
 * @returns 풀었으면 true(토큰이 이미 바뀌었으면 false)
 */
export async function endConfirm(client: AutoIngestRpcClient, jobId: string, token: string): Promise<AutoIngestResult<boolean>> {
  const res = await callRpc(client, 'auto_ingest_end_confirm', { p_job_id: jobId, p_token: token });
  if (!res.ok) return res;
  return typeof res.value === 'boolean' ? { ok: true, value: res.value } : BAD_RESPONSE;
}

/**
 * 쪽 사진·그림을 다 올렸다 — assets_pending 을 끄고 올리기 묶음을 놓는다(두 번째부터·토큰이 다르면 false).
 * @param client - service_role 클라이언트
 * @param jobId - 작업 id
 * @param token - 올리기 권한 토큰(라우트: 확인 임대 토큰 · 크론: claim 이 준 assetsToken)
 * @returns 이번에 껐으면 true
 */
export async function assetsDone(client: AutoIngestRpcClient, jobId: string, token: string): Promise<AutoIngestResult<boolean>> {
  const res = await callRpc(client, 'auto_ingest_assets_done', { p_job_id: jobId, p_token: token });
  if (!res.ok) return res;
  return typeof res.value === 'boolean' ? { ok: true, value: res.value } : BAD_RESPONSE;
}

/**
 * 올리기가 남은 작업을 집는다(크론) — 집는 순간 시도 수가 오르고 다음 시도는 15분 뒤(겹친 틱이 함께 올리지 않게),
 * 새 올리기 토큰(`assetsToken`)을 받는다.
 * 시도 수가 `ASSETS_MAX_ATTEMPTS` 에 닿은 작업은 집지 않는다(원장이 볼 수 있게 남는다).
 * @param client - service_role 클라이언트
 * @param limit - 개수
 * @returns 작업들
 */
export async function claimAssets(client: AutoIngestRpcClient, limit: number): Promise<AutoIngestResult<AutoIngestJob[]>> {
  const res = await callRpc(client, 'auto_ingest_claim_assets', { p_limit: limit });
  if (!res.ok) return res;
  if (!Array.isArray(res.value)) return BAD_RESPONSE;
  const jobs = res.value.map(parseJobRow);
  return jobs.every((j): j is AutoIngestJob => j !== null) ? { ok: true, value: jobs } : BAD_RESPONSE;
}

/**
 * 알릴 확인대기 작업을 집는다(크론) — 집는 순간 시도 수가 오르고 다음 시도는 10분 × 시도 수 뒤(겹친 틱이 두 번 알리지 않게).
 * @param client - service_role 클라이언트
 * @param limit - 개수
 * @returns 작업 id
 */
export async function claimNotify(client: AutoIngestRpcClient, limit: number): Promise<AutoIngestResult<string[]>> {
  const res = await callRpc(client, 'auto_ingest_claim_notify', { p_limit: limit });
  if (!res.ok) return res;
  if (!Array.isArray(res.value) || !res.value.every(isUuid)) return BAD_RESPONSE;
  return { ok: true, value: res.value as string[] };
}
