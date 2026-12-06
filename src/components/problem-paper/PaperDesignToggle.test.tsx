import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import PaperDesignToggle from './PaperDesignToggle';

describe('PaperDesignToggle', () => {
  it('단추 셋 — 기본 · 수능형 · 내신형 — 이 한 묶음이다', () => {
    render(<PaperDesignToggle value="classic" onChange={() => {}} />);
    const group = screen.getByRole('group', { name: '시험지 디자인' });
    expect([...group.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['기본', '수능형', '내신형']);
  });

  it('고른 쪽만 눌려 있다', () => {
    render(<PaperDesignToggle value="school" onChange={() => {}} />);
    expect(screen.getByRole('button', { name: '내신형' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: '수능형' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: '기본' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('누르면 그 디자인을 알린다', () => {
    const onChange = vi.fn();
    render(<PaperDesignToggle value="classic" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: '수능형' }));
    expect(onChange).toHaveBeenCalledWith('exam');
    fireEvent.click(screen.getByRole('button', { name: '내신형' }));
    expect(onChange).toHaveBeenCalledWith('school');
  });
});
