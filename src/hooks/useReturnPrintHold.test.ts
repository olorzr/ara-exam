import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const { useReturnPrintHold } = await import('./useReturnPrintHold');

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** 창으로 돌아온다 */
function comeBack() {
  act(() => { window.dispatchEvent(new Event('focus')); });
}

describe('useReturnPrintHold', () => {
  it('돌아온 뒤 확인이 끝나기 전의 Cmd/Ctrl+P 는 그 인쇄만 가리고, 인쇄가 끝나면 푼다(코덱스 39R)', async () => {
    let finish: () => void = () => {};
    const check = vi.fn(() => new Promise<void>((r) => { finish = r; }));
    const { result } = renderHook(() => useReturnPrintHold(true, check));
    expect(result.current.holding).toBe(false);
    comeBack();
    expect(result.current.holding).toBe(false);                 // 화면은 그대로 — 깜빡이지 않는다
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(check).toHaveBeenCalledTimes(1);             // 다음 틱에 — 같은 이벤트로 시작한 다른 읽기를 기다리게
    act(() => { window.dispatchEvent(new Event('beforeprint')); });
    expect(result.current.holding).toBe(true);
    act(() => { window.dispatchEvent(new Event('afterprint')); });
    expect(result.current.holding).toBe(false);
    await act(async () => { finish(); await vi.advanceTimersByTimeAsync(0); });
    act(() => { window.dispatchEvent(new Event('beforeprint')); });
    expect(result.current.holding).toBe(false);                 // 확인이 끝난 뒤의 인쇄는 가리지 않는다
  });

  it('돌아오자마자(확인을 부르기 전) 찍어도 가린다', () => {
    const { result } = renderHook(() => useReturnPrintHold(true, () => new Promise<void>(() => {})));
    comeBack();
    act(() => { window.dispatchEvent(new Event('beforeprint')); });
    expect(result.current.holding).toBe(true);
  });

  it('돌아온 적이 없거나 지킬 문서가 없으면 가리지 않는다', () => {
    const check = vi.fn(() => Promise.resolve());
    const off = renderHook(() => useReturnPrintHold(false, check));
    comeBack();
    act(() => { window.dispatchEvent(new Event('beforeprint')); });
    expect(off.result.current.holding).toBe(false);
    expect(check).not.toHaveBeenCalled();
    off.unmount();
    const on = renderHook(() => useReturnPrintHold(true, check));
    act(() => { window.dispatchEvent(new Event('beforeprint')); });
    expect(on.result.current.holding).toBe(false);
  });

  it('확인이 끝났어도 그 결과가 그려지기 전의 인쇄는 가린다(코덱스 40R)', async () => {
    let finish: () => void = () => {};
    const check = vi.fn(() => new Promise<void>((r) => { finish = r; }));
    const { result } = renderHook(() => useReturnPrintHold(true, check));
    comeBack();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    let heldBeforeCommit = false;
    await act(async () => {
      finish();
      for (let i = 0; i < 5; i += 1) await Promise.resolve();   // 확인은 끝났지만 아직 그려지지 않았다
      window.dispatchEvent(new Event('beforeprint'));
      heldBeforeCommit = result.current.holding;
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(heldBeforeCommit).toBe(true);
    act(() => { window.dispatchEvent(new Event('beforeprint')); });
    expect(result.current.holding).toBe(false);                    // 그려진 뒤에는 가리지 않는다
  });

  it('툴바 인쇄가 제 확인을 마치고 면제한 한 번은 가리지 않는다 — 면제는 다음 작업으로 넘어가지 않는다(코덱스 40R)', async () => {
    const { result } = renderHook(() => useReturnPrintHold(true, () => new Promise<void>(() => {})));
    comeBack();
    act(() => { result.current.exemptNextPrint(result.current.returnMark()); window.dispatchEvent(new Event('beforeprint')); });
    expect(result.current.holding).toBe(false);
    act(() => { window.dispatchEvent(new Event('beforeprint')); });
    expect(result.current.holding).toBe(true);                     // 한 번뿐
    act(() => { window.dispatchEvent(new Event('afterprint')); });
    act(() => { result.current.exemptNextPrint(result.current.returnMark()); });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });   // 인쇄하지 않고 넘어갔다(확인창 취소 등)
    act(() => { window.dispatchEvent(new Event('beforeprint')); });
    expect(result.current.holding).toBe(true);
  });

  it('확인을 시작한 뒤 창으로 돌아왔으면 면제하지 않는다(코덱스 41R)', () => {
    const { result } = renderHook(() => useReturnPrintHold(true, () => new Promise<void>(() => {})));
    const since = result.current.returnMark();               // 툴바 확인 시작
    comeBack();                                              // 확인이 끝난 뒤 · 인쇄 전에 돌아왔다
    act(() => { result.current.exemptNextPrint(since); window.dispatchEvent(new Event('beforeprint')); });
    expect(result.current.holding).toBe(true);
  });

  it('창 복귀가 없어도 이미 아는 멈춤(판 감시의 바뀜)이 있으면 그 인쇄를 가린다(코덱스 44R)', () => {
    let stale = false;
    const { result } = renderHook(() => useReturnPrintHold(true, () => Promise.resolve(), () => stale));
    act(() => { window.dispatchEvent(new Event('beforeprint')); });
    expect(result.current.holding).toBe(false);
    act(() => { window.dispatchEvent(new Event('afterprint')); });
    stale = true;                                            // 1분 감시가 바뀜을 확인했다 — 아직 안 그려졌다
    let captured = false;
    act(() => { window.dispatchEvent(new Event('beforeprint')); captured = result.current.holding; });
    expect(captured).toBe(true);
  });
});
