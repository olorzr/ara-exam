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

describe('usePaperOmrGuard — 열 때의 판 확인(코덱스 28~31R)', () => {
  it('열 때 판 확인은 카드·반영 대기 첫 읽기가 끝난 뒤에 하고, 끝날 때까지 문서를 가린다(코덱스 29R)', async () => {
    let finishSync: (v: Map<string, State>) => void = () => {};
    let finishCard: (v: unknown) => void = () => {};
    let finishRev: (v: boolean) => void = () => {};
    editStates.mockImplementationOnce(() => new Promise((r) => { finishSync = r; }));
    live.mockReset();
    live.mockImplementationOnce(() => new Promise((r) => { finishCard = r; }));
    const revision = vi.fn(() => new Promise<boolean>((r) => { finishRev = r; }));
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, revision, 'paper-1', true));
    await act(async () => { finishCard({ missing: false, perSheet: 60, fileUrl: URL }); });
    expect(revision).not.toHaveBeenCalled();                     // 반영 대기 읽기가 아직이다
    await act(async () => { finishSync(stateOf(false)); });
    await waitFor(() => expect(revision).toHaveBeenCalledTimes(1));
    expect(result.current.checking).toBe(true);
    expect(result.current.blocked).toBe(true);
    await act(async () => { finishRev(false); });
    await waitFor(() => expect(result.current.blocked).toBe(false));
    expect(result.current.checking).toBe(false);
  });

  it('열 때 판 확인을 기다리는 사이 시작한 카드 읽기(창 복귀)가 끝날 때까지 가린다 — 카드가 지워졌으면 그대로 막는다(코덱스 30R)', async () => {
    editStates.mockResolvedValue(stateOf(false));
    let finishRev: (v: boolean) => void = () => {};
    const revision = vi.fn<() => Promise<boolean>>()
      .mockImplementationOnce(() => new Promise<boolean>((r) => { finishRev = r; }))
      .mockImplementation(async () => false);
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, revision, 'paper-1', true));
    await waitFor(() => expect(revision).toHaveBeenCalledTimes(1));
    let finishFocus: (v: unknown) => void = () => {};
    live.mockImplementationOnce(() => new Promise((r) => { finishFocus = r; }));
    await act(async () => { window.dispatchEvent(new Event('focus')); });   // 관리자센터에서 카드를 지우고 돌아왔다
    await act(async () => { finishRev(false); });                            // 판은 그대로(카드를 지워도 판은 안 오른다)
    expect(result.current.checking).toBe(true);
    expect(result.current.blocked).toBe(true);
    await act(async () => { finishFocus({ missing: true, perSheet: null, fileUrl: null }); });
    await waitFor(() => expect(result.current.checking).toBe(false));
    expect(result.current.live.drift).toEqual({ kind: 'missing' });
    expect(result.current.blocked).toBe(true);
  });

  it('반영 대기를 묻는 사이 답지로 바꾸면 카드를 읽지 않고 판만 본다(코덱스 30R)', async () => {
    editStates.mockResolvedValueOnce(stateOf(false));
    const { result, rerender } = renderHook(({ prints }) => usePaperOmrGuard(CARD, prints, async () => false, 'paper-1', true),
      { initialProps: { prints: true } });
    await waitFor(() => expect(result.current.checking).toBe(false));
    const reads = live.mock.calls.length;
    live.mockImplementation(() => new Promise(() => {}));                  // 카드 요청은 멈춘다
    let finishSync: (v: Map<string, State>) => void = () => {};
    editStates.mockImplementationOnce(() => new Promise((r) => { finishSync = r; }));
    let stop: boolean | null = null;
    let printing: Promise<void> = Promise.resolve();
    await act(async () => { printing = result.current.check().then((v) => { stop = v; }); });
    rerender({ prints: false });
    await act(async () => { finishSync(stateOf(false)); await printing; });
    expect(stop).toBe(false);
    expect(live.mock.calls.length).toBe(reads);
  });

  it('OMR 문제지가 아니면 열 때 판 확인으로 막지 않는다', async () => {
    editStates.mockResolvedValue(stateOf(false));
    const revision = vi.fn(async () => false);
    const { result } = renderHook(() => usePaperOmrGuard(undefined, true, revision, 'paper-1', false));
    await waitFor(() => expect(editStates).toHaveBeenCalled());
    expect(result.current.checking).toBe(false);
    expect(result.current.blocked).toBe(false);
    expect(revision).not.toHaveBeenCalled();
  });

  it('열 때 판 확인을 기다리는 사이 시작한 반영 대기 물음(창 복귀)이 끝날 때까지 가리고, 판을 다시 본다(코덱스 31R)', async () => {
    editStates.mockResolvedValueOnce(stateOf(false));
    let finishRev: (v: boolean) => void = () => {};
    const revision = vi.fn<() => Promise<boolean>>()
      .mockImplementationOnce(() => new Promise<boolean>((r) => { finishRev = r; }))   // 옛 판 A 의 늦은 답
      .mockImplementation(async () => true);                                            // 다시 보면 판 B
    const { result } = renderHook(() => usePaperOmrGuard(undefined, true, revision, 'paper-1', true));
    await waitFor(() => expect(revision).toHaveBeenCalledTimes(1));
    let finishFocus: (v: Map<string, State>) => void = () => {};
    editStates.mockImplementationOnce(() => new Promise((r) => { finishFocus = r; }));
    await act(async () => { window.dispatchEvent(new Event('focus')); });   // 다른 탭이 B 를 저장했다
    await act(async () => { finishRev(false); });
    expect(result.current.checking).toBe(true);
    expect(result.current.blocked).toBe(true);
    await act(async () => { finishFocus(stateOf(false)); });
    await waitFor(() => expect(result.current.checking).toBe(false));
    // 창 복귀 물음 뒤에 판을 다시 봤다 — 열 때 1 · 열 때 확인의 다시 보기 1 · 창 복귀 인쇄 가림의 확인 1(코덱스 39R)
    expect(revision).toHaveBeenCalledTimes(3);
  });

  it('반영 대기가 풀리면 그 뒤 시작한 판 확인이 끝날 때까지 다시 가린다 — 판이 바뀌었으면 연 채로 두지 않는다(코덱스 33R)', async () => {
    editStates.mockResolvedValueOnce(stateOf(true));
    const pendingRevs: Array<(v: boolean) => void> = [];
    const revision = vi.fn<() => Promise<boolean>>()
      .mockImplementationOnce(async () => false)                                        // 열 때
      .mockImplementation(() => new Promise<boolean>((r) => { pendingRevs.push(r); })); // 풀린 뒤 · 창 복귀 인쇄 가림(39R)
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, revision, 'paper-1', true));
    await waitFor(() => expect(result.current.hold).toBe('pending'));
    await waitFor(() => expect(result.current.checking).toBe(false));
    editStates.mockResolvedValueOnce(stateOf(false));
    await act(async () => { window.dispatchEvent(new Event('focus')); });   // 다른 탭이 판 B 를 저장 · 반영했다
    await waitFor(() => expect(result.current.hold).toBeNull());
    expect(result.current.checking).toBe(true);                              // 풀렸어도 판 확인 전에는 가린다
    expect(result.current.blocked).toBe(true);
    await waitFor(() => expect(revision.mock.calls.length).toBeGreaterThanOrEqual(2));
    await act(async () => { for (const finish of pendingRevs) finish(true); });
    await waitFor(() => expect(result.current.checking).toBe(false));
  });

  it('카드 어긋남이 도착했지만 아직 안 그려진 틈의 Cmd/Ctrl+P 도 확인 중 안내로 가린다(코덱스 45R)', async () => {
    editStates.mockResolvedValue(stateOf(false));
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, async () => false, 'paper-1', true));
    await waitFor(() => expect(result.current.checking).toBe(false));
    expect(result.current.blocked).toBe(false);
    live.mockResolvedValueOnce({ missing: true, perSheet: 60, fileUrl: null });
    let captured: boolean | null = null;
    await act(async () => {
      await result.current.live.recheck();                                // '없어짐' 이 도착했다 — 아직 커밋 전
      window.dispatchEvent(new Event('beforeprint'));
      captured = result.current.checking;
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(captured).toBe(true);
    expect(result.current.blocked).toBe(true);
    expect(toastError).not.toHaveBeenCalled();                          // Cmd/Ctrl+P 가림은 토스트 없이 인쇄물로 알린다
  });

  it('툴바 인쇄 확인이 도는 동안의 Cmd/Ctrl+P 는 확인 중 안내로 가린다 — 답지는 그대로(코덱스 51R)', async () => {
    editStates.mockResolvedValue(stateOf(false));
    const pendingRevs: Array<(v: boolean) => void> = [];
    const finishRev = (v: boolean) => { for (const f of pendingRevs.splice(0)) f(v); };
    const revision = vi.fn<() => Promise<boolean>>().mockResolvedValue(false);
    const { result, rerender } = renderHook(({ prints }) => usePaperOmrGuard(CARD, prints, revision, 'paper-1', true),
      { initialProps: { prints: true } });
    await waitFor(() => expect(result.current.checking).toBe(false));
    revision.mockImplementation(() => new Promise<boolean>((r) => { pendingRevs.push(r); }));
    let checking: Promise<boolean> = Promise.resolve(false);
    act(() => { checking = result.current.check(); });                   // 툴바 인쇄를 눌렀다 — 판 확인이 아직 돈다
    let captured: boolean | null = null;
    act(() => {
      window.dispatchEvent(new Event('beforeprint'));                     // 그 사이 Cmd/Ctrl+P
      captured = result.current.checking;
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(captured).toBe(true);
    await waitFor(() => expect(pendingRevs.length).toBeGreaterThan(0));
    revision.mockResolvedValue(false);
    await act(async () => { finishRev(false); await checking; });
    await waitFor(() => expect(result.current.checking).toBe(false));
    act(() => { window.dispatchEvent(new Event('beforeprint')); captured = result.current.checking; window.dispatchEvent(new Event('afterprint')); });
    expect(captured).toBe(false);                                         // 확인이 끝나 그려진 뒤에는 가리지 않는다
    rerender({ prints: false });                                          // 답지 — 확인이 돌아도 가리지 않는다
    revision.mockImplementation(() => new Promise<boolean>((r) => { pendingRevs.push(r); }));
    act(() => { checking = result.current.check(); });
    act(() => { window.dispatchEvent(new Event('beforeprint')); captured = result.current.checking; window.dispatchEvent(new Event('afterprint')); });
    expect(captured).toBe(false);
    await waitFor(() => expect(pendingRevs.length).toBeGreaterThan(0));
    revision.mockResolvedValue(false);
    await act(async () => { finishRev(false); await checking; });
  });
});
