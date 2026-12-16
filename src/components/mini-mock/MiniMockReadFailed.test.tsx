import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import MiniMockReadFailed from './MiniMockReadFailed';

describe('MiniMockReadFailed', () => {
  it('보던 미리보기가 남았으면 옛 내용이라 잠갔다고 알리고, 누르면 다시 읽는다(코덱스 r162)', () => {
    const onRetry = vi.fn();
    render(<MiniMockReadFailed kept onRetry={onRetry} />);
    expect(screen.getByRole('alert').textContent).toContain('다시 읽을 때까지');
    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
  it('미리보기가 없으면 불러오지 못했다고만 알린다', () => {
    render(<MiniMockReadFailed kept={false} onRetry={() => {}} />);
    expect(screen.getByRole('alert').textContent).not.toContain('잠가');
  });
});
