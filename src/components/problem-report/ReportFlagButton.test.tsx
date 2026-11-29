import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ReportFlagButton from './ReportFlagButton';

describe('ReportFlagButton', () => {
  it('보이는 글자는 \'신고\', 이름은 어느 문항인지까지 — 누르면 부모 click 으로 번지지 않는다', () => {
    const onClick = vi.fn();
    const parent = vi.fn();
    render(<div onClick={parent}><ReportFlagButton label="17번 문항 오류 신고" onClick={onClick} /></div>);
    const button = screen.getByRole('button', { name: '17번 문항 오류 신고' });
    expect(button.textContent).toContain('신고');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(parent).not.toHaveBeenCalled();
  });
});
