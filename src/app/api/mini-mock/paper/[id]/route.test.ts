// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** 미니 모의고사 문제지 판별 라우트 — 세션 뒤 service_role RPC 로 묻는다(코덱스 r41). */

const PAPER_ID = '22222222-2222-4222-8222-222222222222';
const calls: { fn: string; args: Record<string, unknown> }[] = [];
let rpcResult: { data: unknown; error: unknown } = { data: null, error: null };
let sessionOk = true;

vi.mock('@/lib/require-session', () => ({
  requireSession: async () => (sessionOk
    ? { ok: true, user: { id: 'teacher-1' } }
    : { ok: false, response: new Response(null, { status: 401 }) }),
}));
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    rpc: async (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); return rpcResult; },
  },
}));

const { GET } = await import('./route');

function call(id: string) {
  return GET(
    new Request(`http://x/api/mini-mock/paper/${id}`) as unknown as Parameters<typeof GET>[0],
    { params: Promise.resolve({ id }) },
  );
}

beforeEach(() => {
  calls.length = 0;
  rpcResult = { data: null, error: null };
  sessionOk = true;
});

describe('GET /api/mini-mock/paper/[id]', () => {
  it('세션이 없으면 RPC 를 부르지 않는다', async () => {
    sessionOk = false;
    const res = await call(PAPER_ID);
    expect(res.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it('id 가 uuid 가 아니면 400', async () => {
    const res = await call('nope');
    expect(res.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('RPC 답을 참·거짓으로 돌려준다', async () => {
    rpcResult = { data: true, error: null };
    const res = await call(PAPER_ID);
    expect(await res.json()).toEqual({ ok: true, miniMock: true });
    expect(calls).toEqual([{ fn: 'is_mini_mock_paper', args: { p_paper_id: PAPER_ID } }]);
    rpcResult = { data: false, error: null };
    expect(await (await call(PAPER_ID)).json()).toEqual({ ok: true, miniMock: false });
  });

  it('참·거짓이 아닌 답은 못 물은 것으로 500(코덱스 r67 — 아니다로 읽으면 인쇄 잠금이 풀린다)', async () => {
    for (const data of [null, 'true', { miniMock: true }, 1]) {
      rpcResult = { data, error: null };
      const res = await call(PAPER_ID);
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ ok: false, reason: 'failed' });
    }
  });

  it('RPC 오류면 500', async () => {
    rpcResult = { data: null, error: { message: 'x' } };
    expect((await call(PAPER_ID)).status).toBe(500);
  });
});
