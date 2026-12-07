import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const maybeSingle = vi.fn();
const abortSignal = vi.fn();
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({ abortSignal: (s: AbortSignal) => { abortSignal(s); return { maybeSingle: () => maybeSingle() }; } }),
      }),
    }),
  },
}));

const { omrCardKept, OMR_CARD_KEPT_TIMEOUT_MS } = await import('./omr-card-kept');
const CARD = '00000000-0000-4000-8000-000000000030';
const V2 = '2026-12-05T13:00:00.123+00:00';

beforeEach(() => { maybeSingle.mockReset(); abortSignal.mockReset(); });
afterEach(() => vi.useRealTimers());

describe('omrCardKept (코덱스 45·46R)', () => {
  it('카드 키가 남았으면 true, 빠졌으면 false — 다른 카드는 다른 탭의 저장이라 true', async () => {
    maybeSingle.mockResolvedValueOnce({ data: { settings: { omr: true, omrCard: { id: CARD } } }, error: null });
    expect(await omrCardKept('p1')).toBe(true);
    maybeSingle.mockResolvedValueOnce({ data: { settings: { omr: true } }, error: null });
    expect(await omrCardKept('p1')).toBe(false);
    maybeSingle.mockResolvedValueOnce({ data: { settings: { omr: true, omrCard: { id: 'other' } } }, error: null });
    expect(await omrCardKept('p1')).toBe(true);
  });

  it('판을 주면 그 판에서만 판정한다 — 글자 모양이 달라도 같은 순간이면 같은 판', async () => {
    maybeSingle.mockResolvedValueOnce({ data: { settings: { omr: true }, updated_at: '2026-12-05T13:00:01+00:00' }, error: null });
    expect(await omrCardKept('p1', V2)).toBe(true);                 // 그새 다른 저장이 끼었다 — 판단하지 않는다
    maybeSingle.mockResolvedValueOnce({ data: { settings: { omr: true }, updated_at: '2026-12-05 22:00:00.123+09' }, error: null });
    expect(await omrCardKept('p1', V2)).toBe(false);
    // 같은 밀리초 안의 다른 판(마이크로초가 다르다)은 다른 저장이다(47R)
    maybeSingle.mockResolvedValueOnce({ data: { settings: { omr: true }, updated_at: '2026-12-05T13:00:00.123999+00:00' }, error: null });
    expect(await omrCardKept('p1', '2026-12-05T13:00:00.123001+00:00')).toBe(true);
  });

  it('못 읽거나 기한을 넘기면 남았다고 본다(거짓 경고 없음) — 기한이면 요청을 끊는다', async () => {
    maybeSingle.mockResolvedValueOnce({ data: null, error: { message: 'x' } });
    expect(await omrCardKept('p1')).toBe(true);
    maybeSingle.mockRejectedValueOnce(new Error('net'));
    expect(await omrCardKept('p1')).toBe(true);
    vi.useFakeTimers();
    maybeSingle.mockReturnValueOnce(new Promise(() => {}));
    let got: boolean | null = null;
    void omrCardKept('p1').then((v) => { got = v; });
    await vi.advanceTimersByTimeAsync(OMR_CARD_KEPT_TIMEOUT_MS - 1);
    expect(got).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(got).toBe(true);
    expect((abortSignal.mock.calls.at(-1)?.[0] as AbortSignal).aborted).toBe(true);
  });
});
