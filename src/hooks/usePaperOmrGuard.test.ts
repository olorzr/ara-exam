import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const live = vi.fn();
vi.mock('@/lib/problem-paper/omr-cards', () => ({ fetchOmrCardLive: (id: string) => live(id) }));
const toastError = vi.fn();
vi.mock('sonner', () => ({ toast: { error: (m: string) => toastError(m) } }));

const { usePaperOmrGuard } = await import('./usePaperOmrGuard');
const { OMR_CARD_BUSY_MESSAGE, OMR_CARD_SETTLE_TIMEOUT_MS } = await import('./useOmrCardLive');

const CARD = { id: '00000000-0000-4000-8000-000000000060', name: '객관식 60', perSheet: 60 };
const URL = 'https://x.supabase.co/storage/v1/object/public/omr/c60.pdf';

describe('usePaperOmrGuard — 인쇄 직전 판·카드 확인(코덱스 5·6R)', () => {
  it('판이 바뀌었으면 멈춘다 — 카드는 판보다 먼저 읽는다(코덱스 11R)', async () => {
    live.mockReset();
    toastError.mockReset();
    live.mockResolvedValue({ missing: false, perSheet: 60, fileUrl: URL });
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, async () => true));
    await waitFor(() => expect(live).toHaveBeenCalledTimes(1));
    let stop = false;
    await act(async () => { stop = await result.current.check(); });
    expect(stop).toBe(true);
    expect(live).toHaveBeenCalledTimes(2);
    expect(toastError).not.toHaveBeenCalled();
  });

  it('카드 읽기가 늦는 사이 문제지가 고쳐지면 판 확인이 멈춘다(코덱스 11R)', async () => {
    live.mockReset();
    toastError.mockReset();
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });
    let edited = false;
    const seen: boolean[] = [];
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, async () => { seen.push(edited); return edited; }));
    await waitFor(() => expect(live).toHaveBeenCalledTimes(1));
    let finishRead: (v: unknown) => void = () => {};
    live.mockImplementationOnce(() => new Promise((r) => { finishRead = r; }));
    let pending: Promise<boolean> = Promise.resolve(false);
    act(() => { pending = result.current.check(); });
    await Promise.resolve();
    expect(seen).toEqual([]);          // 카드를 읽는 동안에는 판을 보지 않는다
    edited = true;                     // 그 사이 다른 탭이 카드를 60칸으로 바꾸고 성적에 다시 보냈다
    let stop = false;
    await act(async () => { finishRead({ missing: false, perSheet: 60, fileUrl: URL }); stop = await pending; });
    expect(seen).toEqual([true]);
    expect(stop).toBe(true);
  });

  it('인쇄 직전에 칸 수가 바뀌었으면 안내를 띄우고 멈춘다 — 그 뒤엔 문서를 막는다', async () => {
    live.mockReset();
    toastError.mockReset();
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, async () => false));
    expect(result.current.blocked).toBe(true);                       // 첫 카드 읽기가 끝날 때까지는 확인하는 중(코덱스 27R)
    await waitFor(() => expect(result.current.blocked).toBe(false));
    expect(live).toHaveBeenCalledTimes(1);
    live.mockResolvedValueOnce({ missing: false, perSheet: 61, fileUrl: URL });
    let stop = false;
    await act(async () => { stop = await result.current.check(); });
    expect(stop).toBe(true);
    expect(toastError).toHaveBeenCalledWith(expect.stringContaining('60칸 → 61칸'));
    expect(result.current.blocked).toBe(true);
  });

  it('답지는 장 안내가 없어 막지 않는다 — 확인이 끝난 뒤의 모드로 본다', async () => {
    live.mockReset();
    toastError.mockReset();
    live.mockResolvedValue({ missing: false, perSheet: 61, fileUrl: URL });
    let releaseRevision: (v: boolean) => void = () => {};
    let asked = 0;
    const { result, rerender } = renderHook(({ prints }) => usePaperOmrGuard(CARD, prints, () =>
      new Promise<boolean>((res) => { asked += 1; releaseRevision = res; })), { initialProps: { prints: false } });
    await waitFor(() => expect(result.current.live.drift).not.toBeNull());
    expect(result.current.blocked).toBe(false);
    // 답지에서 누르고, 판 확인을 기다리는 사이 문제지로 바꾼다 → 지금 모드(문제지)로 판단해 멈춘다
    let stop: boolean | null = null;
    let pending: Promise<boolean> = Promise.resolve(false);
    act(() => { pending = result.current.check(); });
    await waitFor(() => expect(asked).toBe(1));   // 답지는 카드를 읽지 않고 판부터 본다(코덱스 21R)
    const readsBefore = live.mock.calls.length;
    rerender({ prints: true });
    await act(async () => { releaseRevision(false); });
    await waitFor(() => expect(asked).toBe(2));   // 문제지가 됐으니 카드를 다시 읽고 판을 그 뒤에 본다(코덱스 11R)
    expect(live.mock.calls.length).toBe(readsBefore + 1);
    await act(async () => { releaseRevision(false); stop = await pending; });
    expect(stop).toBe(true);
    // 답지로 되돌리면 통과 — 카드는 읽지 않는다
    rerender({ prints: false });
    const readsAfter = live.mock.calls.length;
    let stop2: boolean | null = null;
    let pending2: Promise<boolean> = Promise.resolve(true);
    act(() => { pending2 = result.current.check(); });
    await waitFor(() => expect(asked).toBe(3));
    await act(async () => { releaseRevision(false); stop2 = await pending2; });
    expect(stop2).toBe(false);
    expect(live.mock.calls.length).toBe(readsAfter);
  });

  it('확인이 끝난 뒤 도착한 더 새 결과가 어긋났으면 인쇄 바로 앞에서 멈춘다(코덱스 7R)', async () => {
    live.mockReset();
    toastError.mockReset();
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, async () => false));
    await waitFor(() => expect(live).toHaveBeenCalledTimes(1));
    let stop = true;
    await act(async () => { stop = await result.current.check(); });
    expect(stop).toBe(false);
    expect(result.current.stopsNow()).toBe(false);
    live.mockResolvedValueOnce({ missing: false, perSheet: 61, fileUrl: URL });
    await act(async () => { await result.current.live.read(); });
    expect(result.current.stopsNow()).toBe(true);
    expect(toastError).toHaveBeenCalledWith(expect.stringContaining('60칸 → 61칸'));
  });

  it('판 확인을 기다리는 사이 시작한 카드 읽기도 기다려 그 결과로 멈춘다(코덱스 16R)', async () => {
    live.mockReset();
    toastError.mockReset();
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });   // 열 때
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });   // 인쇄 직전 다시 읽기(멀쩡)
    let releaseFocus: (v: unknown) => void = () => {};
    live.mockImplementationOnce(() => new Promise((r) => { releaseFocus = r; }));  // 판 확인 중 창 복귀 읽기
    let checks = 0;
    const checkRevision = async () => {
      checks += 1;
      if (checks === 1) window.dispatchEvent(new Event('focus'));   // 판을 보는 사이 창으로 돌아왔다
      return false;
    };
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, checkRevision));
    await waitFor(() => expect(live).toHaveBeenCalledTimes(1));
    let stop: boolean | 'pending' = 'pending';
    await act(async () => {
      const pending = result.current.check().then((v) => { stop = v; });
      await new Promise((res) => { setTimeout(res, 0); });
      expect(stop).toBe('pending');               // 창 복귀 읽기가 끝나기 전에는 답하지 않는다
      releaseFocus({ missing: true });            // 그 읽기가 '카드 없어짐' 을 가져왔다
      await pending;
    });
    expect(stop).toBe(true);
    expect(checks).toBe(2);                       // 기다린 뒤 판을 다시 봤다
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  it('카드가 없으면 판 확인만 한다', async () => {
    live.mockReset();
    const { result } = renderHook(() => usePaperOmrGuard(undefined, true, async () => false));
    expect(await result.current.check()).toBe(false);
    expect(result.current.blocked).toBe(false);
    expect(live).not.toHaveBeenCalled();
  });
  it('인쇄 직전 카드 읽기가 기한을 넘기면 판을 보지 않고 \'확인하는 중\' 으로 멈춘다(코덱스 18R)', async () => {
    vi.useFakeTimers();
    try {
      live.mockReset();
      toastError.mockReset();
      live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });
      const check = vi.fn(async () => false);
      const { result } = renderHook(() => usePaperOmrGuard(CARD, true, check));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      live.mockImplementation(() => new Promise(() => {}));
      let stop: unknown = 'pending';
      await act(async () => {
        const p = result.current.check().then((v) => { stop = v; });
        await vi.advanceTimersByTimeAsync(OMR_CARD_SETTLE_TIMEOUT_MS);
        await p;
      });
      expect(stop).toBe(true);
      expect(check).not.toHaveBeenCalled();
      expect(toastError).toHaveBeenCalledWith(OMR_CARD_BUSY_MESSAGE);
    } finally {
      live.mockReset();
      vi.useRealTimers();
    }
  });

  it('답지는 카드를 읽지 않는다 — 카드 읽기가 멈춰도 판만 보고 인쇄한다(코덱스 21R)', async () => {
    live.mockReset();
    toastError.mockReset();
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });
    const check = vi.fn(async () => false as const);
    const { result } = renderHook(() => usePaperOmrGuard(CARD, false, check));
    await waitFor(() => expect(live).toHaveBeenCalledTimes(1));
    live.mockImplementation(() => new Promise(() => {}));
    let stop: boolean | null = null;
    await act(async () => { stop = await result.current.check(); });
    expect(stop).toBe(false);
    expect(check).toHaveBeenCalledTimes(1);
    expect(live).toHaveBeenCalledTimes(1);   // 인쇄 직전에 카드를 다시 읽지 않았다
    expect(toastError).not.toHaveBeenCalled();
    live.mockReset();
  });

  it('판을 확인하지 못해도(\'unavailable\') 인쇄는 막지 않는다', async () => {
    live.mockReset();
    toastError.mockReset();
    live.mockResolvedValue({ missing: false, perSheet: 60, fileUrl: URL });
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, async () => 'unavailable' as const));
    await waitFor(() => expect(live).toHaveBeenCalledTimes(1));
    let stop: boolean | null = null;
    await act(async () => { stop = await result.current.check(); });
    expect(stop).toBe(false);
    expect(toastError).not.toHaveBeenCalled();
    live.mockReset();
  });

  it('카드 확인이 기한을 넘긴 뒤 답지 → 다시 문제지로 돌아오면 \'확인하는 중\' 으로 멈춘다(코덱스 22R)', async () => {
    vi.useFakeTimers();
    try {
      live.mockReset();
      toastError.mockReset();
      live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });
      let release: (v: boolean) => void = () => {};
      let asked = 0;
      const { result, rerender } = renderHook(({ prints }) => usePaperOmrGuard(CARD, prints, () =>
        new Promise<boolean>((res) => { asked += 1; release = res; })), { initialProps: { prints: true } });
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      live.mockImplementation(() => new Promise(() => {}));
      let stop: unknown = 'pending';
      let p: Promise<void> = Promise.resolve();
      act(() => { p = result.current.check().then((v) => { stop = v; }); });
      rerender({ prints: false });                                   // 카드 확인 중 답지로
      await act(async () => { await vi.advanceTimersByTimeAsync(OMR_CARD_SETTLE_TIMEOUT_MS); });
      expect(asked).toBe(1);                                         // 답지라 판만 본다
      rerender({ prints: true });                                    // 그 사이 다시 문제지로
      await act(async () => { release(false); await p; });
      expect(stop).toBe(true);
      expect(toastError).toHaveBeenCalledWith(OMR_CARD_BUSY_MESSAGE);
    } finally {
      live.mockReset();
      vi.useRealTimers();
    }
  });

  it('판 확인이 실패해도 그 사이 시작한 카드 읽기를 기다려 \'없어짐\' 으로 멈춘다(코덱스 22R)', async () => {
    live.mockReset();
    toastError.mockReset();
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });   // 열 때
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });   // 인쇄 직전 다시 읽기
    let releaseFocus: (v: unknown) => void = () => {};
    live.mockImplementationOnce(() => new Promise((r) => { releaseFocus = r; }));  // 판 확인 중 창 복귀 읽기
    let checks = 0;
    const checkRevision = async () => {
      checks += 1;
      if (checks === 1) { window.dispatchEvent(new Event('focus')); return 'unavailable' as const; }
      return 'unavailable' as const;
    };
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, checkRevision));
    await waitFor(() => expect(live).toHaveBeenCalledTimes(1));
    let stop: boolean | 'pending' = 'pending';
    await act(async () => {
      const pending = result.current.check().then((v) => { stop = v; });
      await new Promise((res) => { setTimeout(res, 0); });
      expect(stop).toBe('pending');
      releaseFocus({ missing: true });
      await pending;
    });
    expect(stop).toBe(true);
    expect(toastError).toHaveBeenCalledTimes(1);
  });
});
