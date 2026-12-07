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

const { usePaperOmrGuard, PRINT_MODE_CHANGED_MESSAGE } = await import('./usePaperOmrGuard');
const { OMR_CARD_BUSY_MESSAGE } = await import('@/lib/problem-paper/omr-card-settle');

const CARD = { id: '00000000-0000-4000-8000-000000000060', name: '객관식 60', perSheet: 60 };
const URL = 'https://x.supabase.co/storage/v1/object/public/omr/c60.pdf';
type State = { reason: null; inBook: boolean; pending: boolean; frozen: boolean; workbook: boolean };
const STATE = (pending: boolean, frozen = false): State => ({ reason: null, inBook: false, pending, frozen, workbook: false });
const stateOf = (pending: boolean, frozen = false) => new Map([['paper-1', STATE(pending, frozen)]]);

beforeEach(() => {
  live.mockReset();
  toastError.mockReset();
  editStates.mockReset();
  live.mockResolvedValue({ missing: false, perSheet: 60, fileUrl: URL });
});

describe('usePaperOmrGuard — 번호 확인창 뒤 미뤄진 인쇄(코덱스 41~55R)', () => {
  it('번호 확인창 뒤 미뤄진 인쇄 — 확인을 마친 뒤 창으로 돌아왔으면 그 인쇄에는 확인 중 안내가 찍힌다(코덱스 41·42R)', async () => {
    editStates.mockResolvedValue(stateOf(false));
    const revision = vi.fn<() => Promise<boolean>>().mockResolvedValue(false);
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, revision, 'paper-1', true));
    await waitFor(() => expect(result.current.checking).toBe(false));
    await act(async () => { await result.current.check(); });              // 툴바의 (두 번째) 인쇄 직전 확인
    revision.mockImplementation(() => new Promise<boolean>(() => {}));    // 그 뒤 창 복귀 확인은 아직 돈다
    await act(async () => { window.dispatchEvent(new Event('focus')); });   // 창 복귀의 상태 물음 · 카드 읽기는 끝났다
    let captured: boolean | null = null;
    const print = vi.spyOn(window, 'print').mockImplementation(() => {
      window.dispatchEvent(new Event('beforeprint'));                     // 실제 브라우저처럼 인쇄 안에서 동기로
      captured = result.current.checking;
      window.dispatchEvent(new Event('afterprint'));
    });
    await act(async () => { result.current.printSoon(); await new Promise((r) => { setTimeout(r, 0); }); });
    expect(print).toHaveBeenCalledTimes(1);                               // 판 확인은 아직 돈다
    expect(captured).toBe(true);
    print.mockRestore();
  });

  // 코덱스 100R — 타이머 때 도는 읽기를 기다려 무엇이든 반영했으면 찍지 않는다(그 읽기가 '깨끗' 을 잡은 뒤 받는 시험이 지워졌을 수 있다)
  it('미뤄진 인쇄가 창 복귀 물음을 기다려 반영했으면 찍지 않고 다시 누르게 한다(코덱스 68·100R)', async () => {
    editStates.mockResolvedValue(stateOf(false));
    const revision = vi.fn<() => Promise<boolean>>().mockResolvedValue(false);
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, revision, 'paper-1', true));
    await waitFor(() => expect(result.current.checking).toBe(false));
    await act(async () => { await result.current.check(); });
    let release: (v: Map<string, State>) => void = () => {};
    editStates.mockImplementation(() => new Promise((r) => { release = r; }));
    await act(async () => { window.dispatchEvent(new Event('focus')); });   // 창 복귀의 상태 물음이 돈다
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    await act(async () => { result.current.printSoon(); await new Promise((r) => { setTimeout(r, 0); }); });
    expect(print).not.toHaveBeenCalled();                                 // 물음이 끝나기 전에는 찍지 않는다(68R)
    await act(async () => { release(stateOf(false)); await new Promise((r) => { setTimeout(r, 0); }); });
    expect(print).not.toHaveBeenCalled();                                 // 끝나도 찍지 않는다 — 다시 누르면 툴바 확인이 상태를 다시 묻는다
    expect(toastError).toHaveBeenCalledWith(OMR_CARD_BUSY_MESSAGE);
    print.mockRestore();
  });

  // 52R 의 그림(줄을 선 뒤 창 복귀) — 101R 부터는 면제를 빌리기 전에, 표를 받은 뒤 끝난 창 복귀 읽기 때문에 아예 찍지 않는다
  it('미뤄진 인쇄는 표를 받은 뒤 끝난 창 복귀 읽기가 있으면 찍지 않고 다시 누르게 한다(코덱스 52·101R)', async () => {
    editStates.mockResolvedValue(stateOf(false));
    const revision = vi.fn<() => Promise<boolean>>().mockResolvedValue(false);
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, revision, 'paper-1', true));
    await waitFor(() => expect(result.current.checking).toBe(false));
    await act(async () => { await result.current.check(); });              // 번호 확인창 뒤 두 번째 확인이 통과했다
    revision.mockImplementation(() => new Promise<boolean>(() => {}));    // 뒤의 확인은 끝나지 않는다
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    await act(async () => {
      result.current.printSoon();                                         // 미뤄진 인쇄가 줄을 섰다
      window.dispatchEvent(new Event('focus'));                           // 타이머 전에 창으로 돌아왔다 — 상태 물음·카드 읽기가 곧 끝난다
      await new Promise((r) => { setTimeout(r, 0); });
    });
    expect(print).not.toHaveBeenCalled();                                 // 그 읽기가 지운 시험을 봤을 수 있다 — 툴바 확인이 다시 묻게
    expect(toastError).toHaveBeenCalledWith(OMR_CARD_BUSY_MESSAGE);
    print.mockRestore();
  });

  it('미뤄진 인쇄는 줄을 선 뒤 새 확인이 시작됐으면 인쇄하지 않는다 — 창 복귀 없이도(코덱스 53R)', async () => {
    editStates.mockResolvedValue(stateOf(false));
    const revision = vi.fn<() => Promise<boolean>>().mockResolvedValue(false);
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, revision, 'paper-1', true));
    await waitFor(() => expect(result.current.checking).toBe(false));
    await act(async () => { await result.current.check(); });              // 번호 확인창 뒤 두 번째 확인이 통과했다
    revision.mockImplementation(() => new Promise<boolean>(() => {}));    // 새 확인은 아직 판을 보는 중
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    await act(async () => {
      result.current.printSoon();                                         // 미뤄진 인쇄가 줄을 섰다
      void result.current.check();                                        // 타이머 전에 툴바 인쇄를 또 눌렀다
      await new Promise((r) => { setTimeout(r, 0); });
    });
    expect(print).not.toHaveBeenCalled();                                 // 옛 문서를 새 확인 옆으로 찍지 않는다
    print.mockRestore();
  });

  it('번호 확인창을 닫은 뒤 효과가 돌기 전에 새 확인이 시작됐으면, 확인창을 연 그 확인의 표로 줄을 서도 인쇄하지 않는다(코덱스 56R)', async () => {
    editStates.mockResolvedValue(stateOf(false));
    const revision = vi.fn<() => Promise<boolean>>().mockResolvedValue(false);
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, revision, 'paper-1', true));
    await waitFor(() => expect(result.current.checking).toBe(false));
    await act(async () => { await result.current.check(); });              // 번호 확인창 뒤 두 번째 확인이 통과했다
    const ticket = result.current.printTicket();                          // 그 확인의 표를 받아 둔다(확인창 닫기 → 효과)
    revision.mockImplementation(() => new Promise<boolean>(() => {}));    // 새 확인은 아직 판을 보는 중
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    void result.current.check();                                          // 효과가 돌기 전에 툴바 인쇄를 또 눌렀다
    await act(async () => {
      result.current.printSoon(undefined, ticket);                        // 그 뒤에야 효과가 미뤄진 인쇄를 세운다
      await new Promise((r) => { setTimeout(r, 0); });
    });
    expect(print).not.toHaveBeenCalled();
    print.mockRestore();
  });

  it('미뤄진 인쇄를 기다리는 사이 답지에서 문제지로 바꾸면 인쇄하지 않고 다시 누르게 한다 — 답지 확인은 카드를 안 읽었다(코덱스 54R)', async () => {
    editStates.mockResolvedValue(stateOf(false));
    const { result, rerender } = renderHook(({ prints }) => usePaperOmrGuard(CARD, prints, async () => false, 'paper-1', true),
      { initialProps: { prints: false } });
    await waitFor(() => expect(result.current.checking).toBe(false));
    await act(async () => { await result.current.check(); });              // 답지로 끝난 확인 — 판만 봤다
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    act(() => { result.current.printSoon(); });
    rerender({ prints: true });                                           // 타이머 전에 학생용으로 돌아왔다(커밋까지)
    await act(async () => { await new Promise((r) => { setTimeout(r, 0); }); });
    expect(print).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith(PRINT_MODE_CHANGED_MESSAGE);
    await act(async () => { result.current.printSoon(); await new Promise((r) => { setTimeout(r, 0); }); });
    expect(print).not.toHaveBeenCalled();                                 // 그 확인으로는 여전히 안 된다 — 학생용으로 다시 확인해야 한다
    await act(async () => { await result.current.check(); });
    await act(async () => { result.current.printSoon(); await new Promise((r) => { setTimeout(r, 0); }); });
    expect(print).toHaveBeenCalledTimes(1);
    print.mockRestore();
  });

  it('미뤄진 인쇄 직전에 판 감시가 이미 바뀜을 확인했으면 인쇄하지 않는다(코덱스 43R)', async () => {
    editStates.mockResolvedValue(stateOf(false));
    const revision = vi.fn<() => Promise<boolean>>().mockResolvedValue(false);
    let stale = false;
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, revision, 'paper-1', true, () => stale));
    await waitFor(() => expect(result.current.checking).toBe(false));
    await act(async () => { await result.current.check(); });
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    await act(async () => {
      result.current.printSoon();
      stale = true;                                                       // 타이머 전에 감시가 바뀜을 확인했다
      await new Promise((r) => { setTimeout(r, 0); });
    });
    expect(print).not.toHaveBeenCalled();
    print.mockRestore();
  });

  it('미뤄진 인쇄는 그때의 페이지 잠금(그림·표지·글꼴 준비)도 본다 — 확인 뒤 타이머 전에 걸렸으면 인쇄하지 않는다(코덱스 49R)', async () => {
    editStates.mockResolvedValue(stateOf(false));
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, async () => false, 'paper-1', true, () => false));
    await waitFor(() => expect(result.current.checking).toBe(false));
    await act(async () => { await result.current.check(); });
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    let imagesLoading = false;
    await act(async () => {
      result.current.printSoon(() => imagesLoading);
      imagesLoading = true;                                               // '묻는 작품만' 을 꺼 새 그림을 받는 중이다
      await new Promise((r) => { setTimeout(r, 0); });
    });
    expect(print).not.toHaveBeenCalled();
    imagesLoading = false;
    await act(async () => { result.current.printSoon(() => imagesLoading); await new Promise((r) => { setTimeout(r, 0); }); });
    expect(print).toHaveBeenCalledTimes(1);
    print.mockRestore();
  });

  it('미뤄진 인쇄를 기다리는 사이 학생용에서 교사용으로 바꾸면 인쇄하지 않는다 — 둘 다 문제를 찍어도 정답이 든 판은 다르다(코덱스 55R)', async () => {
    editStates.mockResolvedValue(stateOf(false));
    const { result, rerender } = renderHook(({ mode }) => usePaperOmrGuard(CARD, true, async () => false, 'paper-1', true, undefined, mode),
      { initialProps: { mode: 'paper' } });
    await waitFor(() => expect(result.current.checking).toBe(false));
    await act(async () => { await result.current.check(); });              // 학생용으로 끝난 확인
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    act(() => { result.current.printSoon(); });
    rerender({ mode: 'teacher' });                                        // 타이머 전에 교사용으로 바꿨다(커밋까지)
    await act(async () => { await new Promise((r) => { setTimeout(r, 0); }); });
    expect(print).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith(PRINT_MODE_CHANGED_MESSAGE);
    await act(async () => { await result.current.check(); });              // 교사용으로 다시 확인하면 찍힌다
    await act(async () => { result.current.printSoon(); await new Promise((r) => { setTimeout(r, 0); }); });
    expect(print).toHaveBeenCalledTimes(1);
    print.mockRestore();
  });

  it('미뤄진 인쇄 — 확인 뒤 창 복귀 없이 시작한 상태 새로 고침(다시 보낸 뒤)이 아직 돌면 기다렸다 그 결과로 본다(코덱스 68R)', async () => {
    editStates.mockResolvedValue(stateOf(false));
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, async () => false, 'paper-1', true));
    await waitFor(() => expect(result.current.checking).toBe(false));
    await act(async () => { await result.current.check(); });              // 번호 확인창 뒤 두 번째 확인이 '깨끗' 으로 통과했다
    let release: (v: Map<string, State>) => void = () => {};
    editStates.mockImplementation(() => new Promise((r) => { release = r; }));
    act(() => { result.current.holdLink.refresh(); });                    // 다시 보내기가 끝나 새로 고침이 시작됐다(창 복귀 없이)
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    await act(async () => { result.current.printSoon(); await new Promise((r) => { setTimeout(r, 0); }); });
    expect(print).not.toHaveBeenCalled();                                 // 캐시된 '깨끗' 으로 찍지 않는다
    await act(async () => { release(stateOf(true)); await new Promise((r) => { setTimeout(r, 0); }); });
    expect(print).not.toHaveBeenCalled();                                 // 받는 시험이 지워져 반영 대기 — 멈춘다
    expect(toastError).toHaveBeenCalledTimes(1);
    print.mockRestore();
  });

  it('카드 문제지의 마지막 상태 물음이 끝나자마자 답지로 바뀌었는지 본다 — 더 새 물음이 멈춰도 답지 인쇄를 붙잡지 않는다(코덱스 68R)', async () => {
    editStates.mockResolvedValue(stateOf(false));
    const { result, rerender } = renderHook(({ prints }) => usePaperOmrGuard(CARD, prints, async () => false, 'paper-1', true),
      { initialProps: { prints: true } });
    await waitFor(() => expect(result.current.checking).toBe(false));
    const calls: Array<(v: Map<string, State>) => void> = [];
    editStates.mockImplementation(() => new Promise((r) => { calls.push(r); }));
    let done: boolean | null = null;
    void result.current.check().then((v) => { done = v; });
    await waitFor(() => expect(calls.length).toBe(1));                    // 첫 반영 대기 물음
    await act(async () => { calls[0](stateOf(false)); });
    await waitFor(() => expect(calls.length).toBe(2));                    // 판 확인 뒤 마지막 상태 물음
    rerender({ prints: false });                                          // 그 물음이 도는 사이 답지로 바꿨다
    act(() => { result.current.holdLink.refresh(); });                    // 그보다 늦게 시작한 물음은 멈춘다
    await act(async () => { calls[1](stateOf(false)); });
    await waitFor(() => expect(done).toBe(false), { timeout: 1000 });     // 8초를 기다리지 않고 판만 보고 통과한다
  });

  // 코덱스 74R — 확인창을 닫아 표를 받은 뒤 같은 화면에서 다른 문제지·판으로 바뀌면 옛 표로 인쇄하지 않는다
  it.each([
    ['그대로', 'paper-1', 'r1', 1],
    ['다른 문제지', 'paper-2', 'r1', 0],
    ['같은 문제지의 다른 판', 'paper-1', 'r2', 0],
  ])('표를 받은 뒤 문서가 %s 일 때 미뤄진 인쇄(코덱스 74R)', async (_, nextId, nextRev, prints) => {
    editStates.mockResolvedValue(new Map());
    const revision = vi.fn<() => Promise<boolean>>().mockResolvedValue(false);
    const { result, rerender } = renderHook(
      ({ id, rev }) => usePaperOmrGuard(undefined, true, revision, id, false, undefined, 'problems', rev),
      { initialProps: { id: 'paper-1', rev: 'r1' } },
    );
    await waitFor(() => expect(result.current.checking).toBe(false));
    await act(async () => { await result.current.check(); });              // 번호 확인창 뒤 두 번째 확인이 통과했다
    const ticket = result.current.printTicket();                          // 확인창을 닫으며 받은 표
    rerender({ id: nextId, rev: nextRev });                               // 효과가 돌기 전에 문서가 바뀌었다
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    await act(async () => {
      result.current.printSoon(undefined, ticket);
      await new Promise((r) => { setTimeout(r, 0); });
    });
    expect(print).toHaveBeenCalledTimes(prints);
    print.mockRestore();
  });
});
