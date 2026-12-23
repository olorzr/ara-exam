import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { sampleDraft } from '@/lib/auto-ingest/test-fixtures';
import ProblemPlaceFields from './ProblemPlaceFields';

const draft = sampleDraft();
const problem = draft.problems[0];
const setup = (accept = true) => {
  const onEdit = vi.fn(() => accept);
  render(<ProblemPlaceFields problem={problem} passages={draft.passages} onEdit={onEdit} disabled={false} />);
  return onEdit;
};
const setNumber = (value: string) => {
  const input = screen.getByLabelText('번호');
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};

describe('ProblemPlaceFields', () => {
  afterEach(() => vi.restoreAllMocks());

  it('서답형 구역 표시를 켜고 끈다', () => {
    const onEdit = setup();
    fireEvent.click(screen.getByLabelText('서답형 구역(번호를 따로 세요)'));
    expect(onEdit).toHaveBeenCalledWith({ op: 'section', problemId: problem.id, essay: problem.essaySection !== true });
  });

  it('번호를 고치고, 틀린 번호는 까닭을 글로 알린다', () => {
    const onEdit = setup();
    setNumber('12');
    expect(onEdit).toHaveBeenCalledWith({ op: 'number', problemId: problem.id, number: 12 });
    setNumber('0');
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(screen.getByText('1~999 사이 숫자로 적어 주세요.')).toBeTruthy();
  });

  it('딸린 지문은 이름으로 보인다', () => {
    setup();
    expect(screen.getByLabelText('딸린 지문').textContent).toContain(`지문 ${draft.passages[0].label}`);
  });

  it('빼기는 묻고 나서 넘긴다', () => {
    const onEdit = setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const button = screen.getByRole('button', { name: /문항 빼기/ });
    fireEvent.click(button);
    expect(onEdit).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(button);
    expect(onEdit).toHaveBeenCalledWith({ op: 'remove', id: problem.id });
  });
});
