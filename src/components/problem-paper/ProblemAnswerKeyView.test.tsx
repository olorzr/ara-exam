import { beforeAll, describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import ProblemAnswerKeyView from './ProblemAnswerKeyView';
import { getColumnWidth } from '@/lib/print/constants';
import type { PaperItemSnapshot, PaperSettings, ProblemPaper } from '@/types/problem-bank';

/** jsdom 은 레이아웃을 하지 않는다 — A4Document 가 재려면 이 둘이 있어야 한다 */
beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const SETTINGS: PaperSettings = { columns: 2, showScore: false, showSource: true, omr: false };

const paper: ProblemPaper = {
  id: 'p1', title: '2026 고1 1학기 중간 대비', settings: SETTINGS, source_labels: [],
  total_questions: 3, user_id: 'u1', updated_by: null,
  created_at: '2026-10-10T00:00:00Z', updated_at: '2026-10-10T00:00:00Z',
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

/**
 * `A4Document` 는 높이를 재려고 같은 블록을 `.a4-measure` 에도 그린다 —
 * 문서 전체를 세면 수가 두 배로 잡히므로 실제 인쇄면(`.a4-stack`)만 본다.
 */
function sheet(container: HTMLElement) {
  return container.querySelector('.a4-stack') ?? container.querySelector('.a4-measure')!;
}

describe('ProblemAnswerKeyView', () => {
  it('선지 기호는 큰 글자 수정자를 달고 찍힌다 — 원문자 속 숫자가 작다', () => {
    const { container } = render(<ProblemAnswerKeyView paper={paper} items={[snap({ answer: '3' })]} />);
    const value = sheet(container).querySelector('.pb-answer-value')!;
    expect(value.textContent).toBe('③');
    expect(value.className).toContain('pb-answer-value--choice');
  });

  it("주관식은 격자에 '해설 참조' 를 찍고, 답은 아래 해설 구역에 싣는다", () => {
    const items = [
      snap({ answer: '3' }),
      snap({ question_type: '서술형', answer: '화자는 떠나는 이를 붙잡지 않는다.' }),
    ];
    const { container } = render(<ProblemAnswerKeyView paper={paper} items={items} />);
    const root = sheet(container);
    const values = [...root.querySelectorAll('.pb-answer-value')].map((n) => n.textContent);
    expect(values).toEqual(['③', '해설 참조']);
    expect(root.querySelectorAll('.pb-answer-value')[1].className).toContain('pb-answer-value--reference');

    // 띠 제목이 주관식 답이 들었음을 밝힌다 — 격자의 '해설 참조' 가 여기를 가리킨다
    expect(root.textContent).toContain('해설 · 주관식 정답');
    const entries = root.querySelectorAll('.pb-key-exp');
    expect(entries).toHaveLength(1);
    expect(entries[0].querySelector('.pb-answer-num')!.textContent).toBe('2');
    expect(entries[0].querySelector('.pb-key-exp__answer')!.textContent)
      .toBe('정답화자는 떠나는 이를 붙잡지 않는다.');
  });

  /** 기출은 해설이 안 달린 문항이 흔하다 — 빈 '해설' 띠만 찍히면 "해설이 빠졌나" 로 읽힌다 */
  it('객관식뿐이고 해설도 없으면 해설 띠를 내지 않는다', () => {
    const { container } = render(
      <ProblemAnswerKeyView paper={paper} items={[snap({ answer: '1' }), snap({ answer: '2' })]} />,
    );
    const root = sheet(container);
    expect(root.textContent).not.toContain('해설');
    expect(root.querySelectorAll('.pb-key-exp')).toHaveLength(0);
  });

  it("객관식 해설만 있으면 띠 제목은 '해설' 이다", () => {
    const { container } = render(
      <ProblemAnswerKeyView paper={paper} items={[snap({ answer: '1', explanation_html: '<p>까닭</p>' })]} />,
    );
    const root = sheet(container);
    expect(root.textContent).toContain('해설');
    expect(root.textContent).not.toContain('주관식 정답');
    // 기호만 키운다 — '정답' 꼬리표는 본문 크기(2026-12-02 사용자: "정답까지 커버리니까 극혐")
    expect(root.querySelector('.pb-key-exp__answer-value')!.className).toContain('pb-key-exp__answer-value--choice');
    expect(root.querySelector('.pb-key-exp__answer-label')!.className).toBe('pb-key-exp__answer-label');
  });

  /** 2026-12-02 사용자 결정: "답안도 무조건 2단으로" — 문제지가 1단이어도 */
  it('문제지 설정이 1단이어도 답지는 2단 폭으로 잰다', () => {
    const oneColumn = { ...paper, settings: { ...SETTINGS, columns: 1 as const } };
    const { container } = render(<ProblemAnswerKeyView paper={oneColumn} items={[snap()]} />);
    const block = container.querySelector<HTMLElement>('.a4-measure [data-measure="block"]')!;
    expect(block.style.width).toBe(`${getColumnWidth(2)}px`);
  });

  it("'빠른 정답' 띠는 쪽 머리가 아니라 첫 격자 줄과 같은 블록이다 — 오른쪽 단 해설 위에 걸리지 않게", () => {
    const { container } = render(<ProblemAnswerKeyView paper={paper} items={[snap(), snap()]} />);
    const header = container.querySelector('.a4-measure [data-measure="first-header"]')!;
    expect(header.textContent).not.toContain('빠른 정답');
    const firstBlock = container.querySelector('.a4-measure [data-measure="block"]')!;
    expect(firstBlock.textContent).toContain('빠른 정답 · 전체 2문항');
    expect(firstBlock.querySelector('.pb-answer-row--narrow')).not.toBeNull();
  });

  /** 2026-12-04 사용자: "빠른정답과 해설 사이에 여백이 필요" — 띠 위 여백은 래퍼의 padding(쪽 나눔이 래퍼 높이를 잰다) */
  it("빠른 정답 뒤 첫 해설 블록(띠)만 위 여백 표시를 단다", () => {
    const items = [snap({ explanation_html: '<p>하나</p>' }), snap({ number: 2, explanation_html: '<p>둘</p>' })];
    const { container } = render(<ProblemAnswerKeyView paper={paper} items={items} />);
    const blocks = [...container.querySelectorAll('.a4-measure [data-measure="block"]')];
    const exp = blocks.filter((b) => b.querySelector('.pb-key-exp'));
    expect(exp).toHaveLength(2);
    expect(exp[0].querySelectorAll('.pb-key-band--after-grid')).toHaveLength(1);
    expect(exp[0].querySelector('.pb-key-band--after-grid')!.textContent).toContain('해설');
    expect(exp[1].querySelector('.pb-key-band--after-grid')).toBeNull();
    // 단 맨 위면 그 여백은 그리지도 세지도 않는다(paginate 의 gapTop) — 표시는 띠 블록에만
    expect(exp[0].querySelectorAll('[data-gap-top]')).toHaveLength(1);
    expect(exp[1].querySelector('[data-gap-top]')).toBeNull();
  });

  /** 문항 해설 사이 여백은 단 끝이면 그리지도 세지도 않는다(paginate 의 gapBottom, 코덱스 1R) */
  it('문항 해설이 끝나는 조각에만 아래 여백 표시를 단다', () => {
    const html = '<p>첫 문단</p><p>둘째 문단</p>';
    const { container } = render(
      <ProblemAnswerKeyView paper={paper} items={[snap({ explanation_html: html }), snap({ number: 2, explanation_html: '<p>하나</p>' })]} />,
    );
    const exp = [...container.querySelectorAll('.a4-measure [data-measure="block"]')].filter((b) => b.querySelector('.pb-key-exp'));
    expect(exp.map((b) => b.querySelectorAll('[data-gap-bottom]').length)).toEqual([0, 1, 1]);
    expect(exp[1].querySelector('[data-gap-bottom]')!.className).toContain('pb-key-exp--part');
    expect(exp[2].querySelector('[data-gap-bottom]')!.className).not.toContain('pb-key-exp--continues');
  });

  /** 2단 한 단은 좁다 — 해설 한 덩어리를 통째로 두면 단 끝마다 밀려 큰 빈자리가 남는다 */
  it('해설은 문단마다 블록으로 갈리고, 이어지는 조각에는 번호를 다시 찍지 않는다', () => {
    const html = '<p>첫 문단</p><p>[오답 풀이] ① 하나</p><p>② 둘</p>';
    const { container } = render(
      <ProblemAnswerKeyView paper={paper} items={[snap({ answer: '2', explanation_html: html })]} />,
    );
    const blocks = [...container.querySelectorAll('.a4-measure [data-measure="block"]')];
    const exp = blocks.filter((b) => b.querySelector('.pb-key-exp'));
    expect(exp).toHaveLength(3);
    expect(exp[0].textContent).toContain('정답②');
    expect(exp[0].textContent).toContain('첫 문단');
    expect(exp[0].querySelector('.pb-key-exp')!.className).toContain('pb-key-exp--continues');
    expect(exp[1].querySelector('.pb-answer-num')).toBeNull();
    expect(exp[1].querySelector('.pb-key-exp')!.className).toContain('pb-key-exp--part');
    expect(exp[2].querySelector('.pb-key-exp')!.className).not.toContain('pb-key-exp--continues');
    expect(exp.map((b) => b.querySelector('.pb-key-exp__body')!.textContent).join('|'))
      .toBe('정답②첫 문단|[오답 풀이] ① 하나|② 둘');
  });
});
