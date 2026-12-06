import { render } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { A4LayoutInfo } from '@/hooks/useA4Pagination';
import { stubPrintLayout } from '@/test-utils/print-layout-stub';
import type { PaperItemSnapshot, PaperPassageSnapshot, ProblemPaper } from '@/types/problem-bank';
import ProblemPaperView from './ProblemPaperView';

/**
 * 문제지·교사용의 디자인 갈래 — 수능형·내신형이면 머리글·바닥글·문항 모양이 바뀌고, 학생용은 안내가 첫 블록이다.
 * ⚠️ 디자인을 안 주거나 `classic` 이면 예전 마크업 그대로여야 한다(기존 ProblemPaperView.test 가 고치지 않고 통과).
 * ⚠️ 안내는 쪼개기 훅의 목록 밖이라 엔진의 블록 번호가 한 칸 밀린다 — 쪼개기·줄어 찍힘 안내가 그 한 칸을 맞춰야 한다.
 */

beforeAll(() => stubPrintLayout({ firstHeader: 200, laterHeader: 30 }));

const item = (number: number, over: Partial<PaperItemSnapshot> = {}): PaperItemSnapshot => ({
  number, question_type: '객관식', stem_html: `<p>물음 ${number}</p>`, choices: ['가', '나', '다', '라', '마'],
  answer: '3', score: null, explanation_html: '', area_path: [], work_title: '', render_mode: 'text',
  image_path: '', figure_paths: [], passage: null,
  source: {
    source_type: '내신기출', title: '', school_name: '옥정고', year: '2025', grade: '고2', exam_type: '중간', publisher: '',
  },
  ...over,
});

const paper: ProblemPaper = {
  id: 'x', title: '소리의 길이', settings: { columns: 2, showScore: false, showSource: false, omr: false },
  source_labels: [], total_questions: 2, user_id: 'u', updated_by: null,
  created_at: '2026-12-05T00:00:00Z', updated_at: '2026-12-05T00:00:00Z',
};

const TWO = [item(1), item(2)];
const MANY = Array.from({ length: 60 }, (_, i) => item(i + 1));

/** 실제 인쇄면만 본다 — 측정 사본까지 세면 두 배다 */
const stackOf = (container: HTMLElement) => container.querySelector('.a4-stack') as HTMLElement;
const firstBlock = (stack: HTMLElement) => stack.querySelector('.a4-col')?.firstElementChild ?? null;

describe('ProblemPaperView — 디자인 없음(예전 그대로)', () => {
  it.each([undefined, 'classic'] as const)('design=%s — 범위 클래스·안내·새 머리글이 없다', (design) => {
    const { container } = render(<ProblemPaperView paper={paper} items={TWO} imageUrls={new Map()} design={design} />);
    expect(container.querySelector('.pb-look')).toBeNull();
    expect(container.querySelector('.pb-look-notice')).toBeNull();
    const stack = stackOf(container);
    expect(stack.querySelector('.a4-sheet')?.className).toContain('pb-sheet pb-sheet--paper');
    expect(stack.querySelector('.a4-footer')).not.toBeNull();
    expect(Array.from(stack.querySelectorAll('.q-num--mint')).map((n) => n.textContent)).toEqual(['01', '02']);
  });
});

describe.each(['exam', 'school'] as const)('ProblemPaperView — %s 학생용', (design) => {
  const draw = (items = TWO, target = paper) =>
    render(<ProblemPaperView paper={target} items={items} imageUrls={new Map()} design={design} />).container;

  it('범위 클래스가 낱장과 측정 컨테이너에 함께 붙는다 — 문제지 범위(--paper)도 그대로', () => {
    const container = draw();
    for (const selector of ['.a4-stack .a4-sheet', '.a4-measure']) {
      const el = container.querySelector(selector);
      expect(el?.className).toContain('pb-sheet pb-sheet--paper');
      expect(el?.className).toContain(`pb-look pb-look--${design}`);
    }
  });

  it('안내가 첫 단의 첫 블록이고 한 번만 찍힌다', () => {
    const stack = stackOf(draw(MANY));
    expect(firstBlock(stack)?.querySelector(`.pb-look-notice--${design}`)).not.toBeNull();
    expect(stack.querySelectorAll('.pb-look-notice')).toHaveLength(1);
  });

  it('번호는 1. 꼴이고 문항은 차례대로 다 찍힌다', () => {
    const stack = stackOf(draw(MANY));
    expect(Array.from(stack.querySelectorAll('.q-num--mint')).map((n) => n.textContent))
      .toEqual(MANY.map((_, i) => `${i + 1}.`));
  });

  it('머리글·바닥글이 그 디자인 것이고 제목에 판 꼬리가 없다', () => {
    const stack = stackOf(draw(MANY));
    const [head, foot] = design === 'exam' ? ['.pb-look-xh--student', '.pb-look-xf'] : ['.pb-look-sh--student', '.pb-look-sf'];
    expect(stack.querySelectorAll(head)).toHaveLength(1);
    expect(stack.querySelectorAll(foot).length).toBe(stack.querySelectorAll('.a4-sheet').length);
    expect(stack.querySelector('.a4-footer')).toBeNull();
    expect(stack.textContent).toContain('소리의 길이');
    expect(stack.textContent).not.toContain('소리의 길이 - 교사용');
  });

  it('OMR 문제지면 안내에 답안지 줄이 실리고, 기본 디자인의 민트 띠는 없다', () => {
    const omrPaper: ProblemPaper = { ...paper, settings: { ...paper.settings, omr: true } };
    // 90A 한 장은 90문항 — 95문항이면 두 장
    const stack = stackOf(draw(Array.from({ length: 95 }, (_, i) => item(i + 1)), omrPaper));
    const notice = stack.querySelector('.pb-look-notice');
    expect(notice?.textContent).toContain('OMR 답안지(90A) 2장에 표시하시오.');
    expect(notice?.textContent).toContain('90문항마다 새 답안지의 1번 칸부터 표시하시오.');
    expect(stack.querySelector('.section-bar--mint:not(.mc-sheet-break)')).toBeNull();
    // 새 답안지가 시작되는 문항 앞의 구분 줄은 그대로다
    expect(stack.querySelectorAll('.mc-sheet-break')).toHaveLength(1);
  });

  it('한 단보다 긴 시는 안내가 앞에 있어도 제자리에서 쪼개진다 — 행이 차례대로 한 번씩, 줄어들지 않는다', () => {
    // 80행(1,600px)은 한 단에 안 든다 — 엔진의 블록 번호(안내 + 1)를 쪼개기 훅이 제 번호로 못 바꾸면
    // 다른 블록을 자르려다 말고 시가 통째로 줄어 찍힌다
    const LINES = Array.from({ length: 80 }, (_, i) => `시구${i + 1}`);
    const passage: PaperPassageSnapshot = {
      id: 'p1', label: '[1~2]', title: '', author: '', render_mode: 'text', image_path: '', figure_paths: [],
      html: `<blockquote data-box="나"><p>${LINES.join('<br>')}</p></blockquote>`,
    };
    const tall = stackOf(render(
      <ProblemPaperView
        paper={paper} items={[item(1, { passage }), item(2, { passage })]} imageUrls={new Map()} design={design}
      />,
    ).container);
    const text = Array.from(tall.querySelectorAll('.pb-passage-part p')).flatMap((p) => p.innerHTML.split('<br>'));
    expect(text.filter((line) => line.startsWith('시구'))).toEqual(LINES);
    expect(tall.querySelectorAll('blockquote[data-box="나"]').length).toBeGreaterThan(1);
    expect(tall.querySelector('.a4-block--scaled')).toBeNull();
  });

  it('줄어 찍히는 곳 안내는 안내 블록 한 칸을 빼고 이름을 붙인다', () => {
    const huge: PaperPassageSnapshot = {
      id: 'huge', label: '[1]', title: '', author: '', render_mode: 'text', image_path: '', figure_paths: [],
      html: `<p>${'가'.repeat(4000)}</p>`,
    };
    const { getByRole } = render(
      <ProblemPaperView paper={paper} items={[item(1, { passage: huge })]} imageUrls={new Map()} design={design} />,
    );
    expect(getByRole('status').textContent).toContain('글씨가 줄어 찍히는 곳이 있어요: 1번 지문');
  });
});

describe('ProblemPaperView — 안내의 면 수', () => {
  it('내신형은 내용이 있는 쪽 수를 재서 적는다 — 바깥에 알린 배치와 같은 수', () => {
    const onLayout = vi.fn();
    const { container } = render(
      <ProblemPaperView paper={paper} items={MANY} imageUrls={new Map()} design="school" onLayout={onLayout} />,
    );
    const info = onLayout.mock.calls.at(-1)![0] as A4LayoutInfo;
    const pages = Math.max(...info.blockPages) + 1;
    expect(pages).toBeGreaterThan(1);
    expect(stackOf(container).querySelector('.pb-look-notice')?.textContent)
      .toContain(`문제지 ${pages}면에 60개의 문항이 있는지 확인하시오.`);
    // 엔진에 넘긴 블록은 안내 + 문항 — 안내가 0번이다
    expect(info.blockPages[0]).toBe(0);
  });

  it('수능형 안내에는 면 수가 없다', () => {
    const { container } = render(<ProblemPaperView paper={paper} items={MANY} imageUrls={new Map()} design="exam" />);
    expect(stackOf(container).querySelector('.pb-look-notice')?.textContent).not.toContain('면에');
  });
});

describe.each(['exam', 'school'] as const)('ProblemPaperView — %s 교사용', (design) => {
  const draw = () => stackOf(render(
    <ProblemPaperView paper={paper} items={TWO} imageUrls={new Map()} design={design} showAnswers />,
  ).container);

  it('안내가 없고 머리글이 교사용이다', () => {
    const stack = draw();
    expect(stack.querySelector('.pb-look-notice')).toBeNull();
    expect(stack.querySelector(design === 'exam' ? '.pb-look-xh--teacher' : '.pb-look-sh--teacher')).not.toBeNull();
    expect(stack.textContent).toContain('교사용');
    expect(stack.textContent).not.toContain('소리의 길이 - 교사용');
  });

  it("정답 선지는 채운 기호 + '정답' 글자, 답 줄도 채운 기호다(색만으로 알리지 않는다)", () => {
    const stack = draw();
    const answer = stack.querySelector('.pb-q__choice--answer');
    expect(answer?.querySelector('.pb-q__choice-glyph')?.textContent).toBe('❸');
    expect(answer?.querySelector('.pb-q__choice-answer-mark')?.textContent).toBe('정답');
    expect(stack.querySelector('.pb-q__answer')?.textContent).toBe('정답❸');
  });
});

describe("ProblemPaperView — 내신형 '계속' 글(코덱스 1~3R)", () => {
  const closes = (container: HTMLElement) =>
    Array.from(stackOf(container).querySelectorAll('.pb-look-sf__close')).map((el) => el.textContent);

  it.each([
    ['낱장', false],
    ['중철', true],
  ])("%s — 마지막이 아닌 쪽은 늘 '<다음 면에 계속>', 마지막 쪽은 비운다(면 방향을 단정하지 않는다)", (_name, booklet) => {
    const { container } = render(
      <ProblemPaperView paper={paper} items={MANY} imageUrls={new Map()} design="school" booklet={booklet} />,
    );
    const texts = closes(container);
    expect(texts.length).toBeGreaterThan(1);
    expect(texts.slice(0, -1).every((text) => text === '<다음 면에 계속>')).toBe(true);
    expect(texts.at(-1)?.trim()).toBe('');
  });
});
