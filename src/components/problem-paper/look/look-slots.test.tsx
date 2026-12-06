import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { lookCompositionOf } from '@/lib/problem-paper/look-composition';
import { lookPageSlots } from './look-slots';

/** 고른 디자인의 첫 쪽 머리 · 둘째 쪽부터의 머리 · 바닥글을 한 번에 — 문제지 보기와 답지가 같이 쓴다 */

const composition = lookCompositionOf(
  Array.from({ length: 12 }, () => ({ question_type: '객관식' as const, choices: ['가', '나', '다', '라', '마'] })),
);

describe('lookPageSlots', () => {
  it('수능형 — 수능형 머리 둘과 상자 쪽 번호 바닥글', () => {
    const slots = lookPageSlots({ look: 'exam', edition: 'student', title: '소리의 길이', year: '2026', composition });
    const first = render(<>{slots.firstPageHeader}</>).container;
    expect(first.querySelector('.pb-look-xh--student .pb-look-xh__title')?.textContent).toBe('소리의 길이');
    expect(first.querySelector('.pb-look-xh__score-value')?.textContent).toBe('/ 12개');
    expect(first.querySelector('.pb-look-xh__org')?.textContent).toContain('2026학년도');
    const later = render(<>{slots.laterPageHeader}</>).container;
    expect(later.querySelector('.pb-look-xr__title')?.textContent).toBe('소리의 길이');
    const footer = render(<>{slots.footer(2, 3)}</>).container;
    expect(footer.querySelector('.pb-look-xf__page')?.textContent).toBe('2');
  });

  it('내신형 — 표 머리와 닫는 띠 바닥글', () => {
    const slots = lookPageSlots({ look: 'school', edition: 'teacher', title: '소리의 길이', year: '2026', composition });
    const first = render(<>{slots.firstPageHeader}</>).container;
    expect(first.querySelector('.pb-look-sh--teacher .pb-look-sh__edition')?.textContent).toBe('교사용');
    const later = render(<>{slots.laterPageHeader}</>).container;
    expect(later.querySelector('.pb-look-sr__org')?.textContent).toBe('아라국어논술 문제은행 · 교사용');
    const footer = render(<>{slots.footer(1, 3)}</>).container;
    expect(footer.querySelector('.pb-look-sf__close--plain')).not.toBeNull();
    expect(footer.querySelector('.pb-look-sf__page')?.textContent).toBe('- 1 -');
  });

  it('판 이름은 제목에 붙이지 않는다 — 머리의 상자·칸이 맡는다', () => {
    const slots = lookPageSlots({ look: 'exam', edition: 'key', title: '소리의 길이', year: '2026', composition });
    const first = render(<>{slots.firstPageHeader}</>).container;
    expect(first.querySelector('.pb-look-xh__title')?.textContent).toBe('소리의 길이');
    expect(first.querySelector('.pb-look-xh__edition')?.textContent).toBe('답지');
  });
});
