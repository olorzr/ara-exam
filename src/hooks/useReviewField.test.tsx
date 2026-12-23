import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ChangeEvent, ReactNode } from 'react';
import { ReviewFieldContext, useReviewField } from './useReviewField';

const change = (value: string) => ({ target: { value } }) as ChangeEvent<HTMLInputElement>;

describe('useReviewField', () => {
  it('칸 상태를 화면에 알리고, 사라지면 clean 으로 뺀다', () => {
    const report = vi.fn();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ReviewFieldContext.Provider value={{ epoch: 0, report }}>{children}</ReviewFieldContext.Provider>
    );
    const { result, unmount } = renderHook(() => useReviewField('f1', '3', () => true), { wrapper });
    expect(report).toHaveBeenLastCalledWith('f1', 'clean');
    act(() => result.current.onChange(change('4')));
    expect(report).toHaveBeenLastCalledWith('f1', 'pending');
    unmount();
    expect(report).toHaveBeenLastCalledWith('f1', 'clean');
  });

  it('범위가 없으면 알리지 않고 칸으로만 쓴다', () => {
    const { result } = renderHook(() => useReviewField('f1', '3', () => true));
    expect(result.current.value).toBe('3');
  });
});
