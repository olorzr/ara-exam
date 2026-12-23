import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { AutoIngestReview } from '@/hooks/useAutoIngestReview';
import ReviewActions from './ReviewActions';

const review = (over: Partial<AutoIngestReview> = {}): AutoIngestReview => ({
  phase: 'ready', loadError: null, job: null, draft: null, edits: [], busy: null, notice: null, outcome: null,
  fieldIssues: { pending: 0, invalid: 0 }, fieldScope: { epoch: 0, report: vi.fn() },
  addEdit: vi.fn(() => true), resetEdits: vi.fn(), save: vi.fn(async () => undefined),
  confirm: vi.fn(async () => undefined), discard: vi.fn(async () => undefined), reload: vi.fn(), ...over,
});

describe('ReviewActions', () => {
  it('잠긴 까닭을 글로 보이고 넣기 단추를 잠근다', () => {
    render(<ReviewActions review={review()} blockReasons={['머리글이 분석과 달라요.']} />);
    const button = screen.getByRole('button', { name: '확인하고 문제은행에 넣기' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('머리글이 분석과 달라요.')).toBeTruthy();
    expect(button.getAttribute('aria-describedby')).toBe('confirm-block-reasons');
  });

  it('까닭이 없으면 넣기를 부른다', () => {
    const r = review();
    render(<ReviewActions review={r} blockReasons={[]} />);
    fireEvent.click(screen.getByRole('button', { name: '확인하고 문제은행에 넣기' }));
    expect(r.confirm).toHaveBeenCalled();
  });

  it('판이 어긋나면 다시 불러오기 단추, 버리기는 확인을 묻는다', () => {
    const r = review({ notice: { code: 'stale_rev', suspects: [] } });
    render(<ReviewActions review={r} blockReasons={[]} />);
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));
    expect(r.reload).toHaveBeenCalled();
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByRole('button', { name: '버리기' }));
    expect(ask).toHaveBeenCalled();
    expect(r.discard).not.toHaveBeenCalled();
    ask.mockRestore();
  });
});
