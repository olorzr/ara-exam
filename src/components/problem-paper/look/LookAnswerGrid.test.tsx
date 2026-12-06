import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import type { AnswerRow } from '@/lib/problem-paper/answers';
import LookAnswerGrid, { LOOK_GRID_COLUMNS, lookGridBlocks } from './LookAnswerGrid';

/** 수능형·내신형 답지의 빠른 정답 표 — 열 문항씩 표 하나가 인쇄 블록 하나 */

function row(number: number, over: Partial<AnswerRow> = {}): AnswerRow {
  return { number, answer: '③', question_type: '객관식', kind: 'choice', ...over };
}

const rows = (count: number) => Array.from({ length: count }, (_, i) => row(i + 1));

describe('LookAnswerGrid', () => {
  it('번호 줄과 정답 줄 — 줄 머리는 번호·정답', () => {
    const { container: c } = render(<LookAnswerGrid rows={rows(10)} />);
    const [numbers, answers] = [...c.querySelectorAll('tr')];
    expect([...numbers.children].map((el) => el.textContent)).toEqual(['번호', ...rows(10).map((r) => String(r.number))]);
    expect(answers.firstElementChild?.textContent).toBe('정답');
    expect(answers.querySelectorAll('td')).toHaveLength(10);
    expect(numbers.querySelector('th[scope="row"]')?.className).toBe('pb-look-qt__side');
    expect(numbers.querySelectorAll('th[scope="col"]')).toHaveLength(10);
  });

  it('열 칸에 못 미치면 빈 칸으로 채운다 — 칸 폭이 표마다 같게', () => {
    const { container: c } = render(<LookAnswerGrid rows={rows(3)} />);
    const [numbers, answers] = [...c.querySelectorAll('tr')];
    expect(numbers.children).toHaveLength(1 + LOOK_GRID_COLUMNS);
    expect(answers.children).toHaveLength(1 + LOOK_GRID_COLUMNS);
    expect(numbers.querySelectorAll('.pb-look-qt__pad')).toHaveLength(7);
    expect(answers.querySelectorAll('.pb-look-qt__pad[aria-hidden="true"]')).toHaveLength(7);
  });

  it('선지 기호 하나만 큰 글자 — 복수 정답·주관식·미입력은 작은 글자 수정자', () => {
    const { container: c } = render(
      <LookAnswerGrid
        rows={[
          row(1),
          row(2, { answer: '①, ③' }),
          row(3, { answer: '해설 참조', question_type: '서술형', kind: 'reference' }),
          row(4, { answer: '미입력', kind: 'missing' }),
          row(5, { answer: '장음', question_type: '주관식', kind: 'text' }),
        ]}
      />,
    );
    const cells = [...c.querySelectorAll('td:not(.pb-look-qt__pad)')];
    expect(cells.map((el) => el.className)).toEqual([
      'pb-look-qt__answer',
      'pb-look-qt__answer pb-look-qt__answer--small pb-look-qt__answer--choice',
      'pb-look-qt__answer pb-look-qt__answer--small pb-look-qt__answer--reference',
      'pb-look-qt__answer pb-look-qt__answer--small pb-look-qt__answer--missing',
      'pb-look-qt__answer pb-look-qt__answer--small pb-look-qt__answer--text',
    ]);
    // 주관식은 칸이 좁아 '해설' 로 줄인다. 미입력은 색만이 아니라 글자로 찍힌다
    expect(cells.map((el) => el.textContent)).toEqual(['③', '①, ③', '해설', '미입력', '장음']);
  });

  it('세 자리 번호도 그대로 찍힌다', () => {
    const { container: c } = render(<LookAnswerGrid rows={[row(100), row(101)]} />);
    expect([...c.querySelectorAll('th[scope="col"]')].map((el) => el.textContent)).toEqual(['100', '101']);
  });
});

describe('lookGridBlocks', () => {
  const draw = (count: number) => render(<>{lookGridBlocks(rows(count))}</>).container;

  it('열 문항씩 표 하나가 블록 하나 — 23문항이면 셋', () => {
    const blocks = lookGridBlocks(rows(23));
    expect(blocks).toHaveLength(3);
    const c = draw(23);
    const tables = [...c.querySelectorAll('table.pb-look-qt')];
    expect(tables).toHaveLength(3);
    expect(tables.map((t) => t.querySelectorAll('th[scope="col"]').length)).toEqual([10, 10, 3]);
  });

  it("머리('■ 빠른 정답 · 전체 N문항')는 첫 표와 같은 블록이다 — 단 끝에 머리만 남지 않게", () => {
    const c = draw(23);
    const blocks = [...c.children];
    expect(blocks[0].querySelector('.pb-look-key-head')?.textContent).toBe('■빠른 정답전체 23문항');
    expect(blocks[0].querySelector('table')).not.toBeNull();
    expect(c.querySelectorAll('.pb-look-key-head')).toHaveLength(1);
    // 장식 기호는 화면 읽기 프로그램이 읽지 않는다
    expect(c.querySelector('.pb-look-key-head__mark')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('뒤 표의 위 띄움은 단 맨 위에서 그리지도 세지도 않는다(data-gap-top)', () => {
    const blocks = [...draw(23).children];
    expect(blocks[0].className).toBe('pb-look-qgrid');
    expect(blocks[0].hasAttribute('data-gap-top')).toBe(false);
    for (const block of blocks.slice(1)) {
      expect(block.className).toBe('pb-look-qgrid pb-look-qgrid--next');
      expect(block.hasAttribute('data-gap-top')).toBe(true);
    }
  });

  it('문항이 없으면 머리만', () => {
    const c = render(<>{lookGridBlocks([])}</>).container;
    expect(c.querySelector('.pb-look-key-head')?.textContent).toContain('전체 0문항');
    expect(c.querySelector('table')).toBeNull();
  });

  it('key 접두사가 블록마다 붙는다 — 책에서 장마다 겹치지 않게', () => {
    const keys = lookGridBlocks(rows(11), 'c2-').map((node) => (node as { key: string | null }).key);
    expect(keys).toEqual(['c2-grid-0', 'c2-grid-10']);
  });
});
