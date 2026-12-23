import { describe, expect, it, vi } from 'vitest';
import { callAction, callRpc, rpcErrorFailure, type AutoIngestRpcClient } from './rpc';

/** 한 번 답하는 mock 클라이언트 */
function clientReturning(data: unknown, error: { code?: string; message?: string; details?: string } | null = null) {
  const rpc = vi.fn(async () => ({ data, error }));
  return { client: { rpc } satisfies AutoIngestRpcClient, rpc };
}

describe('rpcErrorFailure', () => {
  it('오류를 코드로만 좁힌다', () => {
    expect(rpcErrorFailure({ code: 'PGRST202', message: 'x' })).toEqual({ ok: false, code: 'missing_function' });
    expect(rpcErrorFailure({ code: '42883' })).toEqual({ ok: false, code: 'missing_function' });
    expect(rpcErrorFailure({ code: '42501' })).toEqual({ ok: false, code: 'denied' });
    expect(rpcErrorFailure({ code: '22023' })).toEqual({ ok: false, code: 'invalid_argument' });
    expect(rpcErrorFailure({ code: 'P0002' })).toEqual({ ok: false, code: 'missing_row' });
    expect(rpcErrorFailure({ code: 'XX000', message: '원문 오류' })).toEqual({ ok: false, code: 'db_error' });
  });

  it('닮은 작품명은 DETAIL 을 suspects 로', () => {
    const r = rpcErrorFailure({ code: 'P0001', message: 'auto_ingest_similar_title',
      details: '[{"title":"동백꽃","similar":"동백 꽃","author":"김유정","reason":"띄어쓰기"}]' });
    expect(r).toEqual({ ok: false, code: 'similar_title',
      suspects: [{ title: '동백꽃', similar: '동백 꽃', author: '김유정', reason: '띄어쓰기' }] });
  });
});

describe('callRpc · callAction', () => {
  it('이름·인자를 그대로 넘긴다', async () => {
    const { client, rpc } = clientReturning([1]);
    await expect(callRpc(client, 'auto_ingest_claim', { p_limit: 1 })).resolves.toEqual({ ok: true, value: [1] });
    expect(rpc).toHaveBeenCalledWith('auto_ingest_claim', { p_limit: 1 });
  });

  it('{ok:false, code, part} 를 실패로', async () => {
    const { client } = clientReturning({ ok: false, code: 'bad_draft', part: 'source' });
    await expect(callAction(client, 'f', {}, () => 1)).resolves.toEqual({ ok: false, code: 'bad_draft', part: 'source' });
  });

  it('모르는 코드·모르는 part·모양 틀림은 bad_response 또는 part 없이', async () => {
    await expect(callAction(clientReturning({ ok: false, code: 'nope' }).client, 'f', {}, () => 1))
      .resolves.toEqual({ ok: false, code: 'bad_response' });
    await expect(callAction(clientReturning({ ok: false, code: 'bad_draft', part: 'zzz' }).client, 'f', {}, () => 1))
      .resolves.toEqual({ ok: false, code: 'bad_draft' });
    await expect(callAction(clientReturning('x').client, 'f', {}, () => 1)).resolves.toEqual({ ok: false, code: 'bad_response' });
    await expect(callAction(clientReturning({ ok: true }).client, 'f', {}, () => null)).resolves.toEqual({ ok: false, code: 'bad_response' });
  });

  it('오류 원문을 돌려주지 않는다', async () => {
    const r = await callAction(clientReturning(null, { code: 'XX000', message: 'secret detail' }).client, 'f', {}, () => 1);
    expect(JSON.stringify(r)).not.toContain('secret');
  });
});
