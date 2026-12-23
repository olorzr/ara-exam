import { describe, expect, it } from 'vitest';
import type { StepContext } from './pipeline-steps';
import { photoBase } from './owner-readings';
import { fakePages, fakeRpc, fakeUsage, ocrItem, ocrRaw, okResult, type FakeModel } from './pipeline-test-kit';
import {
  combineProofs, planProofChunks, PROOF_CHUNK_PAGES, proofBaseKey, proofChunkKey, proofImages, runProof,
} from './proof-steps';
import type { ProofResult } from './proof';
import { PROOF_RUN } from './runs';
import { parseBatchOutput } from './transcribe';

const FAIL = { ok: false as const, code: 'invalid_output' as const, model: 'm', usage: null };
const mark = (n: number) => ({ markedChoice: n, mark: 'correct' as const, correctedAnswer: null });

async function ctxOf(pageCount: number, model: FakeModel, over: Partial<StepContext> = {}) {
  const rpc = fakeRpc();
  const usage = fakeUsage(model);
  const ctx: StepContext = {
    client: rpc.client, jobId: 'job', token: 'tok', ownerId: 'owner', batches: {}, pages: await fakePages(pageCount),
    deadlineMs: 10_000_000, now: () => 0, usage, ...over,
  };
  return { ctx, rpc, usage };
}

const proofRaw = (n: number) => JSON.stringify({
  edits: [], marks: [{ number: n, essay: false, marked_choice: 2, mark: 'correct', corrected_answer: null }], notes: [' 메모 ', '  '],
});

describe('planProofChunks · proofChunkKey', () => {
  it('쪽을 PROOF_CHUNK_PAGES 씩 겹치지 않게 나눈다', () => {
    expect(PROOF_CHUNK_PAGES).toBe(8);
    expect(planProofChunks(3)).toEqual([{ first: 1, last: 3 }]);
    expect(planProofChunks(17)).toEqual([{ first: 1, last: 8 }, { first: 9, last: 16 }, { first: 17, last: 17 }]);
    expect(planProofChunks(0)).toEqual([]);
    expect(proofChunkKey(1, { first: 9, last: 16 })).toBe('proof-2-9-16');
  });
});

describe('combineProofs', () => {
  const one = (marks: Array<[string, number]>, notes: string[] = []): ProofResult => ({
    edits: [{ target: 'Q1', field: 'html', choice: null, find: 'a', replace: 'b' }],
    marks: new Map(marks.map(([k, n]) => [k, mark(n)])), notes,
  });

  it('고침·메모를 잇고 같은 자리에 다른 표식이면 비워 알리며, 못 한 묶음의 쪽을 적는다', () => {
    const got = combineProofs([
      { range: { first: 1, last: 2 }, proof: one([['1', 2], ['2', 5]], ['가']) },
      { range: { first: 3, last: 4 }, proof: null },
      { range: { first: 5, last: 5 }, proof: one([['1', 4], ['2', 5], ['서술형 1', 3]], ['나']) },
    ]);
    expect(got?.edits).toHaveLength(2);
    expect(got?.marks.has('1')).toBe(false);
    expect(got?.markConflicts).toEqual(['1']);
    expect(got?.marks.get('2')).toEqual(mark(5));
    expect(got?.marks.get('서술형 1')).toEqual(mark(3));
    expect(got?.notes).toEqual(['가', '나']);
    expect(got?.missingPages).toEqual([3, 4]);
  });

  it('모든 묶음을 못 했으면 null', () => {
    expect(combineProofs([{ range: { first: 1, last: 8 }, proof: null }])).toBeNull();
    expect(combineProofs([])).toBeNull();
  });
});

describe('runProof', () => {
  const batch = parseBatchOutput({ pages: [1, 9], raw: ocrRaw([ocrItem(1, 1), ocrItem(9, 9)]) });
  const batches = batch ? [batch] : [];
  const baseOf = (bs: typeof batches, first: number, last: number) => proofBaseKey(photoBase(bs).merged, { first, last });

  it('묶음마다 클로드로 부르고 묶음 열쇠에 저장한다(메모는 다듬는다)', async () => {
    const { ctx, usage } = await ctxOf(9, (req) => okResult(proofRaw(req.prompt.includes('9쪽부터') ? 9 : 1)));
    const res = await runProof(ctx, batches);
    expect(res.ok && res.value?.marks.get('1')).toMatchObject({ markedChoice: 2 });
    expect(res.ok && res.value?.marks.get('9')).toMatchObject({ markedChoice: 2 });
    expect(res.ok && res.value?.notes).toEqual(['메모', '메모']);
    expect(usage.callers.claude).toHaveBeenCalledTimes(2);
    const calls = (usage.callers.claude as unknown as { mock: { calls: Array<[{ images: string[] }]> } }).mock.calls;
    expect(calls.map((c) => c[0].images.length)).toEqual([8, 1]);
    expect(ctx.batches['proof-1-1-8']).toEqual({ raw: proofRaw(1), base: baseOf(batches, 1, 8) });
    expect(ctx.batches['proof-2-9-9']).toEqual({ raw: proofRaw(9), base: baseOf(batches, 9, 9) });
  });

  it('같은 바탕에 받은 저장 묶음만 다시 쓴다 — 바탕이 바뀌었거나 지문이 없으면(옛 한 번 교정 포함) 다시 교정한다(코덱스 18R)', async () => {
    const saved = await ctxOf(2, () => FAIL, { batches: { 'proof-1-1-2': { raw: proofRaw(1), base: baseOf([], 1, 2) } } });
    await expect(runProof(saved.ctx, [])).resolves.toMatchObject({ ok: true });
    expect(saved.usage.callers.claude).not.toHaveBeenCalled();
    const moved = await ctxOf(9, () => okResult(proofRaw(1)), { batches: { 'proof-1-1-8': { raw: proofRaw(1), base: baseOf([], 1, 8) } } });
    await runProof(moved.ctx, batches);
    expect(moved.usage.callers.claude).toHaveBeenCalledTimes(2);
    expect(moved.ctx.batches['proof-1-1-8']).toEqual({ raw: proofRaw(1), base: baseOf(batches, 1, 8) });
    const legacy = await ctxOf(2, () => FAIL, { batches: { proof: { raw: proofRaw(1) }, 'proof-1-1-2': { raw: proofRaw(1) } } });
    await runProof(legacy.ctx, []);
    expect(legacy.usage.callers.claude).toHaveBeenCalledTimes(1);
  });

  it('묶음이 덮지 않는 쪽의 표식·고칠 곳은 버린다(새로 받은 것도 저장해 둔 것도)', async () => {
    const stray = JSON.stringify({
      edits: [{ target: 'Q9', field: 'html', choice: null, find: '9번', replace: '아홉', reason: '' }],
      marks: [{ number: 9, essay: false, marked_choice: 4, mark: 'correct', corrected_answer: null }], notes: [],
    });
    const fresh = await ctxOf(9, (req) => (req.prompt.includes('9쪽부터') ? FAIL : okResult(stray)));
    const res = await runProof(fresh.ctx, batches);
    expect(res.ok && res.value?.marks.has('9')).toBe(false);
    expect(res.ok && res.value?.edits).toEqual([]);
    const cached = await ctxOf(9, () => FAIL, {
      batches: { 'proof-1-1-8': { raw: stray, base: baseOf(batches, 1, 8) }, 'proof-2-9-9': { failed: true, base: baseOf(batches, 9, 9) } },
    });
    const again = await runProof(cached.ctx, batches);
    expect(again.ok && again.value?.marks.has('9')).toBe(false);
    expect(cached.usage.callers.claude).not.toHaveBeenCalled();
  });

  it('한 묶음 읽기 실패는 그 묶음만 못 함으로 적고 넘어간다', async () => {
    const { ctx } = await ctxOf(9, (req) => (req.prompt.includes('9쪽부터') ? FAIL : okResult(proofRaw(1))));
    const res = await runProof(ctx, []);
    expect(res.ok && res.value?.missingPages).toEqual([9]);
    expect(ctx.batches['proof-2-9-9']).toEqual({ failed: true, base: baseOf([], 9, 9) });
  });

  it('모두 실패면 null, 쉼은 그대로 멈춘다', async () => {
    const { ctx } = await ctxOf(1, () => FAIL);
    await expect(runProof(ctx, [])).resolves.toEqual({ ok: true, value: null });
    const paused = await ctxOf(1, () => ({ ok: false, code: 'academy_credit_exhausted', model: 'm', usage: null }));
    await expect(runProof(paused.ctx, [])).resolves.toEqual({ ok: false, stop: 'auto_ingest_paused' });
  });

  it('시간이 모자라면 다음 묶음을 부르지 않고 넘긴다(앞 묶음은 저장돼 있다)', async () => {
    let t = 0;
    const { ctx, usage } = await ctxOf(9, () => { t = 10_000_000; return okResult(proofRaw(1)); }, { now: () => t });
    await expect(runProof(ctx, [])).resolves.toEqual({ ok: false, stop: 'yield' });
    expect(usage.callers.claude).toHaveBeenCalledTimes(1);
    expect(ctx.batches['proof-1-1-8']).toBeDefined();
    expect(PROOF_RUN.timeoutMs).toBeLessThanOrEqual(280_000);
  });

  it('교정용 사진은 장마다 data URL', async () => {
    const urls = await proofImages(await fakePages(2));
    expect(urls?.every((u) => u.startsWith('data:image/jpeg;base64,'))).toBe(true);
  });
});
