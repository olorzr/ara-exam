import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { lookCompositionOf } from '@/lib/problem-paper/look-composition';
import LookNotice from './LookNotice';

/** 학생용 문제지 맨 앞의 안내 — 수능형 유의 사항 줄, 내신형 문항 구성 표 + ※ 줄 */

const FIVE = { question_type: '객관식' as const, choices: ['가', '나', '다', '라', '마'] };
const ESSAY = { question_type: '서술형' as const, choices: [] };
const TWENTY = lookCompositionOf(Array.from({ length: 20 }, () => FIVE));
const OMR = { cardName: 'MC90A', sheets: 1, perSheet: 90 };

const lines = (root: ParentNode) =>
  [...root.querySelectorAll('.pb-look-notice__line')].map((el) => el.textContent);

describe('LookNotice — 수능형', () => {
  it('유의 사항 한 줄 — 배점 줄은 없다(2026-12-05 원장 결정)', () => {
    const { container: c } = render(<LookNotice look="exam" composition={TWENTY} pageCount={4} />);
    expect(c.firstElementChild?.className).toBe('pb-look-notice pb-look-notice--exam');
    expect(lines(c)).toEqual(['◦문제지의 해당란에 성명과 수험 번호를 쓰시오.']);
    expect(c.textContent).not.toContain('배점');
    // 문항 구성 표는 내신형에만 있다
    expect(c.querySelector('.pb-look-notice__row')).toBeNull();
  });

  it('OMR 문제지면 답안지 안내가 붙는다', () => {
    const { container: c } = render(<LookNotice look="exam" composition={TWENTY} pageCount={4} omr={OMR} />);
    const got = lines(c);
    expect(got).toHaveLength(2);
    expect(got[1]).toContain('OMR 답안지(MC90A)');
  });

  it('답안지가 두 장 이상이면 새 답안지 안내까지', () => {
    const omr = { cardName: 'MC30', sheets: 3, perSheet: 30 };
    const { container: c } = render(<LookNotice look="exam" composition={TWENTY} pageCount={4} omr={omr} />);
    const got = lines(c);
    expect(got).toHaveLength(3);
    expect(got[1]).toContain('3장');
    expect(got[2]).toContain('30문항마다');
  });
});

describe('LookNotice — 내신형', () => {
  it('문항 구성 표 + ※ 두 줄', () => {
    const { container: c } = render(<LookNotice look="school" composition={TWENTY} pageCount={4} />);
    expect(c.firstElementChild?.className).toBe('pb-look-notice pb-look-notice--school');
    expect(c.querySelector('.pb-look-notice__head')?.textContent).toBe('문항 구성');
    expect([...c.querySelectorAll('.pb-look-notice__cell')].map((el) => el.textContent))
      .toEqual(['오지선다형 20문항', '총 문항 수 20문항']);
    expect(lines(c)).toEqual([
      '※문제지 4면에 20개의 문항이 있는지 확인하시오.',
      '※이름을 쓴 뒤 답을 고르시오.',
    ]);
  });

  it('쪽 수를 재기 전에는 면 수 없이 같은 한 줄이다 — 줄 수가 바뀌면 다시 재야 한다', () => {
    const before = render(<LookNotice look="school" composition={TWENTY} pageCount={null} />).container;
    expect(lines(before)).toHaveLength(2);
    expect(lines(before)[0]).toBe('※문제지에 20개의 문항이 있는지 확인하시오.');
  });

  it('서술형이 섞이면 구성과 답하는 말이 바뀐다', () => {
    const mixed = lookCompositionOf([FIVE, FIVE, ESSAY]);
    const { container: c } = render(<LookNotice look="school" composition={mixed} pageCount={2} />);
    expect(c.querySelector('.pb-look-notice__cell')?.textContent).toBe('선택형 2 · 서답형 1');
    expect(lines(c)[1]).toBe('※이름을 쓴 뒤 답을 고르거나 쓰시오.');
    const written = lookCompositionOf([ESSAY, ESSAY]);
    const only = render(<LookNotice look="school" composition={written} pageCount={2} />).container;
    expect(lines(only)[1]).toBe('※이름을 쓴 뒤 답을 쓰시오.');
  });

  it('OMR 문제지면 둘째 줄이 답안지 안내다', () => {
    const { container: c } = render(<LookNotice look="school" composition={TWENTY} pageCount={4} omr={OMR} />);
    expect(lines(c)[1]).toContain('OMR 답안지(MC90A)');
  });

  it('<p> 를 쓰지 않는다 — `.pb-sheet p` 여백 규칙이 끼어든다', () => {
    const { container: c } = render(<LookNotice look="school" composition={TWENTY} pageCount={4} />);
    expect(c.querySelector('p')).toBeNull();
  });
});
