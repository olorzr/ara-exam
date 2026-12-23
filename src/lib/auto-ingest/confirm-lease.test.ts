import { describe, expect, it, vi } from 'vitest';
import { assetsDone, beginConfirm, claimAssets, claimNotify, endConfirm } from './confirm-lease';
import type { RpcErrorLike } from './rpc';
import { sampleJobRow } from './test-fixtures';

const TOKEN = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const JOB = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ACTOR = { jobId: JOB, actorId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', isAdmin: true };

function client(data: unknown, error: RpcErrorLike | null = null) {
  const rpc = vi.fn<(fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: RpcErrorLike | null }>>(
    async () => ({ data, error }),
  );
  return { client: { rpc }, rpc };
}

describe('confirm-lease', () => {
  it('beginConfirm — 토큰, 거절 코드', async () => {
    const a = client({ ok: true, token: TOKEN });
    expect(await beginConfirm(a.client, ACTOR, 3)).toEqual({ ok: true, value: { token: TOKEN } });
    expect(a.rpc).toHaveBeenCalledWith('auto_ingest_begin_confirm', { p_job_id: JOB, p_actor: ACTOR.actorId, p_is_admin: true, p_rev: 3 });
    expect(await beginConfirm(client({ ok: false, code: 'busy' }).client, ACTOR, 3)).toEqual({ ok: false, code: 'busy' });
    expect(await beginConfirm(client({ ok: true, token: 'x' }).client, ACTOR, 3)).toEqual({ ok: false, code: 'bad_response' });
  });

  it('endConfirm — 인자 둘, 불리언만', async () => {
    const a = client(true);
    expect(await endConfirm(a.client, JOB, TOKEN)).toEqual({ ok: true, value: true });
    expect(a.rpc).toHaveBeenCalledWith('auto_ingest_end_confirm', { p_job_id: JOB, p_token: TOKEN });
    expect(await endConfirm(client('yes').client, JOB, TOKEN)).toEqual({ ok: false, code: 'bad_response' });
    expect(await endConfirm(client(null, { code: '22023' }).client, JOB, TOKEN)).toEqual({ ok: false, code: 'invalid_argument' });
  });

  it('assetsDone — 올리기 토큰과 함께, 불리언만', async () => {
    const a = client(false);
    expect(await assetsDone(a.client, JOB, TOKEN)).toEqual({ ok: true, value: false });
    expect(a.rpc).toHaveBeenCalledWith('auto_ingest_assets_done', { p_job_id: JOB, p_token: TOKEN });
    expect(await assetsDone(client(1).client, JOB, TOKEN)).toEqual({ ok: false, code: 'bad_response' });
    expect(await assetsDone(client(null, { code: '22023' }).client, JOB, TOKEN)).toEqual({ ok: false, code: 'invalid_argument' });
  });

  it('claimAssets — 작업 행으로 읽고 하나라도 틀리면 bad_response', async () => {
    const row = sampleJobRow({ status: '완료', assets_pending: true, assets_attempts: 2 });
    const a = client([row]);
    const res = await claimAssets(a.client, 2);
    expect(a.rpc).toHaveBeenCalledWith('auto_ingest_claim_assets', { p_limit: 2 });
    expect(res.ok && res.value[0]).toMatchObject({ id: JOB, assetsPending: true, assetsAttempts: 2 });
    expect(await claimAssets(client([{ id: 'x' }]).client, 2)).toEqual({ ok: false, code: 'bad_response' });
    expect(await claimAssets(client({}).client, 2)).toEqual({ ok: false, code: 'bad_response' });
  });

  it('claimNotify — uuid 목록', async () => {
    const a = client([JOB]);
    expect(await claimNotify(a.client, 5)).toEqual({ ok: true, value: [JOB] });
    expect(a.rpc).toHaveBeenCalledWith('auto_ingest_claim_notify', { p_limit: 5 });
    expect(await claimNotify(client(['x']).client, 5)).toEqual({ ok: false, code: 'bad_response' });
    expect(await claimNotify(client(null, { code: '40P01' }).client, 5)).toEqual({ ok: false, code: 'busy' });
  });
});
