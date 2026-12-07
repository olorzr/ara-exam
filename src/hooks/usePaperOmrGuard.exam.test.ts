import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const live = vi.fn();
vi.mock('@/lib/problem-paper/omr-cards', () => ({ fetchOmrCardLive: (id: string) => live(id) }));
const toastError = vi.fn();
vi.mock('sonner', () => ({ toast: { error: (m: string) => toastError(m) } }));
const editStates = vi.fn();
vi.mock('@/lib/problem-paper/paper-edit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/problem-paper/paper-edit')>()),
  fetchPaperEditStates: (ids: string[], signal?: AbortSignal) => editStates(ids, signal),
}));

const { usePaperOmrGuard } = await import('./usePaperOmrGuard');
const { PAPER_SYNC_PENDING_PRINT_MESSAGE } = await import('@/lib/problem-paper/paper-edit');
const { OMR_CARD_BUSY_MESSAGE, OMR_CARD_SETTLE_TIMEOUT_MS } = await import('@/lib/problem-paper/omr-card-settle');

const CARD = { id: '00000000-0000-4000-8000-000000000060', name: '객관식 60', perSheet: 60 };
const URL = 'https://x.supabase.co/storage/v1/object/public/omr/c60.pdf';
const READ = { missing: false, perSheet: 60, fileUrl: URL };
const STATE = (pending: boolean, cardUnverified = false) => new Map([['paper-1', {
  reason: null, inBook: false, pending, frozen: false, workbook: false, cardUnverified,
}]]);
const guard = () => renderHook(() => usePaperOmrGuard(CARD, true, async () => false, 'paper-1', true));

beforeEach(() => {
  live.mockReset();
  toastError.mockReset();
  editStates.mockReset();
  live.mockResolvedValue(READ);
});

describe('usePaperOmrGuard — 받는 시험(코덱스 61R)', () => {
  it('카드를 읽는 사이 받는 시험이 지워지면 멈춘다 — 카드를 읽은 뒤 반영 대기를 다시 묻는다', async () => {
    let examGone = false;
    editStates.mockImplementation(async () => STATE(examGone));
    const { result } = guard();
    await waitFor(() => expect(result.current.checking).toBe(false));
    let finishRead: (v: typeof READ) => void = () => {};
    live.mockImplementation(() => new Promise<typeof READ>((r) => { finishRead = r; }));
    const before = editStates.mock.calls.length;
    let pending!: Promise<boolean>;
    act(() => { pending = result.current.check(); });
    await waitFor(() => expect(live).toHaveBeenCalledTimes(2));   // 인쇄 직전의 카드 다시 읽기
    expect(editStates.mock.calls.length).toBe(before + 1);        // 처음 물음은 카드 읽기 앞에서 끝났다
    examGone = true;                     // 관리자센터가 채점 전 시험을 지웠다 — 판도 카드도 그대로다
    let stop: boolean | null = null;
    await act(async () => { finishRead(READ); stop = await pending; });
    expect(stop).toBe(true);
    expect(toastError).toHaveBeenCalledWith(PAPER_SYNC_PENDING_PRINT_MESSAGE);
  });

  it('카드를 읽는 사이 답지로 바꾸면 반영 대기를 다시 묻지 않고 판만 본다(코덱스 62R)', async () => {
    editStates.mockResolvedValue(STATE(false));
    const { result, rerender } = renderHook(({ prints }) => usePaperOmrGuard(CARD, prints, async () => false, 'paper-1', true),
      { initialProps: { prints: true } });
    await waitFor(() => expect(result.current.checking).toBe(false));
    let finishRead: (v: typeof READ) => void = () => {};
    live.mockImplementation(() => new Promise<typeof READ>((r) => { finishRead = r; }));
    const before = editStates.mock.calls.length;
    let pending!: Promise<boolean>;
    act(() => { pending = result.current.check(); });
    await waitFor(() => expect(live).toHaveBeenCalledTimes(2));
    editStates.mockImplementation(() => new Promise(() => {}));   // 다시 물으면 멈춘다 — 묻지 않아야 한다
    rerender({ prints: false });                                   // 카드를 읽는 사이 답지로
    let stop: boolean | null = null;
    await act(async () => { finishRead(READ); stop = await pending; });
    expect(stop).toBe(false);
    expect(editStates.mock.calls.length).toBe(before + 1);
  });

  it('카드를 읽은 뒤의 두 번째 반영 대기 물음 사이 답지로 바꾸면 카드 정리를 기다리지 않고 판만 본다(코덱스 63R)', async () => {
    editStates.mockResolvedValue(STATE(false));
    const { result, rerender } = renderHook(({ prints }) => usePaperOmrGuard(CARD, prints, async () => false, 'paper-1', true),
      { initialProps: { prints: true } });
    await waitFor(() => expect(result.current.checking).toBe(false));
    let finishHold: (v: ReturnType<typeof STATE>) => void = () => {};
    let calls = 0;
    editStates.mockImplementation(() => (++calls === 2
      ? new Promise((r) => { finishHold = r; })   // 카드를 읽은 뒤의 두 번째 물음만 붙잡는다
      : Promise.resolve(STATE(false))));
    let pending!: Promise<boolean>;
    act(() => { pending = result.current.check(); });
    await waitFor(() => expect(calls).toBe(2));
    live.mockImplementation(() => new Promise(() => {}));   // 이제 카드 읽기는 멈춘다 — 기다리면 8초 묶인다
    const reads = live.mock.calls.length;
    act(() => { window.dispatchEvent(new Event('focus')); });   // 창 복귀 읽기가 멈춘 채 돈다
    expect(live.mock.calls.length).toBe(reads + 1);
    rerender({ prints: false });                             // 물음을 기다리는 사이 답지로
    let stop: boolean | null = null;
    await act(async () => { finishHold(STATE(false)); stop = await pending; });
    expect(stop).toBe(false);   // 고치기 전에는 창 복귀 카드 읽기를 8초 기다렸다(테스트 기한 5초에 걸린다)
  });

  it('마지막 물음이 깨끗하게 끝난 뒤 카드 읽기를 기다리는 사이 시험이 지워지면 상태를 다시 물어 멈춘다(코덱스 99R)', async () => {
    let examGone = false;
    editStates.mockResolvedValue(STATE(false));
    const { result } = guard();
    await waitFor(() => expect(result.current.checking).toBe(false));
    const base = editStates.mock.calls.length;
    let finishLast: (v: ReturnType<typeof STATE>) => void = () => {};
    editStates.mockImplementation(() => (editStates.mock.calls.length === base + 2
      ? new Promise((r) => { finishLast = r; })   // 판 확인 뒤의 마지막 물음만 붙잡는다
      : Promise.resolve(STATE(examGone))));
    let finishRead: (v: typeof READ) => void = () => {};
    live.mockImplementation(() => (live.mock.calls.length === 3
      ? new Promise<typeof READ>((r) => { finishRead = r; })   // 창 복귀 카드 읽기만 붙잡는다
      : Promise.resolve(READ)));
    let pending!: Promise<boolean>;
    act(() => { pending = result.current.check(); });
    await waitFor(() => expect(editStates.mock.calls.length).toBe(base + 2));
    act(() => { window.dispatchEvent(new Event('focus')); });    // 마지막 물음을 기다리는 사이 창 복귀 — 카드 읽기가 돈다
    await waitFor(() => expect(live).toHaveBeenCalledTimes(3));
    await act(async () => { finishLast(STATE(false)); });        // 마지막 물음은 받는 시험을 확인했다
    examGone = true;                                             // 카드 읽기를 기다리는 사이 관리자센터가 시험을 지웠다
    let stop: boolean | null = null;
    await act(async () => { finishRead(READ); stop = await pending; });   // 카드는 그대로 돌아온다
    expect(stop).toBe(true);
    expect(toastError).toHaveBeenCalledWith(PAPER_SYNC_PENDING_PRINT_MESSAGE);
  });

  // 코덱스 100R — 마지막 물음이 도는 사이 카드 읽기가 **같은 결과로** 먼저 끝나면, 물음 뒤에 잡은 차례로는 기다릴 것이 없어 다시 묻지 않았다
  it('마지막 물음이 도는 사이 카드 읽기가 같은 결과로 끝나도 상태를 다시 물어, 시험이 지워졌으면 멈춘다(코덱스 100R)', async () => {
    let examGone = false;
    editStates.mockResolvedValue(STATE(false));
    const { result } = guard();
    await waitFor(() => expect(result.current.checking).toBe(false));
    const base = editStates.mock.calls.length;
    let finishLast: (v: ReturnType<typeof STATE>) => void = () => {};
    editStates.mockImplementation(() => (editStates.mock.calls.length === base + 2
      ? new Promise((r) => { finishLast = r; })   // 판 확인 뒤의 마지막 물음만 붙잡는다
      : Promise.resolve(STATE(examGone))));
    let pending!: Promise<boolean>;
    act(() => { pending = result.current.check(); });
    await waitFor(() => expect(editStates.mock.calls.length).toBe(base + 2));
    await act(async () => { await result.current.live.recheck(); });   // 물음을 기다리는 사이 카드 읽기가 같은 결과로 끝났다
    examGone = true;                     // 마지막 물음은 깨끗한 스냅샷을 잡았고, 그 답이 오기 전에 관리자센터가 시험을 지웠다
    let stop: boolean | null = null;
    await act(async () => { finishLast(STATE(false)); stop = await pending; });
    expect(stop).toBe(true);
    expect(editStates.mock.calls.length).toBe(base + 3);
    expect(toastError).toHaveBeenCalledWith(PAPER_SYNC_PENDING_PRINT_MESSAGE);
  });

  /** 100R 처럼 마지막 물음을 붙잡고 그 사이 카드 읽기를 끝낸 뒤, 다시 묻는 물음(base+3)을 `retry` 로 답한다 */
  async function finalRetry(retry: () => Promise<unknown>, onRelease: () => void = () => {}) {
    editStates.mockResolvedValue(STATE(false));
    const { result } = guard();
    await waitFor(() => expect(result.current.checking).toBe(false));
    const base = editStates.mock.calls.length;
    let finishLast: (v: ReturnType<typeof STATE>) => void = () => {};
    editStates.mockImplementation(() => {
      const n = editStates.mock.calls.length;
      if (n === base + 2) return new Promise((r) => { finishLast = r; });
      return n === base + 3 ? retry() : Promise.resolve(STATE(false));
    });
    let pending!: Promise<boolean>;
    act(() => { pending = result.current.check(); });
    await waitFor(() => expect(editStates.mock.calls.length).toBe(base + 2));
    await act(async () => { await result.current.live.recheck(); });   // 물음을 기다리는 사이 카드 읽기가 끝났다 — 다시 물어야 한다
    onRelease();
    let stop: boolean | null = null;
    await act(async () => { finishLast(STATE(false)); stop = await pending; });
    return { stop, calls: editStates.mock.calls.length - base };
  }

  // 코덱스 101R — 꼭 다시 물어야 했던 물음이 실패하면 앞의 깨끗한 답으로 인쇄했다(첫 물음은 예전처럼 막지 않는다)
  it('다시 묻는 마지막 물음이 실패하면 앞의 깨끗한 답으로 인쇄하지 않는다(코덱스 101R)', async () => {
    const { stop, calls } = await finalRetry(() => Promise.reject(new Error('network')));
    expect(calls).toBe(3);
    expect(stop).toBe(true);
    expect(toastError).toHaveBeenCalledWith(OMR_CARD_BUSY_MESSAGE);
  });

  // 코덱스 101R — 다시 묻는 물음도 공용 기한(첫 마지막 물음부터 8초) 안에서 — 7초에 다시 물은 요청이 멈추면 제 기한까지 붙잡았다
  it('다시 묻는 마지막 물음이 멈추면 공용 기한의 남은 몫에서 멈춘다(코덱스 101R)', async () => {
    const realNow = Date.now.bind(Date);
    let skew = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + skew);
    try {
      const began = realNow();
      const { stop } = await finalRetry(() => new Promise(() => {}), () => { skew = OMR_CARD_SETTLE_TIMEOUT_MS - 700; });
      expect(stop).toBe(true);
      expect(realNow() - began).toBeLessThan(4000);   // 다시 물은 요청의 제 기한(8초)을 기다리지 않는다
      expect(toastError).toHaveBeenCalledWith(OMR_CARD_BUSY_MESSAGE);
    } finally {
      clock.mockRestore();
    }
  });

  it('받는 시험을 못 물었으면(card_unverified) 인쇄는 막지 않는다', async () => {
    editStates.mockResolvedValue(STATE(false, true));
    const { result } = guard();
    await waitFor(() => expect(result.current.checking).toBe(false));
    let stop: boolean | null = null;
    await act(async () => { stop = await result.current.check(); });
    expect(stop).toBe(false);
    expect(toastError).not.toHaveBeenCalled();
  });

  it('채점 전 반영 대기인데 카드가 없어졌으면 다시 보내라 대신 카드 문제를 알린다(코덱스 98R)', async () => {
    live.mockResolvedValue({ missing: true, perSheet: null, fileUrl: null });
    editStates.mockResolvedValue(STATE(true));
    const { result } = guard();
    await waitFor(() => expect(result.current.checking).toBe(false));
    let stop: boolean | null = null;
    await act(async () => { stop = await result.current.check(); });
    expect(stop).toBe(true);
    expect(toastError).toHaveBeenCalledWith(expect.stringContaining("'객관식 60' 카드가 관리자센터에서 없어졌어요"));
    expect(toastError).not.toHaveBeenCalledWith(PAPER_SYNC_PENDING_PRINT_MESSAGE);
  });
});

