// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useOpenFromNotice } from './useOpenFromNotice';

const mount = (open: (id: string) => void, elsewhere: (id: string) => void) =>
  renderHook((props: { open: (id: string) => void }) => useOpenFromNotice(props.open, elsewhere), { initialProps: { open } });

describe('useOpenFromNotice', () => {
  it('누를 때의 최신 함수를 쓴다', () => {
    const first = vi.fn(); const second = vi.fn(); const elsewhere = vi.fn();
    const view = mount(first, elsewhere);
    const fromNotice = view.result.current;
    view.rerender({ open: second });
    fromNotice('a');
    expect(second).toHaveBeenCalledWith('a');
    expect(first).not.toHaveBeenCalled();
    view.unmount();
  });

  it('화면을 떠났으면 새로 열고, 다시 들어와 있으면 그 화면의 것으로 연다(코덱스 r93)', () => {
    const old = vi.fn(); const elsewhere = vi.fn();
    const view = mount(old, elsewhere);
    const fromNotice = view.result.current;
    view.unmount();
    fromNotice('a');
    expect(elsewhere).toHaveBeenCalledWith('a');
    const now = vi.fn();
    const again = mount(now, vi.fn());
    fromNotice('b');
    expect(now).toHaveBeenCalledWith('b');
    expect(old).not.toHaveBeenCalled();
    expect(elsewhere).toHaveBeenCalledTimes(1);
    again.unmount();
  });
});
