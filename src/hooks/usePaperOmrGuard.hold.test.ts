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
const { PAPER_SYNC_HOLD_CHECK_TIMEOUT_MS } = await import('./usePaperSyncHold');
const { PAPER_EDIT_FROZEN_MESSAGE, PAPER_SYNC_PENDING_PRINT_MESSAGE } = await import('@/lib/problem-paper/paper-edit');

const CARD = { id: '00000000-0000-4000-8000-000000000060', name: '객관식 60', perSheet: 60 };
const URL = 'https://x.supabase.co/storage/v1/object/public/omr/c60.pdf';
type State = { reason: null; inBook: boolean; pending: boolean; frozen: boolean; workbook: boolean };
const STATE = (pending: boolean, frozen = false): State => ({ reason: null, inBook: false, pending, frozen, workbook: false });
const stateOf = (pending: boolean, frozen = false) => new Map([['paper-1', STATE(pending, frozen)]]);
const guard = (revision: () => Promise<boolean | 'unavailable'> = async () => false) =>
  renderHook(() => usePaperOmrGuard(CARD, true, revision, 'paper-1', true));

beforeEach(() => {
  live.mockReset();
  toastError.mockReset();
  editStates.mockReset();
  live.mockResolvedValue({ missing: false, perSheet: 60, fileUrl: URL });
});

describe('usePaperOmrGuard — 정답표 반영 대기(코덱스 23·25·26R)', () => {
  it('열 때 반영 대기를 알면 채점 전이어도 문제지·교사용을 막고 인쇄 직전에도 멈춘다', async () => {
    editStates.mockResolvedValue(stateOf(true));
    const { result } = guard();
    await waitFor(() => expect(result.current.hold).toBe('pending'));
    expect(result.current.blocked).toBe(true);
    await waitFor(() => expect(live).toHaveBeenCalled());   // 열 때의 카드 읽기
    live.mockClear();
    let stop: boolean | null = null;
    await act(async () => { stop = await result.current.check(); });
    expect(stop).toBe(true);
    expect(toastError).toHaveBeenCalledWith(PAPER_SYNC_PENDING_PRINT_MESSAGE);
    expect(live).not.toHaveBeenCalled();                    // 반영 대기면 카드를 다시 읽을 것도 없다
    expect(result.current.stopsNow()).toBe(true);
  });

  it('반영 대기인 채 채점됐으면 원장님께 알리라는 글로 멈춘다', async () => {
    editStates.mockResolvedValue(stateOf(true, true));
    const { result } = guard();
    await waitFor(() => expect(result.current.hold).toBe('frozen'));
    let stop: boolean | null = null;
    await act(async () => { stop = await result.current.check(); });
    expect(stop).toBe(true);
    expect(toastError).toHaveBeenCalledWith(PAPER_EDIT_FROZEN_MESSAGE);
  });

  it('열 때는 없다가 인쇄 직전에 반영 대기면 멈춘다 — 답지는 막지 않는다', async () => {
    editStates.mockResolvedValueOnce(stateOf(false)).mockResolvedValue(stateOf(true));
    const { result, rerender } = renderHook(({ prints }) => usePaperOmrGuard(CARD, prints, async () => false, 'paper-1', true),
      { initialProps: { prints: true } });
    await waitFor(() => expect(result.current.checking).toBe(false));
    expect(result.current.blocked).toBe(false);
    let stop: boolean | null = null;
    await act(async () => { stop = await result.current.check(); });
    expect(stop).toBe(true);
    expect(result.current.hold).toBe('pending');
    rerender({ prints: false });
    expect(result.current.blocked).toBe(false);
    let keyStop: boolean | null = null;
    await act(async () => { keyStop = await result.current.check(); });
    expect(keyStop).toBe(false);
  });

  it('묻지 못하면 아는 값으로 간다 — 몰랐으면 막지 않고, 알던 반영 대기면 막는다', async () => {
    editStates.mockResolvedValueOnce(stateOf(false)).mockRejectedValue(new Error('끊김'));
    const { result } = guard();
    await waitFor(() => expect(result.current.checking).toBe(false));
    let stop: boolean | null = null;
    await act(async () => { stop = await result.current.check(); });
    expect(stop).toBe(false);
    expect(toastError).not.toHaveBeenCalled();
    editStates.mockReset();
    editStates.mockResolvedValueOnce(stateOf(true)).mockRejectedValue(new Error('끊김'));
    await act(async () => { await result.current.holdLink.check(); });
    expect(result.current.hold).toBe('pending');
    await act(async () => { stop = await result.current.check(); });
    expect(stop).toBe(true);
  });

  it('확인이 멈추면 기한에 요청을 끊고 \'확인 못 함\' — 인쇄는 아는 값으로 간다(코덱스 24R)', async () => {
    editStates.mockResolvedValueOnce(stateOf(false));
    const { result } = guard();
    await waitFor(() => expect(result.current.checking).toBe(false));
    const signals: (AbortSignal | undefined)[] = [];
    editStates.mockImplementation((_ids: string[], signal?: AbortSignal) => { signals.push(signal); return new Promise(() => {}); });
    vi.useFakeTimers();
    try {
      let got: unknown = null;
      const asked = result.current.holdLink.check().then((v) => { got = v; });
      await act(async () => { await vi.advanceTimersByTimeAsync(PAPER_SYNC_HOLD_CHECK_TIMEOUT_MS); });
      await asked;
      expect(got).toBe('unavailable');
      expect(signals[0]?.aborted).toBe(true);
      let stop: boolean | null = null;
      const printing = result.current.check().then((v) => { stop = v; });
      // 카드 앞 · 카드 뒤(코덱스 61R) 두 번 묻는다 — 둘 다 기한으로 끝난다
      await act(async () => { await vi.advanceTimersByTimeAsync(PAPER_SYNC_HOLD_CHECK_TIMEOUT_MS * 2); });
      await printing;
      expect(stop).toBe(false);
      expect(toastError).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('다시 보내 반영되면(refresh) 풀린다 — 먼저 시작한 늦은 \'반영 대기\' 응답은 다시 잠그지 않는다(코덱스 26R)', async () => {
    editStates.mockResolvedValueOnce(stateOf(true));
    const { result } = guard();
    await waitFor(() => expect(result.current.hold).toBe('pending'));
    let finishOld: (v: Map<string, State>) => void = () => {};
    editStates.mockImplementationOnce(() => new Promise((r) => { finishOld = r; }));   // 인쇄 확인(먼저 시작)
    editStates.mockResolvedValueOnce(stateOf(false));                                   // 다시 보낸 뒤
    let old: Promise<unknown> = Promise.resolve();
    await act(async () => { old = result.current.holdLink.check(); });
    await act(async () => { result.current.holdLink.refresh(); });
    await waitFor(() => expect(result.current.hold).toBeNull());
    // 풀림 뒤의 판 확인은 먼저 시작한 인쇄 확인의 물음도 기다린다 — 늦게 DB 에 닿아 더 새 상태를 볼 수 있다(코덱스 72R)
    expect(result.current.blocked).toBe(true);
    // 버린 '반영 대기' 가 반영된 '깨끗' 과 어긋난다 — 새로 묻고 그 답으로 정한다(코덱스 70·71R)
    editStates.mockResolvedValue(stateOf(false));
    let got: unknown;
    await act(async () => { finishOld(stateOf(true)); got = await old; });
    expect(got).toBeNull();
    expect(result.current.hold).toBeNull();
    await waitFor(() => expect(result.current.blocked).toBe(false));
    expect(result.current.stopsNow()).toBe(false);
  });

  it('처음 묻는 동안은 문제지·교사용을 막고(checking), 기한이 지나면 막지 않는다(코덱스 26R)', async () => {
    editStates.mockImplementation(() => new Promise(() => {}));
    vi.useFakeTimers();
    try {
      const { result, rerender } = renderHook(({ prints }) => usePaperOmrGuard(CARD, prints, async () => false, 'paper-1', true),
        { initialProps: { prints: true } });
      expect(result.current.checking).toBe(true);
      expect(result.current.blocked).toBe(true);
      rerender({ prints: false });
      expect(result.current.blocked).toBe(false);                 // 답지는 그대로
      rerender({ prints: true });
      await act(async () => { await vi.advanceTimersByTimeAsync(PAPER_SYNC_HOLD_CHECK_TIMEOUT_MS); });
      expect(result.current.checking).toBe(false);
      expect(result.current.blocked).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('카드·판 확인을 기다리는 사이 반영 대기를 알게 되면 인쇄를 멈춘다(코덱스 25R)', async () => {
    editStates.mockResolvedValueOnce(stateOf(false)).mockResolvedValueOnce(stateOf(false));
    let finish: (v: boolean) => void = () => {};
    const revision = vi.fn<() => Promise<boolean>>()
      .mockImplementationOnce(async () => false)                        // 열 때 판 확인(코덱스 29R)
      .mockImplementationOnce(() => new Promise<boolean>((r) => { finish = r; }))
      .mockImplementation(async () => false);                           // 새 물음이 끝난 뒤 다시 본 판(코덱스 32R)
    const { result } = guard(revision);
    await waitFor(() => expect(result.current.checking).toBe(false));
    let stop: boolean | null = null;
    let printing: Promise<void> = Promise.resolve();
    await act(async () => { printing = result.current.check().then((v) => { stop = v; }); });
    await waitFor(() => expect(live).toHaveBeenCalledTimes(2));
    editStates.mockResolvedValueOnce(stateOf(true));
    await act(async () => { result.current.holdLink.refresh(); });   // 창 복귀 등으로 다시 물었다
    await waitFor(() => expect(result.current.hold).toBe('pending'));
    await act(async () => { finish(false); await printing; });
    expect(stop).toBe(true);
    expect(toastError).toHaveBeenCalledWith(PAPER_SYNC_PENDING_PRINT_MESSAGE);
  });

  it('인쇄 확인은 판을 보는 사이 시작한 반영 대기 물음이 끝날 때까지 기다린다(코덱스 32R)', async () => {
    editStates.mockResolvedValueOnce(stateOf(false)).mockResolvedValueOnce(stateOf(false));
    let finish: (v: boolean) => void = () => {};
    const revision = vi.fn<() => Promise<boolean>>()
      .mockImplementationOnce(async () => false)
      .mockImplementationOnce(() => new Promise<boolean>((r) => { finish = r; }))
      .mockImplementation(async () => false);
    const { result } = guard(revision);
    await waitFor(() => expect(result.current.checking).toBe(false));
    let stop: boolean | null = null;
    let printing: Promise<void> = Promise.resolve();
    await act(async () => { printing = result.current.check().then((v) => { stop = v; }); });
    await waitFor(() => expect(revision).toHaveBeenCalledTimes(2));
    let finishFocus: (v: Map<string, State>) => void = () => {};
    editStates.mockImplementationOnce(() => new Promise((r) => { finishFocus = r; }));
    await act(async () => { result.current.holdLink.refresh(); });  // 창 복귀 물음 — 다른 탭이 고쳤다
    await act(async () => { finish(false); });                        // 옛 판의 늦은 답
    expect(stop).toBeNull();
    await act(async () => { finishFocus(stateOf(true)); await printing; });
    expect(stop).toBe(true);
    expect(toastError).toHaveBeenCalledWith(PAPER_SYNC_PENDING_PRINT_MESSAGE);
  });

  it('답지로 갔다 오는 사이 반영 대기가 풀렸으면 물은 답이 아니라 지금 값으로 카드 확인까지 이어 간다(코덱스 34R)', async () => {
    editStates.mockResolvedValueOnce(stateOf(false));
    let finishRev: (v: boolean) => void = () => {};
    const revision = vi.fn<() => Promise<boolean>>()
      .mockImplementationOnce(async () => false)                                // 열 때 판 확인
      .mockImplementationOnce(() => new Promise<boolean>((r) => { finishRev = r; }))  // 답지일 때 본 판
      .mockImplementation(async () => false);
    const { result, rerender } = renderHook(({ prints }) => usePaperOmrGuard(CARD, prints, revision, 'paper-1', true),
      { initialProps: { prints: true } });
    await waitFor(() => expect(result.current.checking).toBe(false));
    let finishSync: (v: Map<string, State>) => void = () => {};
    editStates.mockImplementationOnce(() => new Promise((r) => { finishSync = r; }));
    let stop: boolean | null = null;
    let printing: Promise<void> = Promise.resolve();
    await act(async () => { printing = result.current.check().then((v) => { stop = v; }); });
    rerender({ prints: false });                                                // 묻는 사이 답지로
    await act(async () => { finishSync(stateOf(true)); });                      // 물은 답은 '반영 대기'
    await waitFor(() => expect(revision).toHaveBeenCalledTimes(2));
    rerender({ prints: true });                                                 // 다시 문제지로
    const reads = live.mock.calls.length;
    live.mockResolvedValue({ missing: true });                                  // 그사이 카드가 지워졌다
    editStates.mockResolvedValueOnce(stateOf(false));
    await act(async () => { result.current.holdLink.refresh(); });             // 다른 탭이 다시 보내 풀렸다
    await waitFor(() => expect(result.current.hold).toBeNull());
    await act(async () => { finishRev(false); await printing; });
    expect(live.mock.calls.length).toBeGreaterThan(reads);                      // 카드를 다시 읽었다
    expect(stop).toBe(true);
  });

  it('OMR 문제지가 아니면 상태는 묻되(수정 입구) 반영 대기로 막지 않는다', async () => {
    editStates.mockResolvedValue(stateOf(true));
    const { result } = renderHook(() => usePaperOmrGuard(undefined, true, async () => false, 'paper-1', false));
    await waitFor(() => expect(result.current.holdLink.state?.pending).toBe(true));
    expect(result.current.checking).toBe(false);
    expect(result.current.hold).toBeNull();
    expect(result.current.blocked).toBe(false);
  });

  it('OMR 문제지가 아니면 인쇄 직전에 상태를 다시 묻지 않는다 — 멈춘 상태 조회가 판 확인을 늦추지 않게(코덱스 27R)', async () => {
    editStates.mockResolvedValue(stateOf(false));
    const revision = vi.fn(async () => false);
    const { result } = renderHook(() => usePaperOmrGuard(undefined, true, revision, 'paper-1', false));
    await waitFor(() => expect(editStates).toHaveBeenCalledTimes(1));   // 툴바용 열 때 물음은 그대로
    editStates.mockImplementation(() => new Promise(() => {}));
    let stop: boolean | null = null;
    await act(async () => { stop = await result.current.check(); });
    expect(stop).toBe(false);
    expect(editStates).toHaveBeenCalledTimes(1);
    expect(revision).toHaveBeenCalled();
  });

  it('카드 첫 읽기가 끝나기 전에는 문제지·교사용을 막고(cardChecking) 답지는 막지 않는다(코덱스 27R)', async () => {
    editStates.mockResolvedValue(stateOf(false));
    let finish: (v: unknown) => void = () => {};
    live.mockReset();
    live.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    const { result, rerender } = renderHook(({ prints }) => usePaperOmrGuard(CARD, prints, async () => false, 'paper-1', true),
      { initialProps: { prints: true } });
    await waitFor(() => expect(result.current.holdLink.checking).toBe(false));
    expect(result.current.cardChecking).toBe(true);
    expect(result.current.blocked).toBe(true);
    rerender({ prints: false });
    expect(result.current.blocked).toBe(false);
    rerender({ prints: true });
    await act(async () => { finish({ missing: true, perSheet: null, fileUrl: null }); });
    await waitFor(() => expect(result.current.cardChecking).toBe(false));
    expect(result.current.blocked).toBe(true);                   // 이제는 '없어짐' 으로 막는다
    expect(result.current.live.drift).toEqual({ kind: 'missing' });
  });

  it('문제지 id 가 없으면 묻지 않는다', async () => {
    const { result } = renderHook(() => usePaperOmrGuard(undefined, true, async () => false));
    await act(async () => { await result.current.check(); });
    expect(editStates).not.toHaveBeenCalled();
  });
});
