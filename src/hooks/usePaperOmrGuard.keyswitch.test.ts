import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

// 코덱스 70R — 인쇄 직전 확인이 카드·상태 읽기를 기다리는 사이 답지로 바꾸면 그 기다림을 끊고 판만 본다(멈춘 카드 읽기가
// 답지 인쇄를 8초 붙잡았다). 그리고 상태 물음이 'busy'(먼저·늦게 시작한 물음이 다른 상태를 봄)면 문제지 인쇄를 멈춘다.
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
const READ = { missing: false, perSheet: 60, fileUrl: URL };
const VIEWED = '2026-12-06T02:30:00.123456+00:00';
const STATE = (pending = false) => new Map([['paper-1', {
  reason: null, inBook: false, pending, frozen: false, workbook: false, cardUnverified: false, cardFileUrl: URL, cardRevision: VIEWED,
}]]);

/** 판 확인 — `hold()` 뒤의 확인은 손으로 끝낼 때까지 붙잡는다 */
function revisionGate() {
  let held = false;
  let release: (v: boolean) => void = () => {};
  const calls = { n: 0 };
  const check = () => {
    calls.n++;
    return held ? new Promise<boolean>((r) => { release = r; }) : Promise.resolve(false);
  };
  return { check, calls, hold: () => { held = true; }, unhold: () => { held = false; }, release: (v: boolean) => release(v) };
}

const guard = (check: () => Promise<boolean>) => renderHook(({ p }) =>
  usePaperOmrGuard(CARD, p, check, 'paper-1', true, undefined, undefined, VIEWED), { initialProps: { p: true } });

beforeEach(() => {
  live.mockReset();
  toastError.mockReset();
  editStates.mockReset();
  live.mockResolvedValue(READ);
});

describe('usePaperOmrGuard — 답지로 바꾸면 OMR 기다림을 끊는다(코덱스 70R)', () => {
  it('마지막 상태 물음 뒤 멈춘 카드 읽기를 기다리는 중 답지로 바꾸면 곧바로 판만 보고 인쇄한다', async () => {
    const queue: ((m: Map<string, unknown>) => void)[] = [];
    let gating = false;
    editStates.mockImplementation(() => (gating ? new Promise((r) => { queue.push(r); }) : Promise.resolve(STATE())));
    const rev = revisionGate();
    const { result, rerender } = guard(rev.check);
    await waitFor(() => expect(result.current.checking).toBe(false));
    rev.hold();
    const before = rev.calls.n;
    let pending!: Promise<boolean>;
    act(() => { pending = result.current.check(); });
    await waitFor(() => expect(rev.calls.n).toBe(before + 1));
    gating = true;
    await act(async () => { rev.release(false); });
    await waitFor(() => expect(queue.length).toBe(1));                 // 마지막 상태 물음
    live.mockReturnValueOnce(new Promise(() => {}));                   // 끝나지 않는 카드 읽기
    act(() => { void result.current.live.recheck(); });
    let stop: boolean | null = null;
    void pending.then((v) => { stop = v; });
    await act(async () => { queue[0](STATE()); });
    await new Promise((r) => setTimeout(r, 20));
    expect(stop).toBe(null);                                           // 문제지면 그대로 기다린다(음성 대조)
    rev.unhold();
    const revBefore = rev.calls.n;
    rerender({ p: false });
    await waitFor(() => expect(stop).toBe(false));                     // 8초 기한이 아니라 곧바로
    expect(rev.calls.n).toBe(revBefore + 1);                           // 판은 다시 본다
    expect(toastError).not.toHaveBeenCalled();
  });

  it('판 확인 뒤 멈춘 카드 읽기를 기다리는 중 답지로 바꿔도 곧바로 판만 본다', async () => {
    editStates.mockResolvedValue(STATE());
    const rev = revisionGate();
    const { result, rerender } = guard(rev.check);
    await waitFor(() => expect(result.current.checking).toBe(false));
    rev.hold();
    const before = rev.calls.n;
    let pending!: Promise<boolean>;
    act(() => { pending = result.current.check(); });
    await waitFor(() => expect(rev.calls.n).toBe(before + 1));         // 인쇄 직전 판 확인
    live.mockReturnValueOnce(new Promise(() => {}));
    act(() => { void result.current.live.recheck(); });               // 그 사이 시작한 카드 읽기(창 복귀)
    let stop: boolean | null = null;
    void pending.then((v) => { stop = v; });
    await act(async () => { rev.release(false); });
    await new Promise((r) => setTimeout(r, 20));
    expect(stop).toBe(null);
    rev.unhold();
    rerender({ p: false });
    await waitFor(() => expect(stop).toBe(false));
  });

  it('마지막 상태 물음이 멈춘 채 답지로 바꿔도 곧바로 판만 본다(코덱스 71R)', async () => {
    let gating = false;
    editStates.mockImplementation(() => (gating ? new Promise(() => {}) : Promise.resolve(STATE())));
    const rev = revisionGate();
    const { result, rerender } = guard(rev.check);
    await waitFor(() => expect(result.current.checking).toBe(false));
    rev.hold();
    const before = rev.calls.n;
    let pending!: Promise<boolean>;
    act(() => { pending = result.current.check(); });
    await waitFor(() => expect(rev.calls.n).toBe(before + 1));
    const asked = editStates.mock.calls.length;
    gating = true;
    await act(async () => { rev.release(false); });
    await waitFor(() => expect(editStates.mock.calls.length).toBe(asked + 1));   // 마지막 상태 물음(멈춤)
    let stop: boolean | null = null;
    void pending.then((v) => { stop = v; });
    await new Promise((r) => setTimeout(r, 20));
    expect(stop).toBe(null);                                                       // 문제지면 그대로 기다린다(음성 대조)
    rev.unhold();
    const revBefore = rev.calls.n;
    rerender({ p: false });
    await waitFor(() => expect(stop).toBe(false));
    expect(rev.calls.n).toBe(revBefore + 1);
    expect(toastError).not.toHaveBeenCalled();
  });

  it('인쇄 확인의 카드 읽기가 멈춘 채 답지로 바꿔도 곧바로 판만 본다 — 카드 요청은 풀지 않는다(코덱스 72R)', async () => {
    editStates.mockResolvedValue(STATE());
    const rev = revisionGate();
    const { result, rerender } = guard(rev.check);
    await waitFor(() => expect(result.current.checking).toBe(false));
    const reads = live.mock.calls.length;
    live.mockReturnValueOnce(new Promise(() => {}));                   // 인쇄 확인의 카드 읽기 — 끝나지 않는다
    let stop: boolean | null = null;
    act(() => { void result.current.check().then((v) => { stop = v; }); });
    await waitFor(() => expect(live.mock.calls.length).toBe(reads + 1));
    await new Promise((r) => setTimeout(r, 20));
    expect(stop).toBe(null);                                           // 문제지면 그대로 기다린다(음성 대조)
    const revBefore = rev.calls.n;
    rerender({ p: false });
    await waitFor(() => expect(stop).toBe(false));                     // 8초 기한이 아니라 곧바로
    expect(rev.calls.n).toBe(revBefore + 1);                           // 판은 본다
    expect(result.current.live.pending?.()).toBe(true);                // 카드 읽기는 제 기한까지 돈다
    expect(toastError).not.toHaveBeenCalled();
  });

  it('확인하는 사이 학생용에서 교사용으로 바꾸면 그 확인은 아무 인쇄도 허락하지 않는다(코덱스 73R)', async () => {
    editStates.mockResolvedValue(STATE());
    const rev = revisionGate();
    const { result, rerender } = renderHook(({ mode }) =>
      usePaperOmrGuard(CARD, true, rev.check, 'paper-1', true, undefined, mode, VIEWED), { initialProps: { mode: 'paper' } });
    await waitFor(() => expect(result.current.checking).toBe(false));
    rev.hold();
    const before = rev.calls.n;
    let stop: boolean | null = null;
    act(() => { void result.current.check().then((v) => { stop = v; }); });
    await waitFor(() => expect(rev.calls.n).toBe(before + 1));
    rerender({ mode: 'teacher' });                                     // 확인이 도는 사이 교사용(정답이 든다)으로
    rev.unhold();
    await act(async () => { rev.release(false); });
    await waitFor(() => expect(stop).toBe(true));
    expect(toastError).toHaveBeenCalledWith(PRINT_MODE_CHANGED_MESSAGE);
    expect(result.current.printTicket().gen).toBe(-1);                // 미뤄진 인쇄에 줄 표도 없다
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    await act(async () => { result.current.printSoon(); await new Promise((r) => { setTimeout(r, 0); }); });
    expect(print).not.toHaveBeenCalled();
    print.mockRestore();
  });

  it('상태 물음이 \'busy\' 면 문제지 인쇄를 멈추고 다시 누르게 한다', async () => {
    editStates.mockResolvedValueOnce(STATE());
    const { result } = guard(revisionGate().check);
    await waitFor(() => expect(result.current.checking).toBe(false));
    // 인쇄 확인의 첫 물음(먼저 시작, 늦게 끝남 '반영 대기')과 창 복귀(뒤에 시작, 먼저 '깨끗')가 겹치고, 새로 물은 것도 또 밀린다
    let finishAction: (m: Map<string, unknown>) => void = () => {};
    let finishFresh: (m: Map<string, unknown>) => void = () => {};
    editStates.mockImplementationOnce(() => new Promise((r) => { finishAction = r; }));
    let pending!: Promise<boolean>;
    act(() => { pending = result.current.check(); });
    await waitFor(() => expect(editStates).toHaveBeenCalledTimes(2));
    editStates.mockResolvedValueOnce(STATE());
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(editStates).toHaveBeenCalledTimes(3));
    editStates.mockImplementationOnce(() => new Promise((r) => { finishFresh = r; }));
    await act(async () => { finishAction(STATE(true)); });
    await waitFor(() => expect(editStates).toHaveBeenCalledTimes(4));
    editStates.mockResolvedValueOnce(STATE());
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(editStates).toHaveBeenCalledTimes(5));
    let stop: boolean | null = null;
    await act(async () => { finishFresh(STATE(true)); stop = await pending; });
    expect(stop).toBe(true);
    expect(toastError).toHaveBeenCalledWith(OMR_CARD_BUSY_MESSAGE);
  });
});
