/**
 * 자동 적재 크론 한 번(매분) — 정리(sweep) → 넣은 뒤 남은 쪽 사진·그림 올리기 → 작업 하나 집기(claim) → 파이프라인 → 초안 준비 알림.
 * 라우트(src/app/api/cron/auto-ingest/route.ts)는 인증·스위치만 보고 이것을 부른다.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import type { BankAssetDeps } from './bank-assets';
import { claimNotify } from './confirm-lease';
import { claimJobs, markNotified, sweepJobs } from './jobs';
import { runJob, type PipelineDeps, type PipelineOutcome } from './pipeline';
import { publishPendingAssets } from './post-commit-assets';
import type { AutoIngestRpcClient } from './rpc';
import { CRON_BUDGET_MS } from './runs';
import type { SweepCounts } from './types';

/** 한 번에 집는 작업 수 — 서버가 진행 2건을 상한으로 두고, 메모리(사진 30장)를 생각해 하나씩 */
export const CRON_CLAIM_LIMIT = 1;
/** 알림을 다시 보낼 확인대기 작업 수(한 번에) */
export const NOTIFY_BATCH = 5;
/** 관리자센터 알림 창구 시한 */
export const NOTIFY_TIMEOUT_MS = 10_000;
/** 관리자센터 알림 창구 경로 */
export const DRAFT_READY_PATH = '/api/integrations/bank-draft-ready';

/** 크론 의존 */
export interface CronDeps {
  client: AutoIngestRpcClient;
  pipeline: PipelineDeps;
  /** 사진·은행 저장소 — 넣은 뒤 못 다 올린 쪽 사진·그림을 다시 올린다 */
  assets: BankAssetDeps;
  /** 초안 준비 알리기 — 알림 설정(주소·비밀)이 없으면 null: 그때는 집지도 않는다(시도 수를 헛되이 쓰지 않게, 코덱스 2R) */
  notify: ((jobId: string) => Promise<boolean>) | null;
  now?: () => number;
}

/** 크론 한 번의 결과(로그·응답용 — 개인 정보 없음) */
export interface CronSummary {
  sweep: SweepCounts | null;
  /** 이번에 올리기를 끝낸 넣은 작업 수 */
  assets: number;
  job: { id: string; outcome: PipelineOutcome['kind']; reason?: string } | null;
  notified: number;
  errors: string[];
}

/**
 * Bearer 값을 상수 시간으로 견준다(길이가 달라도 시간이 같게 해시로 견준다).
 * @param header - Authorization 머리
 * @param secret - 기대하는 비밀
 * @returns 맞으면 true
 */
export function bearerMatches(header: string | null, secret: string): boolean {
  const given = header?.startsWith('Bearer ') ? header.slice(7) : '';
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(secret).digest();
  return timingSafeEqual(a, b) && given.length > 0;
}

/**
 * 관리자센터에 '초안 준비' 를 알린다(카드는 관리자센터가 auto_ingest_ready_card 로 만든다).
 * @param jobId - 작업 id
 * @param baseUrl - 관리자센터 주소
 * @param secret - 서버 간 공유 비밀
 * @param fetchImpl - fetch(테스트용)
 * @returns 닿았으면(reached) true
 */
export async function notifyDraftReady(
  jobId: string, baseUrl: string, secret: string, fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const res = await fetchImpl(`${baseUrl.replace(/\/$/, '')}${DRAFT_READY_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${secret}` },
      body: JSON.stringify({ jobId }),
      signal: AbortSignal.timeout(NOTIFY_TIMEOUT_MS),
    });
    if (!res.ok) return false;
    const body: unknown = await res.json();
    return typeof body === 'object' && body !== null && (body as Record<string, unknown>).ok === true
      && (body as Record<string, unknown>).reached === true;
  } catch {
    return false;
  }
}

/**
 * 알릴 작업을 집어(claim_notify — 집는 순간 시도 수·다음 시각이 오른다) 알리고, 닿은 것만 표시한다.
 * 다섯 번 못 닿으면 더 집지 않는다(목록 화면에서 들어올 수 있다). 알림 설정이 없으면(notify null) 집지 않는다.
 */
async function notifyPending(deps: CronDeps, errors: string[]): Promise<number> {
  const { notify } = deps;
  if (!notify) return 0;
  let notified = 0;
  const claimed = await claimNotify(deps.client, NOTIFY_BATCH);
  if (!claimed.ok) {
    errors.push(`claim_notify:${claimed.code}`);
    return 0;
  }
  for (const id of claimed.value) {
    if (!(await notify(id))) continue;
    const marked = await markNotified(deps.client, id);
    if (marked.ok) notified += marked.value ? 1 : 0;
    else errors.push(`mark_notified:${marked.code}`);
  }
  return notified;
}

/**
 * 넣은 뒤 못 다 올린 쪽 사진·그림을 다시 올린다(코덱스 3R — 먼저 커밋, 그다음 올리기).
 * 다섯 번 못 올린 작업은 SQL 이 더 집지 않는다(원장이 확인 화면에서 본다).
 */
async function publishAssets(deps: CronDeps, errors: string[]): Promise<number> {
  const res = await publishPendingAssets({ rpc: deps.client, assets: deps.assets });
  if (res.error !== null) errors.push(`claim_assets:${res.error}`);
  if (res.failed > 0) errors.push(`assets_failed:${res.failed}`);
  return res.published;
}

async function runOne(deps: CronDeps, deadlineMs: number, errors: string[]): Promise<CronSummary['job']> {
  const claimed = await claimJobs(deps.client, CRON_CLAIM_LIMIT);
  if (!claimed.ok) {
    errors.push(`claim:${claimed.code}`);
    return null;
  }
  const job = claimed.value[0];
  if (!job) return null;
  const outcome = await runJob(job, deadlineMs, deps.pipeline);
  if (outcome.kind === 'error') errors.push(`job:${outcome.code}`);
  return { id: job.id, outcome: outcome.kind, ...(outcome.kind === 'failed' ? { reason: outcome.reason } : {}) };
}

/**
 * 크론 한 번 — 정리 → 남은 올리기 → 집기 → 파이프라인 → 알림. 정리·집기 실패는 결과에 적고 다음 단계로 간다.
 * @param deps - 의존
 * @returns 요약
 */
export async function runCronTick(deps: CronDeps): Promise<CronSummary> {
  const now = deps.now ?? Date.now;
  const deadlineMs = now() + CRON_BUDGET_MS;
  const errors: string[] = [];
  const swept = await sweepJobs(deps.client);
  if (!swept.ok) errors.push(`sweep:${swept.code}`);
  const assets = await publishAssets(deps, errors);
  const job = await runOne(deps, deadlineMs, errors);
  const notified = await notifyPending(deps, errors);
  return { sweep: swept.ok ? swept.value : null, assets, job, notified, errors };
}
