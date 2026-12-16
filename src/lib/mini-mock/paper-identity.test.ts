import { afterEach, describe, expect, it, vi } from 'vitest';

const authFetch = vi.fn();
vi.mock('@/lib/auth-fetch', () => ({ authFetch: (...args: unknown[]) => authFetch(...args) }));

import { fetchIsMiniMockPaper, MINI_MOCK_PAPER_CHECK_TIMEOUT_MS } from './paper-identity';

/** 라우트 응답 흉내 */
function reply(status: number, body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

afterEach(() => {
  authFetch.mockReset();
  vi.useRealTimers();
});

describe('fetchIsMiniMockPaper', () => {
  it('서버 라우트로 묻는다 — 참이면 true, 거짓이면 false, 오류·모양 어긋남이면 null(코덱스 r41·r66)', async () => {
    authFetch.mockReturnValueOnce(reply(200, { ok: true, miniMock: true }));
    await expect(fetchIsMiniMockPaper('p1')).resolves.toBe(true);
    expect(authFetch.mock.calls[0][0]).toBe('/api/mini-mock/paper/p1');
    authFetch.mockReturnValueOnce(reply(200, { ok: true, miniMock: false }));
    await expect(fetchIsMiniMockPaper('p1')).resolves.toBe(false);
    authFetch.mockReturnValueOnce(reply(500, { ok: false, reason: 'failed' }));
    await expect(fetchIsMiniMockPaper('p1')).resolves.toBeNull();
    authFetch.mockReturnValueOnce(reply(200, { ok: true, miniMock: 'true' }));
    await expect(fetchIsMiniMockPaper('p1')).resolves.toBeNull();
    authFetch.mockReturnValueOnce(Promise.reject(new Error('net')));
    await expect(fetchIsMiniMockPaper('p1')).resolves.toBeNull();
  });

  it('기한을 넘기면 null 로 답하고 요청도 끊는다(코덱스 r40·r66)', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    authFetch.mockImplementationOnce((_url: string, init: RequestInit) => {
      signal = init.signal ?? undefined;
      return new Promise(() => {});
    });
    const answer = fetchIsMiniMockPaper('p1');
    await vi.advanceTimersByTimeAsync(MINI_MOCK_PAPER_CHECK_TIMEOUT_MS);
    await expect(answer).resolves.toBeNull();
    expect(signal?.aborted).toBe(true);
  });
});
