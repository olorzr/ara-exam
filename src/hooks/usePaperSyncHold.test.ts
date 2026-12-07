import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const editStates = vi.fn();
vi.mock('@/lib/problem-paper/paper-edit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/problem-paper/paper-edit')>()),
  fetchPaperEditStates: (ids: string[], signal?: AbortSignal) => editStates(ids, signal),
}));

const { usePaperSyncHold, PAPER_SYNC_HOLD_CHECK_TIMEOUT_MS } = await import('./usePaperSyncHold');
const { PAPER_REVISION_GONE } = await import('./usePaperRevisionWatch');

type State = { reason: null; inBook: boolean; pending: boolean; frozen: boolean; workbook: boolean };
const STATE = (pending: boolean, frozen = false): State => ({ reason: null, inBook: false, pending, frozen, workbook: false });
const mapOf = (pending: boolean, frozen = false) => new Map([['p1', STATE(pending, frozen)]]);

beforeEach(() => {
  editStates.mockReset();
});

describe('usePaperSyncHold', () => {
  it('열 때 읽은 반영 대기를 알고, 채점됐으면 frozen 으로 가른다', async () => {
    editStates.mockResolvedValue(mapOf(true, true));
    const { result } = renderHook(() => usePaperSyncHold('p1'));
    expect(result.current.checking).toBe(true);
    await waitFor(() => expect(result.current.hold).toBe('frozen'));
    expect(result.current.checking).toBe(false);
    expect(result.current.current()).toBe('frozen');
    expect(result.current.state?.pending).toBe(true);
  });

  it('받는 시험을 못 물었다는 답(cardUnverified)을 동기로 알리고, 다음 답이 확인이면 풀린다(코덱스 61R)', async () => {
    const unverified = new Map([['p1', { ...STATE(false), cardUnverified: true }]]);
    editStates.mockResolvedValueOnce(unverified).mockResolvedValue(mapOf(false));
    const { result } = renderHook(() => usePaperSyncHold('p1'));
    await waitFor(() => expect(result.current.checking).toBe(false));
    expect(result.current.hold).toBeNull();            // 인쇄는 막지 않는다
    expect(result.current.unverified()).toBe(true);
    await act(async () => { await result.current.check(); });
    expect(result.current.unverified()).toBe(false);
  });

  it('성공한 답의 문제지 판을 알린다 — 밀려 버려진 답도(코덱스 77R)', async () => {
    const onRevision = vi.fn();
    editStates.mockResolvedValue(new Map([['p1', { ...STATE(false), cardRevision: 'r2' }]]));
    const { result } = renderHook(() => usePaperSyncHold('p1', true, onRevision));
    await waitFor(() => expect(result.current.checking).toBe(false));
    expect(onRevision).toHaveBeenCalledWith('r2');
    editStates.mockResolvedValue(mapOf(false));                      // 판이 없는 답(카드 없는 문제지)은 알리지 않는다
    onRevision.mockClear();
    await act(async () => { await result.current.check(); });
    expect(onRevision).not.toHaveBeenCalled();
  });

  it('반영 대기 답이어도 문제지 판(paperRevision)을 알리고, 문제지가 빠졌으면 지워짐을 알린다(코덱스 78R)', async () => {
    const onRevision = vi.fn();
    editStates.mockResolvedValueOnce(new Map([['p1', { ...STATE(true), cardRevision: null, paperRevision: 'rB' }]]));
    const { result } = renderHook(() => usePaperSyncHold('p1', true, onRevision));
    await waitFor(() => expect(result.current.checking).toBe(false));
    expect(onRevision).toHaveBeenCalledWith('rB');
    onRevision.mockClear();
    editStates.mockResolvedValue(new Map());
    await act(async () => { await result.current.check(); });
    expect(onRevision).toHaveBeenCalledWith(PAPER_REVISION_GONE);
  });

  it('상태 물음에 문제지가 없으면(지워짐) missing 을 알리고, 다시 나타나면 풀린다(코덱스 64R)', async () => {
    editStates.mockResolvedValueOnce(new Map()).mockResolvedValue(mapOf(false));
    const { result } = renderHook(() => usePaperSyncHold('p1', true));
    await waitFor(() => expect(result.current.checking).toBe(false));
    expect(result.current.missing()).toBe(true);
    expect(result.current.hold).toBeNull();            // 반영 대기로 읽지 않는다 — 막는 것은 쓰는 쪽(인쇄 · 카드 PDF)이다
    await act(async () => { await result.current.check(); });
    expect(result.current.missing()).toBe(false);
  });

  it('물음이 실패하면 missing 을 바꾸지 않는다(못 물은 것은 지워진 것이 아니다)', async () => {
    editStates.mockResolvedValueOnce(mapOf(false)).mockRejectedValue(new Error('down'));
    const { result } = renderHook(() => usePaperSyncHold('p1', true));
    await waitFor(() => expect(result.current.checking).toBe(false));
    await act(async () => { await result.current.check(); });
    expect(result.current.missing()).toBe(false);
  });

  it('다시 물으면 마지막 값을 쓴다 — 반영되면 풀린다(붙들지 않는다)', async () => {
    editStates.mockResolvedValueOnce(mapOf(true)).mockResolvedValue(mapOf(false));
    const { result } = renderHook(() => usePaperSyncHold('p1'));
    await waitFor(() => expect(result.current.hold).toBe('pending'));
    let got: unknown;
    await act(async () => { got = await result.current.check(); });
    expect(got).toBeNull();
    expect(result.current.hold).toBeNull();
    expect(result.current.current()).toBeNull();
  });

  it('먼저 시작해 늦게 온 응답은 더 새 응답을 덮지 않는다(코덱스 26R)', async () => {
    editStates.mockResolvedValueOnce(mapOf(true));
    const { result } = renderHook(() => usePaperSyncHold('p1'));
    await waitFor(() => expect(result.current.hold).toBe('pending'));
    let finishOld: (v: Map<string, State>) => void = () => {};
    editStates.mockImplementationOnce(() => new Promise((r) => { finishOld = r; }));
    editStates.mockResolvedValueOnce(mapOf(false));
    let old: Promise<unknown> = Promise.resolve();
    await act(async () => { old = result.current.check(); });
    let fresh: unknown;
    await act(async () => { fresh = await result.current.check(); });
    expect(fresh).toBeNull();
    // 늦게 온 옛 답이 반영된 값과 다르면 새로 묻는다(코덱스 70R) — 새 물음이 '반영됨' 이면 그 값으로 답한다
    editStates.mockResolvedValueOnce(mapOf(false));
    let late: unknown;
    await act(async () => { finishOld(mapOf(true)); late = await old; });
    expect(late).toBeNull();
    expect(result.current.hold).toBeNull();
    expect(editStates).toHaveBeenCalledTimes(4);
  });

  it('기한 뒤에 끝난 등록 신호를 받으면 그 문제지만 다시 묻는다(코덱스 38R)', async () => {
    const { notifyPaperSyncSettled } = await import('@/lib/problem-paper/grade-sync-wait');
    editStates.mockResolvedValueOnce(mapOf(true)).mockResolvedValue(mapOf(false));
    const { result } = renderHook(() => usePaperSyncHold('p1'));
    await waitFor(() => expect(result.current.hold).toBe('pending'));
    act(() => notifyPaperSyncSettled('other'));
    expect(editStates).toHaveBeenCalledTimes(1);
    act(() => notifyPaperSyncSettled('p1'));
    await waitFor(() => expect(result.current.hold).toBeNull());
    expect(editStates).toHaveBeenCalledTimes(2);
  });

  it('창으로 돌아오면 다시 묻는다 — 다른 탭에서 다시 보낸 것으로도 풀린다', async () => {
    editStates.mockResolvedValueOnce(mapOf(true)).mockResolvedValue(mapOf(false));
    const { result } = renderHook(() => usePaperSyncHold('p1'));
    await waitFor(() => expect(result.current.hold).toBe('pending'));
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(result.current.hold).toBeNull());
  });

  it('없어진 문제지는 상태도 반영 대기도 없다', async () => {
    editStates.mockResolvedValueOnce(mapOf(true)).mockResolvedValue(new Map());
    const { result } = renderHook(() => usePaperSyncHold('p1'));
    await waitFor(() => expect(result.current.hold).toBe('pending'));
    let got: unknown;
    await act(async () => { got = await result.current.check(); });
    expect(got).toBeNull();
    expect(result.current.state).toBeUndefined();
  });

  it('실패하면 \'unavailable\' 이고 아는 값은 그대로, failed 를 알린다', async () => {
    editStates.mockResolvedValueOnce(mapOf(true)).mockRejectedValue(new Error('끊김'));
    const { result } = renderHook(() => usePaperSyncHold('p1'));
    await waitFor(() => expect(result.current.hold).toBe('pending'));
    let got: unknown;
    await act(async () => { got = await result.current.check(); });
    expect(got).toBe('unavailable');
    expect(result.current.current()).toBe('pending');
    expect(result.current.failed).toBe(true);
    expect(result.current.state?.pending).toBe(true);
  });

  it('처음부터 못 읽으면 checking 을 풀고(막지 않는다) failed', async () => {
    editStates.mockRejectedValue(new Error('끊김'));
    const { result } = renderHook(() => usePaperSyncHold('p1'));
    await waitFor(() => expect(result.current.checking).toBe(false));
    expect(result.current.failed).toBe(true);
    expect(result.current.hold).toBeNull();
  });

  it('기한을 넘기면 요청을 끊고 \'unavailable\'', async () => {
    editStates.mockResolvedValueOnce(mapOf(false));
    const { result } = renderHook(() => usePaperSyncHold('p1'));
    await waitFor(() => expect(result.current.checking).toBe(false));
    const signals: (AbortSignal | undefined)[] = [];
    editStates.mockImplementation((_ids: string[], signal?: AbortSignal) => { signals.push(signal); return new Promise(() => {}); });
    vi.useFakeTimers();
    try {
      let got: unknown = null;
      const asked = result.current.check().then((v) => { got = v; });
      await act(async () => { await vi.advanceTimersByTimeAsync(PAPER_SYNC_HOLD_CHECK_TIMEOUT_MS); });
      await asked;
      expect(got).toBe('unavailable');
      expect(signals[0]?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('OMR 문제지가 아니면 상태는 읽되 반영 대기·checking 이 없다', async () => {
    editStates.mockResolvedValue(mapOf(true));
    const { result } = renderHook(() => usePaperSyncHold('p1', false));
    expect(result.current.checking).toBe(false);
    await waitFor(() => expect(result.current.state?.pending).toBe(true));
    expect(result.current.hold).toBeNull();
  });

  it('다른 문제지로 옮긴 뒤 온 옛 문제지의 답은 버린다 — 새 문제지가 확인 중에 묶이지 않는다(코덱스 27R)', async () => {
    let finishA: (v: Map<string, State>) => void = () => {};
    editStates.mockImplementationOnce(() => new Promise((r) => { finishA = r; }));   // A 의 첫 물음 — 늦게 온다
    editStates.mockRejectedValueOnce(new Error('끊김'));                              // B 의 첫 물음 — 실패
    const { result, rerender } = renderHook(({ id }) => usePaperSyncHold(id), { initialProps: { id: 'pA' } });
    const oldCheck = result.current.check;
    rerender({ id: 'pB' });
    await waitFor(() => expect(result.current.checking).toBe(false));
    expect(result.current.failed).toBe(true);
    await act(async () => { finishA(new Map([['pA', STATE(true)]])); });
    expect(result.current.checking).toBe(false);                 // A 의 답이 B 를 덮지 않았다
    expect(result.current.hold).toBeNull();
    expect(result.current.current()).toBeNull();
    let stale: unknown;
    await act(async () => { stale = await oldCheck(); });        // 옛 문제지의 함수는 지금 차례를 건드리지 않는다
    expect(stale).toBe('unavailable');
    expect(editStates).toHaveBeenCalledTimes(2);
  });

  it('문제지 id 가 없으면 묻지 않고 늘 null', async () => {
    const { result } = renderHook(() => usePaperSyncHold(undefined));
    expect(await result.current.check()).toBeNull();
    expect(result.current.checking).toBe(false);
    expect(editStates).not.toHaveBeenCalled();
  });

  it('settle 은 돌고 있는 물음을 기다리고, 더 새 물음이 반영돼도 먼저 시작한 물음까지 기다린다(코덱스 31·33·72R)', async () => {
    editStates.mockResolvedValueOnce(mapOf(false));
    const { result } = renderHook(() => usePaperSyncHold('p1'));
    await waitFor(() => expect(result.current.checking).toBe(false));
    let finish: (v: Map<string, State>) => void = () => {};
    editStates.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    const since = result.current.mark();
    act(() => result.current.refresh());                                  // 창 복귀 물음
    let settled: boolean | null = null;
    const waiting = result.current.settle(since).then((v) => { settled = v; });
    await act(async () => { await Promise.resolve(); });
    expect(settled).toBeNull();                                           // 돌고 있는 물음을 기다린다
    await act(async () => { finish(mapOf(true)); await waiting; });
    expect(settled).toBe(true);

    let finishOld: (v: Map<string, State>) => void = () => {};
    editStates.mockImplementationOnce(() => new Promise((r) => { finishOld = r; }));   // 먼저 시작해 늦는 물음
    editStates.mockResolvedValueOnce(mapOf(false));                                    // 그 뒤 반영된 물음
    act(() => result.current.refresh());
    await act(async () => { await result.current.check(); });
    expect(result.current.pending?.()).toBe(true);   // 늦게 DB 에 닿아 더 새 상태를 볼 수 있다 — 끝날 때까지 '도는 중'(72R)
    let late: boolean | null = null;
    const lateWait = result.current.settle(result.current.mark()).then((v) => { late = v; });
    await act(async () => { await Promise.resolve(); });
    expect(late).toBeNull();
    await act(async () => { finishOld(mapOf(false)); await lateWait; });   // 같은 값 — 어긋남 없이 끝난다
    expect(late).toBe(true);
    expect(result.current.pending?.()).toBe(false);
  });

  it('settle 은 신호가 끊기면 돌고 있는 물음을 두고 그만둔다(코덱스 35R)', async () => {
    editStates.mockResolvedValueOnce(mapOf(false));
    const { result } = renderHook(() => usePaperSyncHold('p1'));
    await waitFor(() => expect(result.current.checking).toBe(false));
    editStates.mockImplementation(() => new Promise(() => {}));        // 물음이 끝나지 않는다
    act(() => result.current.refresh());
    const stop = new AbortController();
    let settled: boolean | null = null;
    const waiting = result.current.settle(result.current.mark(), stop.signal).then((v) => { settled = v; });
    await act(async () => { await Promise.resolve(); });
    expect(settled).toBeNull();
    await act(async () => { stop.abort(); await waiting; });
    expect(settled).toBe(false);
    // 이미 끊긴 신호면 기다리지도 않는다
    expect(await result.current.settle(undefined, stop.signal)).toBe(false);
  });
});
