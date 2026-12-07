import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const live = vi.fn();
vi.mock('@/lib/problem-paper/omr-cards', () => ({ fetchOmrCardLive: (id: string) => live(id) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
const editStates = vi.fn();
vi.mock('@/lib/problem-paper/paper-edit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/problem-paper/paper-edit')>()),
  fetchPaperEditStates: (ids: string[], signal?: AbortSignal) => editStates(ids, signal),
}));

const { usePaperOmrGuard } = await import('./usePaperOmrGuard');

const CARD = { id: '00000000-0000-4000-8000-000000000030', name: '객관식 30', perSheet: 30 };
const URL = 'https://x.supabase.co/storage/v1/object/public/omr/c30.pdf';
const clean = () => new Map([['paper-1', { reason: null, inBook: false, pending: false, frozen: false, workbook: false }]]);

beforeEach(() => {
  live.mockReset();
  editStates.mockReset();
  live.mockResolvedValue({ missing: false, perSheet: 30, fileUrl: URL });
  editStates.mockResolvedValue(clean());
});

/** 브라우저처럼 인쇄 안에서 beforeprint → (찍힘) → afterprint 를 동기로 돌리고 그 순간의 값을 잡는다 */
function nativePrint(read: () => { toolbarOnly: boolean; blocked: boolean }) {
  let captured: { toolbarOnly: boolean; blocked: boolean } | null = null;
  act(() => {
    window.dispatchEvent(new Event('beforeprint'));
    const now = read();
    captured = { toolbarOnly: now.toolbarOnly, blocked: now.blocked };
    window.dispatchEvent(new Event('afterprint'));
  });
  return captured as unknown as { toolbarOnly: boolean; blocked: boolean };
}

describe('usePaperOmrGuard — 카드를 고른 문제지의 Cmd/Ctrl+P(코덱스 57R)', () => {
  it('창을 떠나지 않은 채 툴바 확인 없이 찍으면 그 인쇄에만 툴바 단추 안내를 찍는다', async () => {
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, async () => false, 'paper-1', true));
    await waitFor(() => expect(result.current.checking).toBe(false));
    expect(result.current.blocked).toBe(false);                            // 화면은 문서 그대로
    const atPrint = nativePrint(() => result.current);
    expect(atPrint).toEqual({ toolbarOnly: true, blocked: true });
    expect(result.current.toolbarOnly).toBe(false);                         // 인쇄가 끝나면 다시 문서
    expect(result.current.blocked).toBe(false);
  });

  it('툴바 인쇄(카드를 다시 읽은 확인 → stopsNow 통과)의 window.print() 는 가리지 않는다', async () => {
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, async () => false, 'paper-1', true));
    await waitFor(() => expect(result.current.checking).toBe(false));
    const reads = live.mock.calls.length;
    let stop = true;
    await act(async () => { stop = await result.current.check(); });
    expect(stop).toBe(false);
    expect(live.mock.calls.length).toBeGreaterThan(reads);                // 툴바 인쇄는 카드를 새로 읽었다
    let captured: boolean | null = null;
    act(() => {
      expect(result.current.stopsNow()).toBe(false);
      window.dispatchEvent(new Event('beforeprint'));                     // 같은 작업 안의 window.print()
      captured = result.current.toolbarOnly;
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(captured).toBe(false);
    expect(nativePrint(() => result.current).toolbarOnly).toBe(true);    // 면제는 그 한 번뿐
  });

  // 확인하는 사이 창으로 돌아왔다(면제는 못 받는다) — 그 창 복귀 확인이 끝나 그려졌으면 툴바 인쇄를 안내로 가리지 않는다(코덱스 58R)
  it('툴바 확인 중 창 복귀가 있었어도 그 확인이 끝났으면 툴바 인쇄는 가리지 않는다', async () => {
    const checkRevision = vi.fn(async () => false);
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, checkRevision, 'paper-1', true));
    await waitFor(() => expect(result.current.checking).toBe(false));
    let release: (v: unknown) => void = () => {};
    live.mockImplementationOnce(() => new Promise((r) => { release = r; }));
    let pending: Promise<boolean> = Promise.resolve(true);
    act(() => { pending = result.current.check(); });
    const calls = checkRevision.mock.calls.length;
    act(() => { window.dispatchEvent(new Event('focus')); });           // 확인하는 사이 창으로 돌아옴
    await act(async () => { release({ missing: false, perSheet: 30, fileUrl: URL }); });
    let stop = true;
    await act(async () => { stop = await pending; });
    expect(stop).toBe(false);
    await waitFor(() => expect(checkRevision.mock.calls.length).toBeGreaterThanOrEqual(calls + 2)); // 툴바 · 창 복귀 판 확인
    for (let i = 0; i < 3; i++) await act(async () => { await Promise.resolve(); }); // 창 복귀 확인도 끝나 그려졌다
    let captured: { toolbarOnly: boolean; checking: boolean } | null = null;
    act(() => {
      expect(result.current.stopsNow()).toBe(false);
      window.dispatchEvent(new Event('beforeprint'));
      captured = { toolbarOnly: result.current.toolbarOnly, checking: result.current.checking };
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(captured).toEqual({ toolbarOnly: false, checking: false });
    expect(nativePrint(() => result.current).toolbarOnly).toBe(true);    // 표는 그 한 번뿐
  });

  it('툴바 확인 뒤 창 복귀 확인이 아직 돌면 그 인쇄는 \'확인하는 중\' 이다', async () => {
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, async () => false, 'paper-1', true));
    await waitFor(() => expect(result.current.checking).toBe(false));
    await act(async () => { await result.current.check(); });
    let captured: { toolbarOnly: boolean; checking: boolean } | null = null;
    act(() => {
      window.dispatchEvent(new Event('focus'));                         // 창 복귀 확인이 시작됐다(아직 안 끝남)
      // 확인 뒤 시작한 카드 읽기 · 상태 물음이 돌면 툴바 인쇄 자체를 멈춘다(코덱스 69R) — Cmd/Ctrl+P 는 여전히 '확인하는 중'
      expect(result.current.stopsNow()).toBe(true);
      window.dispatchEvent(new Event('beforeprint'));
      captured = { toolbarOnly: result.current.toolbarOnly, checking: result.current.checking };
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(captured).toEqual({ toolbarOnly: false, checking: true });
  });

  // 확인이 끝난 **같은 작업** 안의 window.print() — 커밋 전이라 그 확인이 아직 '도는 중' 으로 남아 있다(코덱스 59R)
  it('창 복귀 뒤 확인이 끝난 같은 작업에서 찍는 툴바 인쇄는 제 확인을 도는 중으로 세지 않는다', async () => {
    let hold: ((v: boolean) => void) | null = null;
    let holdNext = false;
    const checkRevision = vi.fn(() => {
      if (!holdNext) return Promise.resolve(false);
      holdNext = false;
      return new Promise<boolean>((r) => { hold = r; });
    });
    const { result } = renderHook(() => usePaperOmrGuard(CARD, true, checkRevision, 'paper-1', true));
    await waitFor(() => expect(result.current.checking).toBe(false));
    holdNext = true;
    let pending: Promise<boolean> = Promise.resolve(true);
    act(() => { pending = result.current.check(); });
    await waitFor(() => expect(hold).not.toBeNull());                     // 툴바 확인이 판 확인에서 기다린다
    const calls = checkRevision.mock.calls.length;
    act(() => { window.dispatchEvent(new Event('focus')); });           // 그 사이 창으로 돌아옴(면제는 못 받는다)
    await waitFor(() => expect(checkRevision.mock.calls.length).toBeGreaterThan(calls));
    for (let i = 0; i < 3; i++) await act(async () => { await Promise.resolve(); }); // 창 복귀 확인이 끝나 그려졌다
    let captured: { toolbarOnly: boolean; checking: boolean } | null = null;
    await act(async () => {
      (hold as unknown as (v: boolean) => void)(false);
      const stop = await pending;
      expect(stop).toBe(false);
      expect(result.current.stopsNow()).toBe(false);                       // 커밋 전, 같은 작업
      window.dispatchEvent(new Event('beforeprint'));
      captured = { toolbarOnly: result.current.toolbarOnly, checking: result.current.checking };
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(captured).toEqual({ toolbarOnly: false, checking: false });
  });

  it('카드 없는 OMR 문제지(90A)·답지는 가리지 않는다', async () => {
    const noCard = renderHook(() => usePaperOmrGuard(undefined, true, async () => false, 'paper-1', true));
    await waitFor(() => expect(noCard.result.current.checking).toBe(false));
    expect(nativePrint(() => noCard.result.current)).toEqual({ toolbarOnly: false, blocked: false });
    noCard.unmount();
    const key = renderHook(() => usePaperOmrGuard(CARD, false, async () => false, 'paper-1', true));
    await waitFor(() => expect(key.result.current.checking).toBe(false));
    expect(nativePrint(() => key.result.current)).toEqual({ toolbarOnly: false, blocked: false });
  });
});
