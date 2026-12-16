// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 미니 모의고사 라우트 — 본문 검사, 확인한 선생님 id 를 세션에서 싣기, RPC 거절을 사유·상태로.
 */

const SET_ID = '11111111-1111-4111-8111-111111111111';
const calls: { fn: string; args: Record<string, unknown> }[] = [];
let rpcResult: { data: unknown; error: unknown } = { data: null, error: null };

vi.mock('@/lib/require-session', () => ({ requireSession: async () => ({ ok: true, user: { id: 'teacher-1' } }) }));
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    rpc: async (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); return rpcResult; },
  },
}));

const { POST } = await import('./route');

function call(body: unknown) {
  return POST(new Request('http://x/api/mini-mock', {
    method: 'POST', body: JSON.stringify(body),
  }) as unknown as Parameters<typeof POST>[0]);
}

beforeEach(() => {
  calls.length = 0;
  rpcResult = { data: null, error: null };
});

describe('POST /api/mini-mock', () => {
  it('모양이 틀린 본문은 RPC 를 부르지 않고 400', async () => {
    const res = await call({ action: 'confirm', setId: SET_ID });
    expect(res.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('확인은 세션의 선생님 id 와 화면이 본 판·내용 지문을 싣는다', async () => {
    rpcResult = { data: { already: false, revision: 4 }, error: null };
    const token = 'abcdef0123456789abcdef0123456789';
    const res = await call({ action: 'confirm', setId: SET_ID, revision: 3, token });
    expect(res.status).toBe(200);
    expect(calls).toEqual([{ fn: 'mini_mock_confirm', args: {
      p_set_id: SET_ID, p_user: 'teacher-1', p_expected_revision: 3, p_expected_token: token,
    } }]);
  });

  it('바꿔 뽑기 전체는 자리 null', async () => {
    rpcResult = { data: 5, error: null };
    await call({ action: 'redraw', setId: SET_ID, slot: null, revision: 4 });
    expect(calls[0]).toEqual({ fn: 'mini_mock_redraw', args: {
      p_set_id: SET_ID, p_slot: null, p_expected_revision: 4, p_expected_token: null,
    } });
  });

  it('바꿔 뽑기는 보던 미리보기 지문을 넘긴다 — 그 사이 원본이 고쳐졌으면 RPC 가 거절한다(코덱스 r41)', async () => {
    rpcResult = { data: 5, error: null };
    const token = 'abcdef0123456789abcdef0123456789';
    await call({ action: 'redraw', setId: SET_ID, slot: '화작', revision: 4, token });
    expect(calls[0]).toEqual({ fn: 'mini_mock_redraw', args: {
      p_set_id: SET_ID, p_slot: '화작', p_expected_revision: 4, p_expected_token: token,
    } });
  });

  it('판이 어긋나면 409 와 안내 문구', async () => {
    rpcResult = { data: null, error: { hint: 'conflict', message: 'MINI_MOCK_CONFLICT' } };
    const res = await call({ action: 'redraw', setId: SET_ID, slot: '화작', revision: 1 });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ ok: false, reason: 'conflict' });
  });
});
