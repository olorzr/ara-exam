import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { MINI_MOCK_MESSAGES, MINI_MOCK_UNCONFIRMED_MESSAGE } from '@/lib/mini-mock/errors';
import { MINI_MOCK_REQUEST_TIMEOUT_MS, postMiniMockAction, useMiniMockSet, useMiniMockSets } from './useMiniMockSets';

const authFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth-fetch', () => ({ authFetch }));

const GENERATE = { action: 'generate', year: 2027, round: 1 } as const;
const MADE = { id: '11111111-1111-4111-8111-111111111111', created: true };
const never = () => new Promise<never>(() => {});

/** 응답이 멈춰도 화면의 단추가 끝없이 잠기지 않는다(코덱스 r96) */
describe('미니 모의고사 요청 기한', () => {
  beforeEach(() => { vi.useFakeTimers(); authFetch.mockReset(); });
  afterEach(() => { vi.useRealTimers(); });

  it('동작 — 응답이나 본문 읽기가 멈추면 기한에 결과 모름으로 끝난다', async () => {
    for (const stalled of [never, async () => ({ ok: true, status: 200, json: never })]) {
      authFetch.mockImplementationOnce(stalled);
      const result = postMiniMockAction(GENERATE);
      await vi.advanceTimersByTimeAsync(MINI_MOCK_REQUEST_TIMEOUT_MS);
      await expect(result).resolves.toEqual({ ok: false, message: MINI_MOCK_UNCONFIRMED_MESSAGE });
    }
  });

  it('동작 — 성공·거절·로그인 만료는 그 답대로', async () => {
    authFetch.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true, data: MADE }) });
    await expect(postMiniMockAction(GENERATE)).resolves.toEqual({ ok: true, data: MADE });
    authFetch.mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ ok: false, message: '바쁨' }) });
    await expect(postMiniMockAction(GENERATE)).resolves.toEqual({ ok: false, message: '바쁨' });
    authFetch.mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({ ok: false }) });
    await expect(postMiniMockAction(GENERATE)).resolves.toEqual({ ok: false, message: MINI_MOCK_MESSAGES.failed });
    authFetch.mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({}) });
    await expect(postMiniMockAction(GENERATE)).resolves.toMatchObject({ ok: false, message: expect.stringContaining('로그인') });
  });

  it('동작 — 끊김·읽다 끊긴 본문·모르는 모양의 응답은 결과 모름이다(서버는 커밋했을 수 있다, 코덱스 r97)', async () => {
    const cut = async () => { throw new TypeError('terminated'); };
    authFetch.mockRejectedValueOnce(new Error('net'));
    authFetch.mockResolvedValueOnce({ ok: true, status: 200, json: cut });
    authFetch.mockResolvedValueOnce({ ok: false, status: 502, json: async () => ({ error: 'bad gateway' }) });
    authFetch.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true, data: null }) });
    for (let i = 0; i < 4; i += 1) {
      await expect(postMiniMockAction(GENERATE)).resolves.toEqual({ ok: false, message: MINI_MOCK_UNCONFIRMED_MESSAGE });
    }
  });

  it('미리보기 — 다른 회차의 응답이면 실패로 끝난다(코덱스 r103)', async () => {
    const preview = {
      id: MADE.id, year: 2027, round: 1, status: 'draft', revision: 1, confirmedBy: null, confirmedAt: null, autoConfirmed: false,
      token: null, groups: [], papers: [],
    };
    authFetch.mockImplementation(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, preview }) }));
    const same = renderHook(() => useMiniMockSet(MADE.id));
    const other = renderHook(() => useMiniMockSet('22222222-2222-4222-8222-222222222222'));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(same.result.current).toMatchObject({ loading: false, failed: false, preview: { id: MADE.id } });
    expect(other.result.current).toMatchObject({ loading: false, failed: true, preview: null });
  });

  it('그림 [다시 시도]가 부른 다시 읽기는 실패해도 보던 미리보기를 남긴다 — 회차를 옮기면 거둔다', async () => {
    const preview = {
      id: MADE.id, year: 2027, round: 1, status: 'draft', revision: 1, confirmedBy: null, confirmedAt: null, autoConfirmed: false,
      token: null, groups: [], papers: [],
    };
    authFetch.mockImplementation(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, preview }) }));
    const { result, rerender } = renderHook(({ id }) => useMiniMockSet(id), { initialProps: { id: MADE.id } });
    const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
    await settle();
    authFetch.mockImplementation(async () => { throw new TypeError('network'); });
    act(() => result.current.reloadKeeping());
    await settle();
    expect(result.current).toMatchObject({ loading: false, preview: { id: MADE.id } });
    // 다른 회차에 갔다가 응답 전에 돌아오면 보통 읽기다(코덱스 r112)
    rerender({ id: 'other' });
    rerender({ id: MADE.id });
    await settle();
    expect(result.current).toMatchObject({ loading: false, failed: true, preview: null });
  });

  it('보통 다시 읽기는 실패하면 감춘다', async () => {
    authFetch.mockImplementation(async () => { throw new TypeError('network'); });
    const { result } = renderHook(() => useMiniMockSet(MADE.id));
    await act(async () => { await result.current.reload(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(result.current).toMatchObject({ loading: false, failed: true, preview: null });
  });

  it('목록·미리보기 — 멈춘 읽기도 기한에 실패로 끝나 불러오는 중이 풀린다', async () => {
    authFetch.mockImplementation(never);
    const list = renderHook(() => useMiniMockSets());
    const one = renderHook(() => useMiniMockSet('a'));
    expect([list.result.current.loading, one.result.current.loading]).toEqual([true, true]);
    await act(async () => { await vi.advanceTimersByTimeAsync(MINI_MOCK_REQUEST_TIMEOUT_MS); });
    expect(list.result.current).toMatchObject({ loading: false, failed: true });
    expect(one.result.current).toMatchObject({ loading: false, failed: true });
  });
});
