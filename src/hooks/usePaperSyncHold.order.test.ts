import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

// 코덱스 70R — 요청 시작 차례와 DB 가 본 차례가 다를 때. 먼저 시작한 인쇄 확인이 줄에 서 있다가 늦게 DB 에 닿아 '받는 시험
// 지워짐(pending)' 을 보고, 뒤에 시작한 새로 고침은 먼저 닿아 '깨끗' 을 봤다. 버린 답이 반영된 값과 다르면 새로 물어야 한다.

const editStates = vi.fn();
vi.mock('@/lib/problem-paper/paper-edit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/problem-paper/paper-edit')>()),
  fetchPaperEditStates: (ids: string[], signal?: AbortSignal) => editStates(ids, signal),
}));

const { usePaperSyncHold } = await import('./usePaperSyncHold');

type State = { reason: null; inBook: boolean; pending: boolean; frozen: boolean; workbook: boolean; cardFileUrl?: string | null };
const STATE = (pending: boolean): State => ({ reason: null, inBook: false, pending, frozen: false, workbook: false });
const mapOf = (pending: boolean, extra: Partial<State> = {}) => new Map([['p1', { ...STATE(pending), ...extra }]]);
type Res = (v: Map<string, State>) => void;

/** 열고 '깨끗' 을 받은 뒤, 인쇄 확인(먼저 시작, 멈춤)과 창 복귀 새로 고침(뒤에 시작, 먼저 끝남 '깨끗')을 겹친다 */
async function overlap() {
  editStates.mockResolvedValueOnce(mapOf(false));
  const hook = renderHook(() => usePaperSyncHold('p1'));
  await waitFor(() => expect(hook.result.current.checking).toBe(false));
  let finishAction: Res = () => {};
  editStates.mockImplementationOnce(() => new Promise((r) => { finishAction = r; }));
  let action: Promise<unknown> = Promise.resolve();
  act(() => { action = hook.result.current.check(); });
  editStates.mockResolvedValueOnce(mapOf(false));
  await act(async () => { window.dispatchEvent(new Event('focus')); });
  await waitFor(() => expect(editStates).toHaveBeenCalledTimes(3));
  return { hook, action: () => action, finish: (v: Map<string, State>) => finishAction(v) };
}

beforeEach(() => {
  editStates.mockReset();
});

describe('usePaperSyncHold — 버린 답이 반영된 값과 다르면(코덱스 70R)', () => {
  it('DB 가 인쇄 확인을 뒤에 봤다(지워짐 뒤) — 새로 물어 반영 대기를 알고 그 값으로 답한다', async () => {
    const { hook, action, finish } = await overlap();
    editStates.mockResolvedValueOnce(mapOf(true));  // 새 물음은 두 요청 뒤에 DB 에 닿는다
    let got: unknown;
    await act(async () => { finish(mapOf(true)); got = await action(); });
    expect(got).toBe('pending');
    expect(hook.result.current.current()).toBe('pending');
    expect(editStates).toHaveBeenCalledTimes(4);
  });

  it('DB 가 인쇄 확인을 앞에 봤다(옛 상태) — 새로 물어 \'깨끗\' 이면 그대로 통과', async () => {
    const { hook, action, finish } = await overlap();
    editStates.mockResolvedValueOnce(mapOf(false));
    let got: unknown;
    await act(async () => { finish(mapOf(true)); got = await action(); });
    expect(got).toBeNull();
    expect(hook.result.current.current()).toBeNull();
  });

  it('버린 답이 반영된 값과 같으면 새로 묻지 않는다', async () => {
    const { action, finish } = await overlap();
    let got: unknown;
    await act(async () => { finish(mapOf(false)); got = await action(); });
    expect(got).toBeNull();
    expect(editStates).toHaveBeenCalledTimes(3);
  });

  it('카드 PDF 주소만 달라도 어긋남으로 본다', async () => {
    const { action, finish } = await overlap();
    editStates.mockResolvedValueOnce(mapOf(false, { cardFileUrl: 'https://a.example/new.pdf' }));
    await act(async () => { finish(mapOf(false, { cardFileUrl: 'https://a.example/new.pdf' })); await action(); });
    expect(editStates).toHaveBeenCalledTimes(4);
  });

  it('새 물음도 더 새 물음에 밀려 다르면 \'busy\' 로 멈춘다', async () => {
    const { hook, action, finish } = await overlap();
    let finishFresh: Res = () => {};
    editStates.mockImplementationOnce(() => new Promise((r) => { finishFresh = r; }));
    await act(async () => { finish(mapOf(true)); });
    await waitFor(() => expect(editStates).toHaveBeenCalledTimes(4));
    editStates.mockResolvedValueOnce(mapOf(false));   // 그 사이 창 복귀가 또 시작해 먼저 '깨끗'
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(editStates).toHaveBeenCalledTimes(5));
    let got: unknown;
    await act(async () => { finishFresh(mapOf(true)); got = await action(); });
    expect(got).toBe('busy');
    expect(hook.result.current.hold).toBeNull();      // 툴바 그림은 시작 차례 그대로
  });
});

describe('usePaperSyncHold — 어긋남은 풀릴 때까지 남는다(코덱스 71R)', () => {
  it('어긋남 뒤 새로 물은 것이 실패하면 \'unavailable\' 이 아니라 \'busy\'', async () => {
    const { action, finish } = await overlap();
    editStates.mockRejectedValueOnce(new Error('network'));
    let got: unknown;
    await act(async () => { finish(mapOf(true)); got = await action(); });
    expect(got).toBe('busy');
  });

  it('바탕 물음끼리 겹친 어긋남 — 그 전에 시작한 인쇄 확인의 \'깨끗\' 으로 허락하지 않고 새로 묻는다', async () => {
    editStates.mockResolvedValueOnce(mapOf(false));
    const hook = renderHook(() => usePaperSyncHold('p1'));
    await waitFor(() => expect(hook.result.current.checking).toBe(false));
    let finishOld: Res = () => {};
    editStates.mockImplementationOnce(() => new Promise((r) => { finishOld = r; }));       // 창 복귀 ① — 늦게 DB 에 닿는다
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    editStates.mockResolvedValueOnce(mapOf(false));                                        // 창 복귀 ② — 먼저 '깨끗'
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(editStates).toHaveBeenCalledTimes(3));
    let finishAction: Res = () => {};
    editStates.mockImplementationOnce(() => new Promise((r) => { finishAction = r; }));    // 인쇄 확인 — 옛 DB 를 본다
    let action: Promise<unknown> = Promise.resolve();
    act(() => { action = hook.result.current.check(); });
    await waitFor(() => expect(editStates).toHaveBeenCalledTimes(4));
    editStates.mockImplementationOnce(() => new Promise(() => {}));                         // 어긋남 뒤 바탕 다시 묻기(멈춤)
    await act(async () => { finishOld(mapOf(true)); });                                      // ① 이 지워진 시험을 봤다 → 어긋남
    await waitFor(() => expect(editStates).toHaveBeenCalledTimes(5));
    expect(hook.result.current.pending?.()).toBe(true);
    editStates.mockResolvedValueOnce(mapOf(true));                                           // 인쇄 확인의 새 물음
    let got: unknown;
    await act(async () => { finishAction(mapOf(false)); got = await action; });
    expect(got).toBe('pending');
    expect(editStates).toHaveBeenCalledTimes(6);
    // 어긋남은 풀렸지만 멈춘 바탕 물음은 끝나거나 제 기한까지 '도는 중' 이다 — 늦게 DB 에 닿아 더 새 상태를 볼 수 있다(코덱스 72R)
    expect(hook.result.current.pending?.()).toBe(true);
  });

  it('늦게 시작한 물음이 먼저 \'깨끗\' 으로 반영돼도 먼저 시작한 물음이 끝날 때까지 기다린다 — 다르면 어긋남(코덱스 72R)', async () => {
    editStates.mockResolvedValueOnce(mapOf(false));
    const hook = renderHook(() => usePaperSyncHold('p1'));
    await waitFor(() => expect(hook.result.current.checking).toBe(false));
    let finishOld: Res = () => {};
    editStates.mockImplementationOnce(() => new Promise((r) => { finishOld = r; }));   // 먼저 시작 — 시험이 지워진 뒤 DB 에 닿는다
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    editStates.mockResolvedValueOnce(mapOf(false));                                    // 늦게 시작해 먼저 '깨끗'
    let got: unknown;
    await act(async () => { got = await hook.result.current.check(); });
    expect(got).toBeNull();
    expect(hook.result.current.pending?.()).toBe(true);    // 먼저 시작한 물음이 아직 돈다 — 탭 옮기기·인쇄 앞 동기 확인이 멈춘다
    let settled: boolean | null = null;
    const waiting = hook.result.current.settle(hook.result.current.mark()).then((v) => { settled = v; });
    await act(async () => { await Promise.resolve(); });
    expect(settled).toBeNull();                            // 동작의 기다림도 그 물음을 기다린다
    editStates.mockResolvedValueOnce(mapOf(true));                                     // 어긋남 뒤 바탕 다시 묻기
    await act(async () => { finishOld(mapOf(true)); await waiting; });   // 다른 값 → 어긋남 → 다시 묻기까지 기다린다
    expect(settled).toBe(true);
    expect(editStates).toHaveBeenCalledTimes(4);
    await waitFor(() => expect(hook.result.current.hold).toBe('pending'));
    expect(hook.result.current.pending?.()).toBe(false);
  });

  it('바탕 물음이 어긋남을 만나면 스스로 한 번 새로 물어 풀린다', async () => {
    editStates.mockResolvedValueOnce(mapOf(false));
    const hook = renderHook(() => usePaperSyncHold('p1'));
    await waitFor(() => expect(hook.result.current.checking).toBe(false));
    let finishOld: Res = () => {};
    editStates.mockImplementationOnce(() => new Promise((r) => { finishOld = r; }));
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    editStates.mockResolvedValueOnce(mapOf(false));
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(editStates).toHaveBeenCalledTimes(3));
    editStates.mockResolvedValueOnce(mapOf(true));
    await act(async () => { finishOld(mapOf(true)); });
    await waitFor(() => expect(hook.result.current.hold).toBe('pending'));
    expect(editStates).toHaveBeenCalledTimes(4);
    expect(hook.result.current.pending?.()).toBe(false);
  });
});
