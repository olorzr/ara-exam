import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const live = vi.fn();
vi.mock('@/lib/problem-paper/omr-cards', () => ({ fetchOmrCardLive: (id: string) => live(id) }));

const { useOmrCardLive } = await import('./useOmrCardLive');
const { OMR_CARD_SETTLE_TIMEOUT_MS } = await import('@/lib/problem-paper/omr-card-settle');

const CARD = { id: '00000000-0000-4000-8000-000000000060', name: '객관식 60', perSheet: 60 };
const OTHER = { id: '00000000-0000-4000-8000-000000000030', name: '객관식 30', perSheet: 30 };
const URL = 'https://x.supabase.co/storage/v1/object/public/omr/c60.pdf';

beforeEach(() => {
  live.mockReset();
});

describe('useOmrCardLive — 첫 읽기 동안 확인하는 중(코덱스 27R)', () => {
  it('첫 읽기가 끝날 때까지 checking — 끝나면 풀리고 어긋남을 안다', async () => {
    let finish: (v: unknown) => void = () => {};
    live.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    const { result } = renderHook(() => useOmrCardLive(CARD));
    expect(result.current.checking).toBe(true);
    await act(async () => { finish({ missing: true, perSheet: null, fileUrl: null }); });
    await waitFor(() => expect(result.current.checking).toBe(false));
    expect(result.current.drift).toEqual({ kind: 'missing' });
  });

  it('첫 읽기가 실패하면 풀린다(못 읽으면 막지 않는다)', async () => {
    live.mockRejectedValueOnce(new Error('끊김'));
    const { result } = renderHook(() => useOmrCardLive(CARD));
    await waitFor(() => expect(result.current.checking).toBe(false));
    expect(result.current.drift).toBeNull();
  });

  it('첫 읽기가 멈추면 기한에 풀린다', async () => {
    vi.useFakeTimers();
    try {
      live.mockImplementation(() => new Promise(() => {}));
      const { result } = renderHook(() => useOmrCardLive(CARD));
      await act(async () => { await vi.advanceTimersByTimeAsync(OMR_CARD_SETTLE_TIMEOUT_MS - 1); });
      expect(result.current.checking).toBe(true);
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      expect(result.current.checking).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('카드를 바꾸면 새 카드의 첫 읽기까지 다시 확인하는 중 — 옛 카드의 늦은 답으로 풀리지 않는다', async () => {
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });
    const { result, rerender } = renderHook(({ card }) => useOmrCardLive(card), { initialProps: { card: CARD } });
    await waitFor(() => expect(result.current.checking).toBe(false));
    let finishNew: (v: unknown) => void = () => {};
    live.mockImplementationOnce(() => new Promise((r) => { finishNew = r; }));
    rerender({ card: OTHER });
    expect(result.current.checking).toBe(true);
    await act(async () => { finishNew({ missing: false, perSheet: 30, fileUrl: URL }); });
    await waitFor(() => expect(result.current.checking).toBe(false));
  });

  it('카드가 없으면 확인할 것이 없다', () => {
    const { result } = renderHook(() => useOmrCardLive(undefined));
    expect(result.current.checking).toBe(false);
    expect(live).not.toHaveBeenCalled();
  });
});
