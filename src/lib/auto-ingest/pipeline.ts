/**
 * 작업 하나를 끝까지(또는 시간 예산까지) 돌린다 — claim 된 행 → 사진 → 머리글 → 전사 → 교정 → 초안 → finish_draft.
 * 멈추면 사유에 따라 auto_ingest_fail(실패·보류·취소) 또는 auto_ingest_yield(다음 실행으로).
 * 은행(exam.problem_sources·passages·problems)에는 아무것도 쓰지 않는다 — 선생님 확인(commit) 몫이다.
 */
import { assembleDraft } from './assemble';
import { compareHeader, draftSubject, type HeaderReading } from './header';
import { failJob, finishDraft, yieldJob } from './jobs';
import { jobIdentity } from './job-row';
import { loadJobPages, type JobPage, type PhotoStore } from './photos';
import { PROGRESS_KEYS, runHeader, runTranscribe, saveStep, type StepContext, type StepResult, type StepStop } from './pipeline-steps';
import { runProof } from './proof-steps';
import type { AutoIngestRpcClient } from './rpc';
import { decideTextbook } from './source-id';
import { photoSourceMeta } from './transcribe';
import type { AutoIngestDraft, AutoIngestFailReason, AutoIngestJob, JobIdentity, JobTransition } from './types';
import { DEFAULT_USAGE_DEPS, type UsageDeps } from './usage';

/** 한 작업의 끝 */
export type PipelineOutcome =
  | { kind: 'drafted'; transition: JobTransition }
  | { kind: 'failed'; reason: AutoIngestFailReason; transition: JobTransition | null }
  | { kind: 'yielded' }
  | { kind: 'lease_lost' }
  | { kind: 'error'; code: string };

/** 파이프라인 의존(크론은 실제, 테스트는 가짜) */
export interface PipelineDeps {
  client: AutoIngestRpcClient;
  store: PhotoStore;
  /** 은행에 이미 있는 같은 학교·학년도·학년의 교과서 목록 */
  textbooks: (identity: JobIdentity) => Promise<string[]>;
  usage?: UsageDeps;
  now?: () => number;
  newId?: () => string;
}

interface Prepared { identity: JobIdentity; pages: JobPage[] }

async function prepare(job: AutoIngestJob, store: PhotoStore): Promise<StepResult<Prepared>> {
  const identity = jobIdentity(job);
  if (!identity || !job.uploadId || !job.analysisId) return { ok: false, stop: 'read_failed' };
  const loaded = await loadJobPages(job, store);
  if (!loaded.ok) return { ok: false, stop: 'read_failed' };
  return { ok: true, value: { identity, pages: loaded.pages } };
}

function headerStop(reading: HeaderReading | null, identity: JobIdentity): { stop: StepStop | null; schoolDiffers: boolean } {
  if (!reading) return { stop: null, schoolDiffers: false };
  const check = compareHeader(reading, identity);
  return { stop: check.mismatch ? 'header_mismatch' : null, schoolDiffers: check.schoolDiffers };
}

async function buildJobDraft(
  ctx: StepContext, job: AutoIngestJob, identity: JobIdentity, deps: PipelineDeps,
): Promise<StepResult<AutoIngestDraft>> {
  const header = await runHeader(ctx);
  if (!header.ok) return header;
  const checked = headerStop(header.value, identity);
  if (checked.stop) return { ok: false, stop: checked.stop };
  const textbook = decideTextbook(await deps.textbooks(identity), identity.year, identity.grade);
  const subject = draftSubject(job.subject, identity.grade, header.value);
  const batches = await runTranscribe(ctx, photoSourceMeta(identity, subject, textbook));
  if (!batches.ok) return batches;
  const proof = await runProof(ctx, batches.value);
  if (!proof.ok) return proof;
  const { draft, nameBoxes } = assembleDraft({
    identity, subject, textbook, batches: batches.value, proof: proof.value, schoolDiffers: checked.schoolDiffers,
    pages: ctx.pages.map((p) => ({ n: p.n, width: p.width, height: p.height })), newId: deps.newId,
  });
  // 이름 칸은 확인 단계(쪽 사진을 은행에 올릴 때 가린다)가 job.batches.names 로 읽는다
  const stored = await saveStep(ctx, PROGRESS_KEYS.names, { boxes: nameBoxes });
  if (!stored.ok) return stored;
  if (draft.problems.length === 0) return { ok: false, stop: 'read_failed' };
  return { ok: true, value: draft };
}

async function settleStop(client: AutoIngestRpcClient, jobId: string, token: string, stop: StepStop): Promise<PipelineOutcome> {
  if (stop === 'lease_lost') return { kind: 'lease_lost' };
  if (stop === 'error') return { kind: 'error', code: 'step_error' };
  if (stop === 'yield') {
    const res = await yieldJob(client, jobId, token);
    if (res.ok) return { kind: 'yielded' };
    return res.code === 'lease_lost' ? { kind: 'lease_lost' } : { kind: 'error', code: res.code };
  }
  const res = await failJob(client, jobId, token, stop);
  if (res.ok) return { kind: 'failed', reason: stop, transition: res.value };
  return res.code === 'lease_lost' ? { kind: 'lease_lost' } : { kind: 'error', code: res.code };
}

async function finish(client: AutoIngestRpcClient, job: AutoIngestJob, token: string, draft: AutoIngestDraft): Promise<PipelineOutcome> {
  const res = await finishDraft(client, job, token, draft);
  if (res.ok) return { kind: 'drafted', transition: res.value };
  if (res.code === 'bad_draft') return settleStop(client, job.id, token, 'read_failed');
  // 그 사이 은행에 같은 시험이 들어왔다 — 서버가 이미 건너뜀으로 닫았다
  if (res.code === 'already_in_bank') return { kind: 'failed', reason: 'already_in_bank', transition: null };
  return res.code === 'lease_lost' ? { kind: 'lease_lost' } : { kind: 'error', code: res.code };
}

/**
 * 작업 하나를 돌린다. 시간 예산은 끝 시각으로 받는다 — 단계마다 남은 시간이 그 호출의 시한 + 여유보다 짧으면 넘긴다.
 * 예외(사진 처리 등)는 read_failed 로 닫는다(시도 횟수가 오르고 세 번째면 실패).
 * @param job - claim 된 행(임대 표지가 있어야 한다)
 * @param deadlineMs - 이 실행의 끝 시각(epoch ms)
 * @param deps - 의존
 * @returns 끝난 모양
 */
export async function runJob(job: AutoIngestJob, deadlineMs: number, deps: PipelineDeps): Promise<PipelineOutcome> {
  const token = job.leaseToken;
  if (!token) return { kind: 'error', code: 'no_lease' };
  try {
    return await runLeased(job, token, deadlineMs, deps);
  } catch {
    return settleStop(deps.client, job.id, token, 'read_failed');
  }
}

async function runLeased(job: AutoIngestJob, token: string, deadlineMs: number, deps: PipelineDeps): Promise<PipelineOutcome> {
  const prepared = await prepare(job, deps.store);
  if (!prepared.ok) return settleStop(deps.client, job.id, token, prepared.stop);
  const { identity, pages } = prepared.value;
  const ctx: StepContext = {
    client: deps.client, jobId: job.id, token, ownerId: job.ownerId, batches: { ...job.batches }, pages,
    deadlineMs, now: deps.now ?? Date.now, usage: deps.usage ?? DEFAULT_USAGE_DEPS,
  };
  const draft = await buildJobDraft(ctx, job, identity, deps);
  if (!draft.ok) return settleStop(deps.client, job.id, token, draft.stop);
  return finish(deps.client, job, token, draft.value);
}
