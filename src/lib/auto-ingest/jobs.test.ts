import { describe, expect, it, vi } from 'vitest';
import type { ExamSchemaClient } from '@/lib/supabase';
import {
  claimJobs, commitJob, discardJob, failJob, finishDraft, markNotified, readJob, readReadyCard, saveProgress, sweepJobs,
  updateDraft, yieldJob,
} from './jobs';
import { parseJobRow } from './job-row';
import type { AutoIngestRpcClient } from './rpc';
import { sampleDraft, sampleJobRow } from './test-fixtures';

type Reply = { data: unknown; error: { code?: string; message?: string; details?: string } | null };

/** 답을 차례로 내는 mock 클라이언트 */
function mockClient(...replies: Reply[]) {
  const rpc = vi.fn(async () => replies.shift() ?? { data: null, error: null });
  return { client: { rpc } satisfies AutoIngestRpcClient, rpc };
}
const ok = (data: unknown): Reply => ({ data, error: null });
const actor = { jobId: 'j1', actorId: 'u1', isAdmin: false };
const job = parseJobRow(sampleJobRow())!;

describe('크론 쪽', () => {
  it('claimJobs 는 행을 읽고, 하나라도 틀리면 bad_response', async () => {
    const { client, rpc } = mockClient(ok([sampleJobRow()]));
    const r = await claimJobs(client, 2);
    expect(r.ok && r.value[0].leaseToken).toBe('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
    expect(rpc).toHaveBeenCalledWith('auto_ingest_claim', { p_limit: 2 });
    await expect(claimJobs(mockClient(ok([{ id: 1 }])).client)).resolves.toEqual({ ok: false, code: 'bad_response' });
  });

  it('saveProgress·yieldJob — false 는 lease_lost, 열쇠가 틀리면 부르지 않는다', async () => {
    await expect(saveProgress(mockClient(ok(true)).client, 'j', 't', 'b1', { x: 1 })).resolves.toEqual({ ok: true, value: true });
    await expect(saveProgress(mockClient(ok(false)).client, 'j', 't', 'b1', 1)).resolves.toEqual({ ok: false, code: 'lease_lost' });
    const { client, rpc } = mockClient();
    await expect(saveProgress(client, 'j', 't', 'Bad Key', 1)).resolves.toEqual({ ok: false, code: 'invalid_argument' });
    expect(rpc).not.toHaveBeenCalled();
    await expect(yieldJob(mockClient(ok(false)).client, 'j', 't')).resolves.toEqual({ ok: false, code: 'lease_lost' });
  });

  it('finishDraft 는 보내기 전에 모양·정체를 본다', async () => {
    const bad = sampleDraft();
    bad.source.year = 2024;
    const { client, rpc } = mockClient();
    await expect(finishDraft(client, job, 't', bad)).resolves.toEqual({ ok: false, code: 'bad_draft', part: 'source' });
    expect(rpc).not.toHaveBeenCalled();
    const good = mockClient(ok({ ok: true, status: '확인대기', reason: null }));
    await expect(finishDraft(good.client, job, 't', sampleDraft())).resolves.toEqual({ ok: true, value: { status: '확인대기', reason: null } });
    expect(good.rpc).toHaveBeenCalledWith('auto_ingest_finish_draft', { p_job_id: job.id, p_token: 't', p_draft: sampleDraft() });
  });

  it('finishDraft 는 이어 적은 작품명·같은 열쇠 둘을 거르지 않는다(서버가 맞춘다), updateDraft 는 거른다(코덱스 5R)', async () => {
    const joined = sampleDraft();
    joined.passages[0].works[0].title = '동백꽃 · 봄봄';
    joined.problems[0].workTitles = ['동백꽃 · 봄봄'];
    const fin = mockClient(ok({ ok: true, status: '확인대기', reason: null }));
    await expect(finishDraft(fin.client, job, 't', joined)).resolves.toMatchObject({ ok: true });
    const spaced = sampleDraft();
    spaced.passages[0].works.push({ label: '', title: '동백 꽃', author: '' });
    const fin2 = mockClient(ok({ ok: true, status: '확인대기', reason: null }));
    await expect(finishDraft(fin2.client, job, 't', spaced)).resolves.toMatchObject({ ok: true });
    const upd = mockClient();
    const actor = { jobId: job.id, actorId: job.ownerId, isAdmin: false };
    await expect(updateDraft(upd.client, actor, 1, joined)).resolves.toEqual({ ok: false, code: 'bad_draft', part: 'work_split' });
    await expect(updateDraft(upd.client, actor, 1, spaced)).resolves.toEqual({ ok: false, code: 'bad_draft', part: 'work_dupes' });
    expect(upd.rpc).not.toHaveBeenCalled();
  });

  it('failJob · sweepJobs · markNotified', async () => {
    await expect(failJob(mockClient(ok({ ok: true, status: '보류', reason: 'header_mismatch' })).client, 'j', 't', 'header_mismatch'))
      .resolves.toEqual({ ok: true, value: { status: '보류', reason: 'header_mismatch' } });
    await expect(failJob(mockClient(ok({ ok: false, code: 'lease_lost' })).client, 'j', 't', 'read_failed'))
      .resolves.toEqual({ ok: false, code: 'lease_lost' });
    await expect(sweepJobs(mockClient(ok({ canceled: 0, expired: 1, retried: 0, failed: 0 })).client))
      .resolves.toEqual({ ok: true, value: { canceled: 0, expired: 1, retried: 0, failed: 0 } });
    await expect(markNotified(mockClient(ok(false)).client, 'j')).resolves.toEqual({ ok: true, value: false });
  });

  it('함수가 없으면 missing_function(자동 적재 꺼짐)', async () => {
    await expect(sweepJobs(mockClient({ data: null, error: { code: 'PGRST202' } }).client))
      .resolves.toEqual({ ok: false, code: 'missing_function' });
  });
});

describe('확인 화면 쪽', () => {
  it('updateDraft 는 새 판 번호', async () => {
    const { client, rpc } = mockClient(ok({ ok: true, rev: 4 }));
    await expect(updateDraft(client, actor, 3, sampleDraft())).resolves.toEqual({ ok: true, value: 4 });
    expect(rpc).toHaveBeenCalledWith('auto_ingest_update_draft',
      { p_job_id: 'j1', p_actor: 'u1', p_is_admin: false, p_rev: 3, p_draft: sampleDraft() });
    await expect(updateDraft(mockClient(ok({ ok: false, code: 'stale_rev' })).client, actor, 1, sampleDraft()))
      .resolves.toEqual({ ok: false, code: 'stale_rev' });
  });

  it('commitJob — 출처 id · 거절 코드 · 닮은 작품명', async () => {
    const T = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
    const { client, rpc } = mockClient(ok({ ok: true, source_id: 's1' }));
    await expect(commitJob(client, actor, 2, T)).resolves.toEqual({ ok: true, value: 's1' });
    expect(rpc).toHaveBeenCalledWith('auto_ingest_commit', { p_job_id: 'j1', p_actor: 'u1', p_is_admin: false, p_rev: 2, p_token: T });
    await expect(commitJob(mockClient(ok({ ok: false, code: 'busy' })).client, actor, 2, T)).resolves.toEqual({ ok: false, code: 'busy' });
    await expect(commitJob(mockClient(ok({ ok: false, code: 'confirm_lost' })).client, actor, 2, T))
      .resolves.toEqual({ ok: false, code: 'confirm_lost' });
    await expect(commitJob(mockClient({ data: null, error: { code: '40P01', message: 'deadlock' } }).client, actor, 2, T))
      .resolves.toEqual({ ok: false, code: 'busy' });
    const similar = await commitJob(mockClient({ data: null, error: { code: 'P0001', message: 'auto_ingest_similar_title',
      details: '[{"title":"a","similar":"b","author":"","reason":"r"}]' } }).client, actor, 2, T);
    expect(similar).toEqual({ ok: false, code: 'similar_title', suspects: [{ title: 'a', similar: 'b', author: '', reason: 'r' }] });
  });

  it('discardJob', async () => {
    await expect(discardJob(mockClient(ok({ ok: true, status: '버림' })).client, actor)).resolves.toEqual({ ok: true, value: '버림' });
    await expect(discardJob(mockClient(ok({ ok: false, code: 'forbidden' })).client, actor)).resolves.toEqual({ ok: false, code: 'forbidden' });
  });

  it('readReadyCard — 없으면 null', async () => {
    await expect(readReadyCard(mockClient(ok(null)).client, 'j')).resolves.toEqual({ ok: true, value: null });
    await expect(readReadyCard(mockClient(ok({ status: '확인대기' })).client, 'j')).resolves.toEqual({ ok: false, code: 'bad_response' });
  });
});

describe('readJob', () => {
  /** from().select().eq().maybeSingle() 만 흉내 낸다 */
  function tableClient(reply: Reply) {
    const eq = vi.fn(() => ({ maybeSingle: async () => reply }));
    const from = vi.fn(() => ({ select: () => ({ eq }) }));
    return { client: { from } as unknown as ExamSchemaClient, from, eq };
  }

  it('행을 읽고 없으면 null', async () => {
    const t = tableClient(ok(sampleJobRow()));
    const r = await readJob(t.client, 'j');
    expect(r.ok && r.value?.id).toBe('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    expect(t.from).toHaveBeenCalledWith('auto_ingest_jobs');
    expect(t.eq).toHaveBeenCalledWith('id', 'j');
    await expect(readJob(tableClient(ok(null)).client, 'j')).resolves.toEqual({ ok: true, value: null });
    await expect(readJob(tableClient({ data: null, error: { code: '42501' } }).client, 'j')).resolves.toEqual({ ok: false, code: 'denied' });
  });
});
