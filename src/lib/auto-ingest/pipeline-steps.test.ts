import { describe, expect, it, vi } from 'vitest';
import type { OcrSourceMeta } from '@/lib/problem-ocr/prompt';
import {
  guardedRun, PROGRESS_KEYS, runHeader, runPool, runTranscribe, saveStep, savedRaw, strongerStop, type StepContext,
} from './pipeline-steps';
import { fakePages, fakeRpc, fakeUsage, ocrItem, ocrRaw, okResult, type FakeModel } from './pipeline-test-kit';
import { HEADER_RUN } from './runs';
import { SAMPLE_IDENTITY } from './test-fixtures';
import { batchKey, photoSourceMeta } from './transcribe';

const META: OcrSourceMeta = photoSourceMeta(SAMPLE_IDENTITY, null, null);
const FAIL = { ok: false as const, code: 'invalid_output' as const, model: 'm', usage: null };

async function ctxOf(pageCount: number, model: FakeModel, over: Partial<StepContext> = {}) {
  const rpc = fakeRpc();
  const usage = fakeUsage(model);
  const ctx: StepContext = {
    client: rpc.client, jobId: 'job', token: 'tok', ownerId: 'owner', batches: {}, pages: await fakePages(pageCount),
    deadlineMs: 10_000_000, now: () => 0, usage, ...over,
  };
  return { ctx, rpc, usage };
}

const ocrFor = (pagesOf: (prompt: string) => number[]): FakeModel => (req) => {
  const pages = pagesOf(req.prompt);
  return okResult(ocrRaw(pages.map((p) => ocrItem(p, p))));
};
const pagesInPrompt = (prompt: string) => [...new Set([...prompt.matchAll(/(\d+)쪽/g)].map((m) => Number(m[1])))];

describe('runPool · strongerStop', () => {
  it('동시 수를 넘지 않고 결과는 입력 차례', async () => {
    let live = 0;
    let peak = 0;
    const out = await runPool([30, 10, 20, 5], 2, async (ms, i) => {
      live += 1;
      peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, ms));
      live -= 1;
      return i;
    });
    expect(out).toEqual([0, 1, 2, 3]);
    expect(peak).toBe(2);
  });

  it('임대 잃음이 가장 강하고 넘김이 가장 약하다', () => {
    expect(strongerStop('yield', 'read_failed')).toBe('read_failed');
    expect(strongerStop('auto_ingest_paused', 'lease_lost')).toBe('lease_lost');
  });
});

describe('saveStep · guardedRun', () => {
  it('저장하면 batches 에도 적고, 임대를 잃으면 lease_lost', async () => {
    const { ctx } = await ctxOf(1, () => FAIL);
    await expect(saveStep(ctx, 'header', { raw: 'x' })).resolves.toEqual({ ok: true, value: true });
    expect(ctx.batches.header).toEqual({ raw: 'x' });
    ctx.client = fakeRpc({ auto_ingest_save_progress: false }).client;
    await expect(saveStep(ctx, 'proof', { raw: 'y' })).resolves.toEqual({ ok: false, stop: 'lease_lost' });
  });

  it('남은 시간이 시한 + 여유보다 짧으면 부르지 않고 넘긴다', async () => {
    const { ctx, usage } = await ctxOf(1, () => okResult('{}'), { deadlineMs: HEADER_RUN.timeoutMs });
    await expect(guardedRun(ctx, HEADER_RUN, { prompt: 'p', schemaName: 's', schema: {}, images: [] }))
      .resolves.toMatchObject({ ok: false, stop: 'yield' });
    expect(usage.check).not.toHaveBeenCalled();
  });

  it('사용량 기록이 확인되지 않으면 결과는 돌려주되 그 뒤 호출은 하지 않고 넘긴다', async () => {
    const { ctx, usage } = await ctxOf(1, () => okResult('{}'));
    usage.record = vi.fn(async () => false);
    const call = { prompt: 'p', schemaName: 's', schema: {}, images: [] };
    await expect(guardedRun(ctx, HEADER_RUN, call)).resolves.toMatchObject({ ok: true, text: '{}', recordFailed: true });
    expect(ctx.recordFailed).toBe(true);
    await expect(guardedRun(ctx, HEADER_RUN, call)).resolves.toMatchObject({ ok: false, stop: 'yield' });
    expect(usage.check).toHaveBeenCalledTimes(1);
  });

  it('한도 확인을 기다리는 사이 다른 일꾼이 기록 실패를 알았으면 제공사를 부르지 않는다', async () => {
    const { ctx, usage } = await ctxOf(1, () => okResult('{}'));
    usage.check = vi.fn(async () => { ctx.recordFailed = true; return { ok: true as const }; });
    const call = { prompt: 'p', schemaName: 's', schema: {}, images: [] };
    await expect(guardedRun(ctx, HEADER_RUN, call)).resolves.toMatchObject({ ok: false, stop: 'yield' });
    expect(usage.callers.openai).not.toHaveBeenCalled();
  });

  it('저장한 결과 읽기 — 글 · 못 함 · 없음', () => {
    expect(savedRaw({ a: { raw: 'x' } }, 'a')).toEqual({ raw: 'x' });
    expect(savedRaw({ a: { failed: true } }, 'a')).toEqual({ raw: null });
    expect(savedRaw({ a: 'x' }, 'a')).toBeNull();
    expect(savedRaw({}, 'a')).toBeNull();
  });
});

describe('runHeader', () => {
  it('읽으면 저장하고, 저장된 것이 있으면 다시 부르지 않는다', async () => {
    const raw = JSON.stringify({ school: '검증중', year: 2025, grade_number: 2, semester: 1, exam: '중간', subject: null });
    const { ctx, usage } = await ctxOf(1, () => okResult(raw));
    await expect(runHeader(ctx)).resolves.toMatchObject({ ok: true, value: { year: 2025, exam: '중간' } });
    await expect(runHeader(ctx)).resolves.toMatchObject({ ok: true, value: { year: 2025 } });
    expect(usage.callers.openai).toHaveBeenCalledTimes(1);
  });

  it('읽기 실패는 null 로 넘어가고 실패를 적어 둔다', async () => {
    const { ctx } = await ctxOf(1, () => FAIL);
    await expect(runHeader(ctx)).resolves.toEqual({ ok: true, value: null });
    expect(ctx.batches[PROGRESS_KEYS.header]).toEqual({ failed: true });
  });
});

describe('runTranscribe', () => {
  it('묶음마다 부르고 저장하며, 저장해 둔 묶음은 건너뛴다', async () => {
    const { ctx, rpc, usage } = await ctxOf(4, ocrFor(pagesInPrompt));
    const key0 = batchKey(0, [1, 2, 3]);
    ctx.batches[key0] = { pages: [1, 2, 3], raw: ocrRaw([ocrItem(1, 1)]) };
    const res = await runTranscribe(ctx, META);
    expect(res.ok).toBe(true);
    expect(usage.callers.openai).toHaveBeenCalledTimes(1);
    expect(rpc.calls.filter((c) => c.fn === 'auto_ingest_save_progress').map((c) => c.args.p_key)).toEqual([batchKey(1, [3, 4])]);
  });

  it('응답을 못 읽으면 read_failed, 저장하지 않는다', async () => {
    const { ctx, rpc } = await ctxOf(2, () => okResult('not json'));
    await expect(runTranscribe(ctx, META)).resolves.toEqual({ ok: false, stop: 'read_failed' });
    expect(rpc.calls).toHaveLength(0);
  });

  it('한도에 걸리면 쉼으로 멈춘다', async () => {
    const { ctx, usage } = await ctxOf(2, () => okResult('{}'));
    usage.check = async () => ({ ok: false, code: 'auto_ingest_paused' });
    await expect(runTranscribe(ctx, META)).resolves.toEqual({ ok: false, stop: 'auto_ingest_paused' });
  });
});
