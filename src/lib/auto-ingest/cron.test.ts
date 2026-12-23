// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { bearerMatches, DRAFT_READY_PATH, notifyDraftReady, runCronTick, type CronDeps } from './cron';
import { fakeRpc, fakeStore, fakeUsage, okResult } from './pipeline-test-kit';
import { sampleDraft, sampleJobRow } from './test-fixtures';

const SWEEP = { canceled: 0, expired: 1, retried: 0, failed: 0 };
const J1 = '11111111-1111-4111-8111-111111111111';
const J2 = '22222222-2222-4222-8222-222222222222';

describe('bearerMatches', () => {
  it('Bearer + 같은 값만 통과', () => {
    expect(bearerMatches('Bearer s3cret', 's3cret')).toBe(true);
    expect(bearerMatches('Bearer s3cre', 's3cret')).toBe(false);
    expect(bearerMatches('s3cret', 's3cret')).toBe(false);
    expect(bearerMatches(null, 's3cret')).toBe(false);
    expect(bearerMatches('Bearer ', '')).toBe(false);
  });
});

describe('notifyDraftReady', () => {
  it('공유 비밀·작업 id 를 싣고, reached 일 때만 true', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: true, reached: true, reason: null })));
    await expect(notifyDraftReady('j1', 'http://ara/', 'sec', fetchImpl)).resolves.toBe(true);
    expect(fetchImpl).toHaveBeenCalledWith(`http://ara${DRAFT_READY_PATH}`, expect.objectContaining({
      method: 'POST', body: JSON.stringify({ jobId: 'j1' }), headers: expect.objectContaining({ authorization: 'Bearer sec' }),
    }));
  });

  it('꺼짐·못 닿음·오류 상태·던짐은 false', async () => {
    const reply = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
    await expect(notifyDraftReady('j', 'http://a', 's', reply({ ok: false, off: true }))).resolves.toBe(false);
    await expect(notifyDraftReady('j', 'http://a', 's', reply({ ok: true, reached: false }))).resolves.toBe(false);
    await expect(notifyDraftReady('j', 'http://a', 's', reply({ ok: false }, 503))).resolves.toBe(false);
    await expect(notifyDraftReady('j', 'http://a', 's', vi.fn(async () => { throw new Error('x'); }))).resolves.toBe(false);
  });
});

const ANALYSIS = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function memoryBank(ok = true) {
  return { put: vi.fn(async () => ok) };
}

async function depsWith(answers: Record<string, unknown>, unnotified: string[] = [], reached = true, bank = memoryBank()) {
  const rpc = fakeRpc({
    auto_ingest_sweep: SWEEP, auto_ingest_mark_notified: true, auto_ingest_claim_notify: unnotified,
    auto_ingest_claim_assets: [], auto_ingest_assets_done: true, ...answers,
  });
  const notify = vi.fn<(id: string) => Promise<boolean>>(async () => reached);
  const deps: CronDeps = {
    client: rpc.client,
    pipeline: {
      client: rpc.client, store: await fakeStore(1, 'other'), textbooks: async () => [], usage: fakeUsage(() => okResult('{}')),
    },
    assets: { photos: await fakeStore(1, ANALYSIS), bank },
    notify,
  };
  return { rpc, deps, notify, bank };
}

describe('runCronTick', () => {
  it('정리 → 집기 → 파이프라인 → 알리지 못한 작업 알림 · 닿은 것만 표시', async () => {
    const { rpc, deps, notify } = await depsWith({ auto_ingest_claim: [sampleJobRow()] }, [J1, J2]);
    notify.mockImplementation(async (id: string) => id === J1);
    const summary = await runCronTick(deps);
    expect(summary).toMatchObject({ sweep: SWEEP, notified: 1, errors: [] });
    expect(summary.job).toMatchObject({ outcome: 'failed', reason: 'read_failed' });
    const fns = rpc.calls.map((c) => c.fn);
    expect(fns.slice(0, 3)).toEqual(['auto_ingest_sweep', 'auto_ingest_claim_assets', 'auto_ingest_claim']);
    expect(rpc.calls.find((c) => c.fn === 'auto_ingest_claim_assets')?.args).toEqual({ p_limit: 2 });
    expect(rpc.calls.find((c) => c.fn === 'auto_ingest_claim_notify')?.args).toEqual({ p_limit: 5 });
    expect(rpc.calls.find((c) => c.fn === 'auto_ingest_claim')?.args).toEqual({ p_limit: 1 });
    expect(rpc.calls.filter((c) => c.fn === 'auto_ingest_mark_notified').map((c) => c.args.p_job_id)).toEqual([J1]);
  });

  it('넣은 뒤 못 다 올린 작업을 집어 다시 올리고 assets_done', async () => {
    const pending = [sampleJobRow({ id: J1, status: '완료', draft: sampleDraft(), assets_pending: true, assets_attempts: 1, assets_token: J2 })];
    const ok = await depsWith({ auto_ingest_claim: [], auto_ingest_claim_assets: pending });
    expect(await runCronTick(ok.deps)).toMatchObject({ assets: 1, errors: [] });
    expect(ok.bank.put).toHaveBeenCalledTimes(2);
    expect(ok.rpc.calls.find((c) => c.fn === 'auto_ingest_assets_done')?.args).toEqual({ p_job_id: J1, p_token: J2 });
  });

  it('다시 올리기도 실패하면 assets_done 없이 적고 넘어간다(다음 시도는 SQL 이 미룬다)', async () => {
    const pending = [sampleJobRow({ id: J1, status: '완료', draft: sampleDraft(), assets_pending: true })];
    const failed = await depsWith({ auto_ingest_claim: [], auto_ingest_claim_assets: pending }, [], true, memoryBank(false));
    expect(await runCronTick(failed.deps)).toMatchObject({ assets: 0, errors: ['assets_failed:1'] });
    expect(failed.rpc.calls.some((c) => c.fn === 'auto_ingest_assets_done')).toBe(false);
    const broken = await depsWith({ auto_ingest_claim: [], auto_ingest_claim_assets: null });
    expect(await runCronTick(broken.deps)).toMatchObject({ assets: 0, errors: ['claim_assets:bad_response'] });
  });

  it('알림 집기가 실패하면 적고 끝낸다', async () => {
    const { deps, notify } = await depsWith({ auto_ingest_claim: [], auto_ingest_claim_notify: null });
    expect(await runCronTick(deps)).toMatchObject({ notified: 0, errors: ['claim_notify:bad_response'] });
    expect(notify).not.toHaveBeenCalled();
  });

  it('알림 설정이 없으면(notify null) 알릴 작업을 집지 않는다', async () => {
    const { rpc, deps } = await depsWith({ auto_ingest_claim: [] }, [J1]);
    expect(await runCronTick({ ...deps, notify: null })).toMatchObject({ notified: 0, errors: [] });
    expect(rpc.calls.some((c) => c.fn === 'auto_ingest_claim_notify')).toBe(false);
  });

  it('집을 작업이 없으면 알림만, 정리 실패는 적고 계속한다', async () => {
    const { deps } = await depsWith({ auto_ingest_claim: [], auto_ingest_sweep: null });
    const summary = await runCronTick(deps);
    expect(summary).toMatchObject({ sweep: null, job: null, notified: 0, errors: ['sweep:bad_response'] });
  });
});
