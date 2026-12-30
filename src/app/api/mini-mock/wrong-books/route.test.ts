// @vitest-environment node
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** 오답 모음집 라우트 — 학생 이름이 나가므로 세션 뒤에만 묻는다. */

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
const call = (query = '') => GET(new NextRequest(`http://x/api/mini-mock/wrong-books${query}`));

beforeEach(() => {
  calls.length = 0;
  rpcResult = { data: { year: 2027 }, error: null };
  sessionOk = true;
});

describe('GET /api/mini-mock/wrong-books', () => {
  it('세션이 없으면 RPC 를 부르지 않는다', async () => {
    sessionOk = false;
    expect((await call()).status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it('묶음을 안 주면 서버가 고르게 넘기고, 응답을 저장하지 않게 한다', async () => {
    const res = await call();
    expect(await res.json()).toEqual({ ok: true, book: { year: 2027 } });
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(calls).toEqual([{ fn: 'mini_mock_wrong_book', args: { p_year: null, p_from_round: null } }]);
  });

  it('고른 묶음을 숫자로 넘긴다', async () => {
    await call('?year=2027&from=5');
    expect(calls[0].args).toEqual({ p_year: 2027, p_from_round: 5 });
  });

  it.each(['?year=2027', '?from=1', '?year=abc&from=1', '?year=2027&from=0', '?year=2027&from=2', '?year=2027&from='])('%s 는 400', async (query) => {
    expect((await call(query)).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('RPC 실패는 500', async () => {
    rpcResult = { data: null, error: { message: 'x' } };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await call()).status).toBe(500);
  });
});
