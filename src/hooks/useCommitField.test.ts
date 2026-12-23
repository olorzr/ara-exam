import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ChangeEvent, KeyboardEvent } from 'react';
import { useCommitField } from './useCommitField';

const change = (value: string) => ({ target: { value } }) as ChangeEvent<HTMLInputElement>;
const key = (k: string) => ({ key: k, preventDefault: vi.fn() }) as unknown as KeyboardEvent<HTMLInputElement>;

describe('useCommitField', () => {
  it('같은 값이면 넘기지 않는다', () => {
    const commit = vi.fn(() => true);
    const { result } = renderHook(() => useCommitField('3', commit));
    act(() => result.current.onBlur());
    expect(commit).not.toHaveBeenCalled();
  });

  it('Enter 로 넘기고, 거절되면 invalid', () => {
    const commit = vi.fn(() => false);
    const { result } = renderHook(() => useCommitField('3', commit));
    act(() => result.current.onChange(change('999')));
    act(() => result.current.onKeyDown(key('Enter')));
    expect(commit).toHaveBeenCalledWith('999');
    expect(result.current.invalid).toBe(true);
    expect(result.current.value).toBe('999');
  });

  it('처음 값이 바뀌면 치는 중이 아닐 때만 따라가고, resetKey 가 바뀌면 치던 글도 버린다', () => {
    const { result, rerender } = renderHook(({ init, reset }) => useCommitField(init, () => true, reset), {
      initialProps: { init: '3', reset: 0 },
    });
    expect(result.current.status).toBe('clean');
    rerender({ init: '4', reset: 0 });
    expect(result.current.value).toBe('4');
    act(() => result.current.onChange(change('5')));
    expect(result.current.status).toBe('pending');
    rerender({ init: '1', reset: 0 });
    expect(result.current.value).toBe('5');
    rerender({ init: '1', reset: 1 });
    expect(result.current.value).toBe('1');
    expect(result.current.status).toBe('clean');
  });

  it('넘겨 받아들여지면 다듬은 처음 값으로 따라간다(새로 마운트하지 않는다)', () => {
    let init = '';
    const { result, rerender } = renderHook(() => useCommitField(init, (v) => { init = v === '④' ? '4' : v; return true; }));
    act(() => result.current.onChange(change('④')));
    act(() => result.current.onKeyDown(key('Enter')));
    rerender();
    expect(result.current.value).toBe('4');
    expect(result.current.status).toBe('clean');
  });

  it('거절되면 invalid 상태 — 처음 값이 바뀌어도 친 글을 지킨다', () => {
    const { result, rerender } = renderHook(({ init }) => useCommitField(init, () => false), { initialProps: { init: '3' } });
    act(() => result.current.onChange(change('x')));
    act(() => result.current.onBlur());
    expect(result.current.status).toBe('invalid');
    rerender({ init: '2' });
    expect(result.current.value).toBe('x');
  });

  it('Esc 는 처음 값으로', () => {
    const { result } = renderHook(() => useCommitField('3', () => true));
    act(() => result.current.onChange(change('4')));
    act(() => result.current.onKeyDown(key('Escape')));
    expect(result.current.value).toBe('3');
  });
});
