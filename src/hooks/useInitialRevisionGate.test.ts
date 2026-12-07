import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useInitialRevisionGate } from './useInitialRevisionGate';

describe('useInitialRevisionGate', () => {
  it('앞선 읽기가 끝나기 전에는 묻지 않고, 끝나면 한 번 물어 답이 올 때까지 true', async () => {
    let finish: (v: boolean) => void = () => {};
    const check = vi.fn(() => new Promise<boolean>((r) => { finish = r; }));
    const { result, rerender } = renderHook(({ ready }) => useInitialRevisionGate('p1:c1', ready, check),
      { initialProps: { ready: false } });
    expect(result.current).toBe(true);
    expect(check).not.toHaveBeenCalled();
    rerender({ ready: true });
    await waitFor(() => expect(check).toHaveBeenCalledTimes(1));
    expect(result.current).toBe(true);
    await act(async () => { finish(false); });
    expect(result.current).toBe(false);
    rerender({ ready: true });
    expect(check).toHaveBeenCalledTimes(1);                     // 같은 대상은 다시 묻지 않는다
  });

  it('못 확인해도(실패) 푼다', async () => {
    const check = vi.fn(async () => { throw new Error('끊김'); });
    const { result } = renderHook(() => useInitialRevisionGate('p1:', true, check));
    await waitFor(() => expect(result.current).toBe(false));
  });

  it('대상이 바뀌면 다시 확인한다 — 옛 대상의 늦은 답으로 풀리지 않는다', async () => {
    const finishes: ((v: boolean) => void)[] = [];
    const check = vi.fn(() => new Promise<boolean>((r) => { finishes.push(r); }));
    const { result, rerender } = renderHook(({ k }) => useInitialRevisionGate(k, true, check), { initialProps: { k: 'p1:' } });
    await waitFor(() => expect(check).toHaveBeenCalledTimes(1));
    rerender({ k: 'p2:' });
    await waitFor(() => expect(check).toHaveBeenCalledTimes(2));
    await act(async () => { finishes[0](false); });
    expect(result.current).toBe(true);
    await act(async () => { finishes[1](false); });
    expect(result.current).toBe(false);
  });

  it('대상이 없으면(OMR 아님) 묻지 않고 false', () => {
    const check = vi.fn(async () => false);
    const { result } = renderHook(() => useInitialRevisionGate(null, true, check));
    expect(result.current).toBe(false);
    expect(check).not.toHaveBeenCalled();
  });
});
