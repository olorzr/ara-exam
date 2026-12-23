/**
 * 파이프라인 단계(머리글 · 전사 — 교정은 proof-steps) — 각 단계는 저장해 둔 진행이 있으면 다시 부르지 않는다.
 * 단계는 멈춤 사유(StepStop)를 돌려주고, 작업 상태 바꾸기는 pipeline.ts 가 한다.
 */
import type { OcrSourceMeta } from '@/lib/problem-ocr/prompt';
import { headerCall, parseHeader, type HeaderReading } from './header';
import { saveProgress } from './jobs';
import type { JobPage } from './photos';
import type { AutoIngestRpcClient } from './rpc';
import { fitsBudget, HEADER_RUN, TRANSCRIBE_CONCURRENCY, TRANSCRIBE_RUN, type IngestRun } from './runs';
import { batchKey, parseBatchOutput, planJobBatches, savedBatch, transcribeCall, type ParsedBatch } from './transcribe';
import type { AutoIngestFailReason } from './types';
import { callWithUsage, type GuardedCall, type IngestCall, type UsageDeps } from './usage';

/** 단계가 멈춘 까닭 — 실패 사유는 auto_ingest_fail 로, yield 는 다음 실행으로, 나머지는 그대로 끝 */
export type StepStop = AutoIngestFailReason | 'yield' | 'lease_lost' | 'error';

/** 단계 결과 */
export type StepResult<T> = { ok: true; value: T } | { ok: false; stop: StepStop };

/** 단계가 함께 쓰는 것 */
export interface StepContext {
  client: AutoIngestRpcClient;
  jobId: string;
  token: string;
  ownerId: string;
  batches: Record<string, unknown>;
  pages: JobPage[];
  deadlineMs: number;
  now: () => number;
  usage: UsageDeps;
  /** 이번 실행에서 사용량 기록이 확인되지 않은 호출이 있었다 — 그 뒤로는 부르지 않고 다음 실행으로 넘긴다 */
  recordFailed?: boolean;
}

/** 진행 저장 열쇠 — 교정은 쪽 묶음마다 따로 둔다(proof-steps.proofChunkKey). 옛 한 번 교정 열쇠 'proof' 는 바탕 지문이 없어 쓰지 않는다(코덱스 18R) */
export const PROGRESS_KEYS = { header: 'header', names: 'names' } as const;

/** 멈춤 우선순위(앞이 강하다) — 동시에 돈 묶음 여럿이 멈췄을 때 하나를 고른다 */
const STOP_ORDER: readonly StepStop[] = [
  'lease_lost', 'owner_left', 'auto_ingest_paused', 'error', 'read_failed', 'header_mismatch', 'already_in_bank', 'yield',
];

/**
 * 멈춤 사유 둘 중 강한 쪽.
 * @param a - 하나
 * @param b - 다른 하나
 * @returns 강한 쪽
 */
export function strongerStop(a: StepStop, b: StepStop): StepStop {
  return STOP_ORDER.indexOf(a) <= STOP_ORDER.indexOf(b) ? a : b;
}

/**
 * 제한된 수만 동시에 돌린다(결과는 입력 차례).
 * @param items - 일감
 * @param limit - 동시 수
 * @param fn - 일
 * @returns 결과
 */
export async function runPool<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next;
      next += 1;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/**
 * 진행 하나를 저장한다.
 * @param ctx - 단계 맥락
 * @param key - 열쇠
 * @param value - 값
 * @returns 성공, 아니면 lease_lost·error
 */
export async function saveStep(ctx: StepContext, key: string, value: unknown): Promise<StepResult<true>> {
  const res = await saveProgress(ctx.client, ctx.jobId, ctx.token, key, value);
  if (res.ok) {
    ctx.batches[key] = value;
    return res;
  }
  return { ok: false, stop: res.code === 'lease_lost' ? 'lease_lost' : 'error' };
}

/**
 * 시간 예산 안이면 사용량을 지키며 부른다. 이번 실행에서 기록이 확인되지 않은 호출이 있었으면 부르지 않고 yield —
 * 사람 없이 도는 크론이 기록 못 한 호출을 이어 쌓지 않게(다음 실행의 한도 확인이 fail-closed 로 본다). 한도 확인을
 * 기다리는 사이 다른 일꾼이 기록 실패를 알았을 수 있어 제공사 호출 직전에 한 번 더 본다(callWithUsage 의 shouldStop).
 * @param ctx - 단계 맥락
 * @param run - 실행 설정
 * @param call - 호출 내용
 * @returns 응답(시간이 모자라거나 기록이 끊겼으면 yield 멈춤)
 */
export async function guardedRun(ctx: StepContext, run: IngestRun, call: IngestCall): Promise<GuardedCall> {
  if (ctx.recordFailed || !fitsBudget(run, ctx.deadlineMs - ctx.now())) return { ok: false, stop: 'yield', code: 'timeout' };
  const res = await callWithUsage(run, ctx.ownerId, call, ctx.usage, () => ctx.recordFailed === true);
  if (res.recordFailed) ctx.recordFailed = true;
  return res;
}

/**
 * 저장해 둔 호출 결과 — { raw } 면 글, { failed: true } 면 null(못 함), 그 밖은 없음.
 * @param batches - 진행
 * @param key - 열쇠
 * @returns 저장된 결과 또는 null(저장 없음)
 */
export function savedRaw(batches: Record<string, unknown>, key: string): { raw: string | null } | null {
  const v = batches[key];
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const raw = (v as Record<string, unknown>).raw;
  if (typeof raw === 'string') return { raw };
  return (v as Record<string, unknown>).failed === true ? { raw: null } : null;
}

/**
 * 머리글을 읽는다 — 못 읽으면(읽기 실패·모양 깨짐) null 로 넘어간다(대조는 덤이다).
 * @param ctx - 단계 맥락
 * @returns 머리글 읽기 또는 null
 */
export async function runHeader(ctx: StepContext): Promise<StepResult<HeaderReading | null>> {
  const saved = savedRaw(ctx.batches, PROGRESS_KEYS.header);
  if (saved) return { ok: true, value: saved.raw === null ? null : parseHeader(saved.raw) };
  const res = await guardedRun(ctx, HEADER_RUN, headerCall(ctx.pages[0].transcribeUrl));
  if (!res.ok && res.stop !== 'read_failed') return { ok: false, stop: res.stop };
  const value = res.ok ? { raw: res.text } : { failed: true };
  const stored = await saveStep(ctx, PROGRESS_KEYS.header, value);
  if (!stored.ok) return stored;
  return { ok: true, value: res.ok ? parseHeader(res.text) : null };
}

async function transcribeOne(
  ctx: StepContext, meta: OcrSourceMeta, pages: number[], index: number, total: number,
): Promise<StepResult<ParsedBatch>> {
  const key = batchKey(index, pages);
  const saved = savedBatch(ctx.batches, key, pages);
  if (saved) {
    const parsed = parseBatchOutput(saved);
    if (parsed) return { ok: true, value: parsed };
  }
  const images = pages.map((n) => ctx.pages[n - 1].transcribeUrl);
  const res = await guardedRun(ctx, TRANSCRIBE_RUN, transcribeCall(meta, pages, { index, total }, images));
  if (!res.ok) return { ok: false, stop: res.stop };
  const parsed = parseBatchOutput({ pages, raw: res.text });
  if (!parsed) return { ok: false, stop: 'read_failed' };
  const stored = await saveStep(ctx, key, { pages, raw: res.text });
  return stored.ok ? { ok: true, value: parsed } : stored;
}

/**
 * 모든 묶음을 전사한다(동시 TRANSCRIBE_CONCURRENCY, 저장한 묶음은 건너뜀). 한 묶음이라도 멈추면 새 묶음은 시작하지 않는다.
 * @param ctx - 단계 맥락
 * @param meta - 출처 정보(프롬프트용)
 * @returns 묶음 차례의 읽은 결과
 */
export async function runTranscribe(ctx: StepContext, meta: OcrSourceMeta): Promise<StepResult<ParsedBatch[]>> {
  const plan = planJobBatches(ctx.pages.length);
  const halt: { stop: StepStop | null } = { stop: null };
  const results = await runPool(plan, TRANSCRIBE_CONCURRENCY, async (pages, i) => {
    if (halt.stop !== null) return null;
    const r = await transcribeOne(ctx, meta, pages, i, plan.length);
    if (r.ok) return r.value;
    halt.stop = halt.stop === null ? r.stop : strongerStop(halt.stop, r.stop);
    return null;
  });
  if (halt.stop !== null) return { ok: false, stop: halt.stop };
  return { ok: true, value: results.filter((b): b is ParsedBatch => b !== null) };
}
