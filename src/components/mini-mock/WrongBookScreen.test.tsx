import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WrongBook, WrongBookStudent, WrongBookVolume } from '@/lib/mini-mock/wrong-book';
import type { PaperItemSnapshot } from '@/types/problem-bank';

/** 오답 모음집 화면 — 고른 학생만, 준비된 뒤에만 인쇄한다. */

type Printed = { volumes: readonly WrongBookVolume[]; onReadyChange: (ready: boolean, readyNow: () => boolean) => void };
let printed: Printed | null = null;
vi.mock('./WrongBookPrint', () => ({
  default: (props: Printed) => {
    printed = props;
    return <div data-testid="books">{props.volumes.map((v) => v.student.name).join(',')}</div>;
  },
}));
vi.mock('./WrongBookKeySheet', () => ({
  default: ({ volumes }: { volumes: readonly WrongBookVolume[] }) => (
    <div data-testid="key">{volumes.map((v) => v.student.name).join(',')}</div>
  ),
}));

const { default: WrongBookScreen } = await import('./WrongBookScreen');

const snapshot = {
  question_type: '객관식', stem_html: '<p>발문</p>', choices: ['가', '나'], answer: '1', figure_paths: [], passage: null,
} as unknown as PaperItemSnapshot;
const student = (id: string, name: string, wrong: number[] | null, className = '토반'): WrongBookStudent => ({
  id, name, grade: '중2', classNames: [className], rounds: [{ round: 1, grade: '중2', wrong }],
});
const bookOf = (students: WrongBookStudent[]): WrongBook => ({
  year: 2027, from: 1, blocks: [{ year: 2027, from: 1, rounds: 1, results: students.length }],
  papers: [{ round: 1, grade: '중2', paperId: 'p1', total: 10 }], students,
  items: new Map([
    ['1|중2|1', { problemId: 'q1', snapshot }], ['1|중2|2', { problemId: 'q2', snapshot }], ['1|중1|1', { problemId: 'q1', snapshot }],
  ]),
});
const show = (students: WrongBookStudent[]) => render(<WrongBookScreen book={bookOf(students)} onPick={() => {}} onReload={() => {}} />);

beforeEach(() => { printed = null; });

describe('WrongBookScreen', () => {
  it('틀린 문항이 있는 학생만 처음부터 골라 두고, 다 맞음·번호 없음을 가른다', () => {
    show([student('a', '가나다', [1]), student('b', '라마바', []), student('c', '사아자', null)]);
    expect(screen.getByText('다 맞음')).toBeTruthy();
    expect(screen.getByText('번호 없음')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('1명');
    fireEvent.click(screen.getByRole('button', { name: '학생용 책 1권' }));
    expect(screen.getByTestId('books').textContent).toBe('가나다');
  });

  it('학생을 빼면 책과 정답표에서 함께 빠진다', () => {
    show([student('a', '가나다', [1]), student('b', '라마바', [2])]);
    fireEvent.click(screen.getByRole('checkbox', { name: '가나다 책 뽑기' }));
    fireEvent.click(screen.getByRole('button', { name: '학생용 책 1권' }));
    expect(screen.getByTestId('books').textContent).toBe('라마바');
    fireEvent.click(screen.getByRole('button', { name: '선생님용 정답표' }));
    expect(screen.getByTestId('key').textContent).toBe('라마바');
  });

  it('책이 준비되기 전에는 인쇄를 잠근다', () => {
    show([student('a', '가나다', [1])]);
    fireEvent.click(screen.getByRole('button', { name: '학생용 책 1권' }));
    expect((screen.getByRole('button', { name: '인쇄 준비 중…' }) as HTMLButtonElement).disabled).toBe(true);
    let now = false;
    act(() => printed?.onReadyChange(true, () => now));
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    fireEvent.click(screen.getByRole('button', { name: '인쇄' }));
    expect(print).not.toHaveBeenCalled();   // 준비됐다고 보였어도 누른 순간 아니면 안 연다
    now = true;
    fireEvent.click(screen.getByRole('button', { name: '인쇄' }));
    expect(print).toHaveBeenCalledTimes(1);
    print.mockRestore();
  });

  it('정답표도 준비됐다고 알리기 전에는 잠근다', () => {
    show([student('a', '가나다', [1])]);
    fireEvent.click(screen.getByRole('button', { name: '선생님용 정답표' }));
    expect((screen.getByRole('button', { name: '인쇄 준비 중…' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('한 회차를 두 학년판으로 봤으면 둘 다 보이고, 겹친 문제는 한 번만 센다', () => {
    const both = student('a', '가나다', []);
    both.rounds.push({ round: 1, grade: '중1', wrong: [1] });
    show([both]);
    expect(screen.getByText('다 맞음')).toBeTruthy();
    expect(screen.getByText('(중1판)')).toBeTruthy();
    expect(screen.getByRole('button', { name: '학생용 책 1권' })).toBeTruthy();
  });

  it('스무 권을 넘으면 나눠 그린다', () => {
    show(Array.from({ length: 21 }, (_, i) => student(`s${i}`, `학생${i}`, [1])));
    fireEvent.click(screen.getByRole('button', { name: '학생용 책 21권' }));
    expect(printed?.volumes).toHaveLength(20);
    expect(screen.getByRole('combobox', { name: '인쇄할 권' }).textContent).toContain('1~20번째');
  });

  it('성적이 없으면 넣는 곳을 알린다', () => {
    show([]);
    expect(screen.getByText(/성적이 아직 없어요/)).toBeTruthy();
  });
});
