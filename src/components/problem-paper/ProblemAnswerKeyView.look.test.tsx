import { beforeAll, describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import ProblemAnswerKeyView from './ProblemAnswerKeyView';
import type { PaperItemSnapshot, PaperSettings, ProblemPaper } from '@/types/problem-bank';

/**
 * 답지의 디자인 갈래 — 수능형·내신형이면 머리글·바닥글·빠른 정답 표가 바뀌고, 해설 마크업은 그대로다.
 * ⚠️ 디자인을 안 주거나 `classic` 이면 예전 마크업 그대로여야 한다(기존 ProblemAnswerKeyView.test 가 고치지 않고 통과).
 */

/** jsdom 은 레이아웃을 하지 않는다 — A4Document 가 재려면 있어야 한다 */
beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const SETTINGS: PaperSettings = { columns: 1, showScore: false, showSource: true, omr: false };

const paper: ProblemPaper = {
  id: 'p1', title: '소리의 길이', settings: SETTINGS, source_labels: [],
  total_questions: 12, user_id: 'u1', updated_by: null,
  created_at: '2026-12-05T00:00:00Z', updated_at: '2026-12-05T00:00:00Z',
};

function snap(over: Partial<PaperItemSnapshot> = {}): PaperItemSnapshot {
  return {
    number: 1, question_type: '객관식', stem_html: '<p>물음</p>',
    choices: ['가', '나', '다', '라', '마'], answer: '3', score: null,
    explanation_html: '', area_path: [], work_title: '', render_mode: 'text',
    image_path: '', figure_paths: [], passage: null,
    source: {
      source_type: '내신기출', title: '성수고 중간', school_name: '성수고등학교',
      year: '2026', grade: '고1', exam_type: '중간', publisher: '',
    },
    ...over,
  };
}

const ITEMS = [
  ...Array.from({ length: 11 }, () => snap({ explanation_html: '<p>긴소리로 난다.</p>' })),
  snap({ question_type: '서술형', choices: [], answer: '눈[눈ː]은 길게 낸다.' }),
];

/** 실제 인쇄면만 본다 — 측정 사본까지 세면 두 배다 */
function sheet(container: HTMLElement) {
  return container.querySelector('.a4-stack') ?? container.querySelector('.a4-measure')!;
}

describe('ProblemAnswerKeyView — 디자인 없음(예전 그대로)', () => {
  it.each([undefined, 'classic'] as const)('design=%s — 범위 클래스·새 표가 없다', (design) => {
    const { container } = render(<ProblemAnswerKeyView paper={paper} items={ITEMS} design={design} />);
    expect(container.querySelector('.pb-look')).toBeNull();
    expect(container.querySelector('.pb-look-qt')).toBeNull();
    const root = sheet(container);
    expect(root.querySelectorAll('.pb-answer-row').length).toBeGreaterThan(0);
    expect(root.textContent).toContain('빠른 정답 · 전체 12문항');
    expect(root.textContent).toContain('소리의 길이 - 답지');
  });
});

describe.each(['exam', 'school'] as const)('ProblemAnswerKeyView — %s', (design) => {
  it('낱장과 측정 사본에 범위 클래스가 붙는다 — 재는 글꼴·크기가 그리는 것과 같아야 한다', () => {
    const { container } = render(<ProblemAnswerKeyView paper={paper} items={ITEMS} design={design} />);
    const scoped = [...container.querySelectorAll(`.pb-sheet.pb-look.pb-look--${design}`)];
    expect(scoped.length).toBeGreaterThan(0);
    expect(scoped.some((el) => el.classList.contains('a4-measure') || el.closest('.a4-measure'))).toBe(true);
  });

  it('빠른 정답은 열 문항씩 표 — 12문항이면 둘, 예전 격자 줄은 없다', () => {
    const { container } = render(<ProblemAnswerKeyView paper={paper} items={ITEMS} design={design} />);
    const root = sheet(container);
    const tables = [...root.querySelectorAll('table.pb-look-qt')];
    expect(tables).toHaveLength(2);
    expect(tables.map((t) => t.querySelectorAll('th[scope="col"]').length)).toEqual([10, 2]);
    expect(root.querySelector('.pb-look-key-head')?.textContent).toBe('■빠른 정답전체 12문항');
    expect(root.querySelector('.pb-answer-row')).toBeNull();
    // 주관식은 표에 '해설' — 답은 아래 해설 구역에 있다
    expect(tables[1].querySelector('.pb-look-qt__answer--reference')?.textContent).toBe('해설');
  });

  it('해설 구역의 마크업은 기본 디자인과 같다 — 모양만 CSS 가 바꾼다', () => {
    const { container } = render(<ProblemAnswerKeyView paper={paper} items={ITEMS} design={design} />);
    const root = sheet(container);
    const entries = root.querySelectorAll('.pb-key-exp');
    expect(entries).toHaveLength(12);
    expect(root.querySelector('.section-bar')?.textContent).toBe('해설 · 주관식 정답');
    expect(root.querySelector('.pb-key-band--after-grid')?.hasAttribute('data-gap-top')).toBe(true);
    expect(entries[11].querySelector('.pb-key-exp__answer')?.textContent).toBe('정답눈[눈ː]은 길게 낸다.');
  });

  it("머리글·바닥글이 그 디자인 것이다 — 제목에 ' - 답지' 를 붙이지 않고 판 이름은 따로 찍는다", () => {
    const { container } = render(<ProblemAnswerKeyView paper={paper} items={ITEMS} design={design} />);
    const root = sheet(container);
    const head = design === 'exam' ? '.pb-look-xh--key' : '.pb-look-sh--key';
    const title = design === 'exam' ? '.pb-look-xh__title' : '.pb-look-sh__title';
    const edition = design === 'exam' ? '.pb-look-xh__edition' : '.pb-look-sh__edition';
    const footer = design === 'exam' ? '.pb-look-xf' : '.pb-look-sf';
    expect(root.querySelector(head)).not.toBeNull();
    expect(root.querySelector(title)?.textContent).toBe('소리의 길이');
    expect(root.querySelector(edition)?.textContent).toBe('답지');
    expect(root.querySelector(footer)).not.toBeNull();
    // 엔진의 기본 바닥글은 그리지 않는다
    expect(root.querySelector('.a4-footer')).toBeNull();
    expect(root.textContent).not.toContain('소리의 길이 - 답지');
  });
});
