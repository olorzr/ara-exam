import { describe, expect, it } from 'vitest';
import type { AiCallRequest, AiCallResult } from '@/lib/ai/server/callTypes';
import { parseDraft } from './draft-schema';
import { parseJobRow } from './job-row';
import { runJob, type PipelineDeps } from './pipeline';
import { fakeRpc, fakeStore, fakeUsage, ocrItem, ocrRaw, okResult } from './pipeline-test-kit';
import { HEADER_SCHEMA_NAME } from './header';
import { PROOF_SCHEMA_NAME } from './proof';
import { SAMPLE_IDENTITY, sampleJobRow } from './test-fixtures';
import type { AutoIngestJob } from './types';

const ANALYSIS = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const HEADER_OK = JSON.stringify({ school: '검증중학교', year: 2025, grade_number: 2, semester: 1, exam: '중간', subject: null });
const PROOF_OK = JSON.stringify({
  edits: [], marks: [{ number: 1, marked_choice: 2, mark: 'correct', corrected_answer: null }], notes: [],
});

function jobOf(over: Record<string, unknown> = {}): AutoIngestJob {
  const job = parseJobRow(sampleJobRow(over));
  if (!job) throw new Error('견본 작업 행이 깨짐');
  return job;
}

function model(header = HEADER_OK, transcribe: string | null = ocrRaw([ocrItem(1, 1), ocrItem(2, 1)],
  [{ number: 1, marked_choice: 2, mark: 'correct', corrected_answer: null }])) {
  return (req: AiCallRequest): AiCallResult => {
    if (req.schemaName === HEADER_SCHEMA_NAME) return okResult(header);
    if (req.schemaName === PROOF_SCHEMA_NAME) return okResult(PROOF_OK);
    return transcribe === null ? { ok: false, code: 'invalid_output', model: 'm', usage: null } : okResult(transcribe);
  };
}

async function setup(rpcAnswers: Record<string, unknown> = {}, m = model(), analysisId = ANALYSIS) {
  const rpc = fakeRpc(rpcAnswers);
  const deps: PipelineDeps = {
    client: rpc.client, store: await fakeStore(1, analysisId), textbooks: async () => [], usage: fakeUsage(m),
    now: () => 0,
  };
  return { rpc, deps };
}

const FAR = 10_000_000;

describe('runJob', () => {
  it('사진 → 초안 → 확인대기, 이름 칸은 finish 전에 저장하고 은행 쪽은 부르지 않는다', async () => {
    const { rpc, deps } = await setup();
    await expect(runJob(jobOf(), FAR, deps)).resolves.toEqual({ kind: 'drafted', transition: { status: '확인대기', reason: null } });
    const fns = rpc.calls.map((c) => c.fn);
    expect(fns.every((f) => f.startsWith('auto_ingest_'))).toBe(true);
    expect(fns.at(-1)).toBe('auto_ingest_finish_draft');
    const keys = rpc.calls.filter((c) => c.fn === 'auto_ingest_save_progress').map((c) => c.args.p_key);
    expect(keys).toEqual(['header', 't0-1', 'proof-1-1-1', 'names']);
    const draft = rpc.calls.at(-1)?.args.p_draft;
    expect(parseDraft(draft, SAMPLE_IDENTITY)).toMatchObject({ ok: true });
    expect(draft).toMatchObject({ problems: [{ number: 1, answer: '2' }, { number: 2, answer: null }] });
  });

  it('전사가 이어 적은 작품명(A · B)·동의어 후보를 읽어도 초안으로 간다 — read_failed 로 가지 않는다(코덱스 5R, 동의어는 서버가 합친다)', async () => {
    const passage = { ...ocrItem(0, 1), kind: 'passage', ref: 'P1', number: null, stem_html: '', choices: [], html: '<p>지문</p>',
      works: [{ label: '', title: '봄봄 · 동백꽃', author: '김유정' }, { label: '', title: '두터비 파리를 물고', author: '' }] };
    const q1 = { ...ocrItem(1, 1), passage_ref: 'P1', works: [{ label: '', title: '봄봄 · 동백꽃', author: '' }] };
    const m = model(HEADER_OK, ocrRaw([passage, q1, ocrItem(2, 1)], [{ number: 1, marked_choice: 2, mark: 'correct', corrected_answer: null }]));
    const { rpc, deps } = await setup({}, m);
    await expect(runJob(jobOf(), FAR, deps)).resolves.toEqual({ kind: 'drafted', transition: { status: '확인대기', reason: null } });
    expect(rpc.calls.some((c) => c.fn === 'auto_ingest_fail')).toBe(false);
    const draft = rpc.calls.at(-1)?.args.p_draft as { passages: { works: { title: string }[] }[] };
    // 전사 읽기(problem-ocr)가 이미 은행 규칙으로 나눈다 — 나머지(동의어·8편 넘침)는 finish_draft 가 맞춘다
    expect(draft.passages[0].works.map((w) => w.title)).toEqual(['봄봄', '동백꽃', '두터비 파리를 물고']);
  });

  it('머리글이 분석과 다르면 header_mismatch 로 닫는다', async () => {
    const wrong = JSON.stringify({ school: null, year: 2024, grade_number: 2, semester: 1, exam: '중간', subject: null });
    const { rpc, deps } = await setup({}, model(wrong));
    await expect(runJob(jobOf(), FAR, deps)).resolves.toMatchObject({ kind: 'failed', reason: 'header_mismatch' });
    expect(rpc.calls.at(-1)).toMatchObject({ fn: 'auto_ingest_fail', args: { p_reason: 'header_mismatch' } });
  });

  it('올리기가 그 분석의 것이 아니면 read_failed', async () => {
    const { rpc, deps } = await setup({}, model(), 'ffffffff-ffff-4fff-8fff-ffffffffffff');
    await expect(runJob(jobOf(), FAR, deps)).resolves.toMatchObject({ kind: 'failed', reason: 'read_failed' });
    expect(rpc.calls).toHaveLength(1);
  });

  it('시간이 모자라면 다음 실행에 넘긴다', async () => {
    const { rpc, deps } = await setup();
    await expect(runJob(jobOf(), 1_000, deps)).resolves.toEqual({ kind: 'yielded' });
    expect(rpc.calls.map((c) => c.fn)).toEqual(['auto_ingest_yield']);
  });

  it('크레딧 90% 면 쉼으로 닫는다', async () => {
    const { rpc, deps } = await setup();
    if (deps.usage) deps.usage.check = async () => ({ ok: false, code: 'auto_ingest_paused' });
    await expect(runJob(jobOf(), FAR, deps)).resolves.toMatchObject({ kind: 'failed', reason: 'auto_ingest_paused' });
    expect(rpc.calls.at(-1)?.args.p_reason).toBe('auto_ingest_paused');
  });

  it('임대를 잃으면 아무것도 바꾸지 않고 끝낸다', async () => {
    const { rpc, deps } = await setup({ auto_ingest_save_progress: false });
    await expect(runJob(jobOf(), FAR, deps)).resolves.toEqual({ kind: 'lease_lost' });
    expect(rpc.calls.map((c) => c.fn)).toEqual(['auto_ingest_save_progress']);
  });

  it('문항을 하나도 못 읽으면 read_failed, 예외도 read_failed', async () => {
    const empty = await setup({}, model(HEADER_OK, ocrRaw([])));
    await expect(runJob(jobOf(), FAR, empty.deps)).resolves.toMatchObject({ kind: 'failed', reason: 'read_failed' });
    const thrown = await setup();
    thrown.deps.store = { readUpload: async () => { throw new Error('boom'); }, download: async () => null };
    await expect(runJob(jobOf(), FAR, thrown.deps)).resolves.toMatchObject({ kind: 'failed', reason: 'read_failed' });
  });

  it('임대 표지가 없으면 손대지 않는다', async () => {
    const { rpc, deps } = await setup();
    await expect(runJob(jobOf({ lease_token: null }), FAR, deps)).resolves.toEqual({ kind: 'error', code: 'no_lease' });
    expect(rpc.calls).toHaveLength(0);
  });

  it('그 사이 은행에 들어왔으면 건너뜀', async () => {
    const { deps } = await setup({ auto_ingest_finish_draft: { ok: false, code: 'already_in_bank' } });
    await expect(runJob(jobOf(), FAR, deps)).resolves.toMatchObject({ kind: 'failed', reason: 'already_in_bank' });
  });
});
