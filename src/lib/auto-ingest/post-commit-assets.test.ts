// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { parseJobRow } from './job-row';
import { fakeRpc, fakeStore } from './pipeline-test-kit';
import { ASSETS_BATCH, publishJobAssets, publishPendingAssets } from './post-commit-assets';
import { sampleDraft, sampleJobRow } from './test-fixtures';

const ANALYSIS = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const J1 = '11111111-1111-4111-8111-111111111111';
const TOKEN = '22222222-2222-4222-8222-222222222222';
const row = (over: Record<string, unknown> = {}) =>
  sampleJobRow({ id: J1, status: '완료', draft: sampleDraft(), assets_pending: true, assets_token: TOKEN, ...over });

async function deps(answers: Record<string, unknown> = {}, putOk = true) {
  const rpc = fakeRpc({ auto_ingest_assets_done: true, auto_ingest_claim_assets: [], ...answers });
  const bank = { put: vi.fn(async () => putOk) };
  return { rpc, bank, d: { rpc: rpc.client, assets: { photos: await fakeStore(1, ANALYSIS), bank } } };
}

describe('publishJobAssets', () => {
  it('다 올린 뒤에만 assets_done', async () => {
    const job = parseJobRow(row());
    if (!job) throw new Error('견본이 틀렸다');
    const ok = await deps();
    expect(await publishJobAssets(job, TOKEN, ok.d)).toBe(true);
    expect(ok.rpc.calls).toEqual([{ fn: 'auto_ingest_assets_done', args: { p_job_id: J1, p_token: TOKEN } }]);
    const failed = await deps({}, false);
    expect(await publishJobAssets(job, TOKEN, failed.d)).toBe(false);
    expect(failed.rpc.calls).toHaveLength(0);
  });

  it('토큰이 없거나 토큰을 잃었으면(assets_done false) false — 올리기는 다른 쪽이 이어 한다', async () => {
    const job = parseJobRow(row());
    if (!job) throw new Error('견본이 틀렸다');
    const none = await deps();
    expect(await publishJobAssets(job, null, none.d)).toBe(false);
    expect(none.bank.put).not.toHaveBeenCalled();
    const lost = await deps({ auto_ingest_assets_done: false });
    expect(await publishJobAssets(job, TOKEN, lost.d)).toBe(false);
  });

  it('던지거나 초안이 없거나 assets_done 이 실패하면 false', async () => {
    const job = parseJobRow(row());
    if (!job) throw new Error('견본이 틀렸다');
    const thrown = await deps();
    thrown.bank.put.mockRejectedValue(new Error('boom'));
    expect(await publishJobAssets(job, TOKEN, thrown.d)).toBe(false);
    const bare = parseJobRow(row({ draft: null }));
    expect(bare && (await publishJobAssets(bare, TOKEN, (await deps()).d))).toBe(false);
    const broken = await deps({ auto_ingest_assets_done: 'x' });
    expect(await publishJobAssets(job, TOKEN, broken.d)).toBe(false);
  });
});

describe('publishPendingAssets', () => {
  it('집은 작업마다 올리고, 집을 때 받은 토큰으로 끝낸다', async () => {
    const { d, rpc } = await deps({ auto_ingest_claim_assets: [row()] });
    expect(await publishPendingAssets(d)).toEqual({ published: 1, failed: 0, error: null });
    expect(rpc.calls[0]).toEqual({ fn: 'auto_ingest_claim_assets', args: { p_limit: ASSETS_BATCH } });
    expect(rpc.calls[1]).toEqual({ fn: 'auto_ingest_assets_done', args: { p_job_id: J1, p_token: TOKEN } });
  });

  it('분석이 지워져 묶임이 풀린 사진도 upload_id 로 읽어 올린다', async () => {
    const { d } = await deps({ auto_ingest_claim_assets: [row({ analysis_id: null })] });
    expect(await publishPendingAssets(d)).toEqual({ published: 1, failed: 0, error: null });
  });

  it('집기 실패·올리기 실패를 돌려준다', async () => {
    expect(await publishPendingAssets((await deps({ auto_ingest_claim_assets: null })).d))
      .toEqual({ published: 0, failed: 0, error: 'bad_response' });
    expect(await publishPendingAssets((await deps({ auto_ingest_claim_assets: [row()] }, false)).d))
      .toEqual({ published: 0, failed: 1, error: null });
  });
});
