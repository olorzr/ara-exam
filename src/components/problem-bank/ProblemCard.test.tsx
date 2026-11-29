import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ProblemCard from './ProblemCard';
import type { Problem, ProblemSource } from '@/types/problem-bank';

const problem = {
  id: 'p1', number: 17, question_type: '객관식', render_mode: 'text', answer: '1', stem_html: '<p>물음</p>',
  work_titles: [], unit_path: [], area_path: [], grammar_paths: [],
  source: { id: 's1', source_type: '내신기출', school_name: '상현중', year: '2026', title: '', grade: '', semester: '', exam_type: '', publisher: '' },
} as unknown as Problem & { source: ProblemSource };

describe('ProblemCard — 오류 신고', () => {
  it('신고를 누르면 신고만 부르고 상세 창은 안 연다', () => {
    const onOpen = vi.fn();
    const onReport = vi.fn();
    render(<ProblemCard problem={problem} onOpen={onOpen} onReport={onReport} />);
    fireEvent.click(screen.getByRole('button', { name: '2026 상현중 17번 「물음」 문항 오류 신고' }));
    expect(onReport).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('카드는 단추 역할이 아니고, 자세히 보기·신고·편집이 형제 조작으로 따로 잡힌다(화면 읽기 프로그램)', () => {
    const onOpen = vi.fn();
    render(<ProblemCard problem={problem} onOpen={onOpen} onReport={vi.fn()} />);
    const report = screen.getByRole('button', { name: '2026 상현중 17번 「물음」 문항 오류 신고' });
    expect(report.parentElement?.closest('[role="button"], button')).toBeNull();
    const detail = screen.getByRole('button', { name: '2026 상현중 17번 「물음」 문항 자세히 보기' });
    expect(detail.textContent).toBe('자세히'); // 보이는 글자가 이름에 든다(음성 조작)
    expect(detail.parentElement).toBe(report.parentElement);
    fireEvent.click(detail);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('마우스는 카드 아무 데나 눌러도 상세 창을 연다', () => {
    const onOpen = vi.fn();
    render(<ProblemCard problem={problem} onOpen={onOpen} onReport={vi.fn()} />);
    fireEvent.click(screen.getByText('물음'));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('같은 출처에서 번호가 되풀이돼도 발문 앞부분으로 단추 이름이 갈린다', () => {
    render(<ProblemCard problem={problem} onReport={vi.fn()} />);
    render(<ProblemCard problem={{ ...problem, id: 'p2', stem_html: '<p>다른 물음</p>' }} onReport={vi.fn()} />);
    expect(screen.getByRole('button', { name: '2026 상현중 17번 「물음」 문항 오류 신고' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '2026 상현중 17번 「다른 물음」 문항 오류 신고' })).toBeTruthy();
  });

  it('쪽 번호가 있으면 단추 이름에 넣는다', () => {
    render(<ProblemCard problem={{ ...problem, page_no: 4 } as never} onReport={vi.fn()} />);
    expect(screen.getByRole('button', { name: '2026 상현중 17번 4쪽 「물음」 문항 오류 신고' })).toBeTruthy();
  });

  it('onReport 가 없거나 선택 모드면 단추가 없다', () => {
    render(<ProblemCard problem={problem} onOpen={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /오류 신고/ })).toBeNull();
    render(<ProblemCard problem={problem} selectMode selected={false} onToggleSelect={vi.fn()} onReport={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /오류 신고/ })).toBeNull();
  });

  it('편집 링크와 나란히 놓인다', () => {
    render(<ProblemCard problem={problem} onReport={vi.fn()} />);
    const report = screen.getByRole('button', { name: '2026 상현중 17번 「물음」 문항 오류 신고' });
    expect(report.parentElement?.querySelector('a[href="/problems/edit/p1"]')).toBeTruthy();
  });
});
