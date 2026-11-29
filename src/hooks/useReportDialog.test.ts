import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useReportDialog } from './useReportDialog';

const a = { kind: 'problem' as const, problemId: 'a', label: 'A' };
const b = { kind: 'problem' as const, problemId: 'b', label: 'B' };

describe('useReportDialog', () => {
  it('처음에는 닫혀 있고 연 적이 없다', () => {
    const { result } = renderHook(() => useReportDialog());
    expect(result.current).toMatchObject({ open: false, round: 0, target: null });
  });

  it('열 때마다 round 가 올라 창이 새로 마운트된다 — 같은 대상을 다시 열어도', () => {
    const { result } = renderHook(() => useReportDialog());
    act(() => result.current.show(a));
    expect(result.current).toMatchObject({ open: true, round: 1, target: a });
    act(() => result.current.close());
    expect(result.current).toMatchObject({ open: false, round: 1, target: a }); // 닫히는 동안 그대로 그린다
    act(() => result.current.show(a));
    expect(result.current.round).toBe(2);
    act(() => result.current.show(b));
    expect(result.current).toMatchObject({ round: 3, target: b });
  });
});
