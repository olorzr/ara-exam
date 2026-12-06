import { render } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { stubPrintLayout } from '@/test-utils/print-layout-stub';
import type { PaperItemSnapshot, ProblemPaper } from '@/types/problem-bank';
import ProblemPaperView from './ProblemPaperView';

/**
 * 수능형·내신형 학생용은 안내가 첫 블록이라 엔진의 블록 번호가 쪼개기 훅의 번호보다 한 칸 뒤다.
 * 쪼갤 수 있는지(`splittable`)와 다음 단에서 시작(`breakBefore`) 표시를 그 한 칸만큼 밀지 않으면
 * 엉뚱한 블록에 걸린다 — 여기서는 그 두 표시가 제 블록에 걸리는지만 본다(1단, 낱장 본문 ≈ 940px).
 */

beforeAll(() => stubPrintLayout({ firstHeader: 60, laterHeader: 60 }));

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
  id: 'x', title: '소리의 길이', settings: { columns: 1, showScore: false, showSource: false, omr: false },
  source_labels: [], total_questions: 3, user_id: 'u', updated_by: null,
  created_at: '2026-12-05T00:00:00Z', updated_at: '2026-12-05T00:00:00Z',
};

const stanza = (lines: number) => `<p>${Array.from({ length: lines }, (_, i) => `줄${i}`).join('<br>')}</p>`;
const boxed = (lines: number) => `<p>물음</p><blockquote data-box="보기">${stanza(lines)}</blockquote>`;

const stackOf = (container: HTMLElement) => container.querySelector('.a4-stack') as HTMLElement;
const numbersIn = (el: Element | null | undefined) =>
  Array.from(el?.querySelectorAll('.q-num--mint') ?? []).map((n) => n.textContent);

describe.each(['exam', 'school'] as const)('ProblemPaperView — %s 학생용의 쪼개기 표시', (design) => {
  const draw = (items: PaperItemSnapshot[]) => stackOf(
    render(<ProblemPaperView paper={paper} items={items} imageUrls={new Map()} design={design} />).container,
  );

  it('마지막 블록인 한 쪽보다 큰 문항도 쪼개진다 — 줄어들지 않고 번호는 한 번이다', () => {
    // 안내 + 문항 하나. 표시를 안 밀면 문항 자리의 표시가 비어 쪼개지 못하고 통째로 줄어 찍힌다
    const big = Array.from({ length: 4 }, () => stanza(16)).join('');
    const stack = draw([item(1, { stem_html: `<p>물음</p><blockquote data-box="보기">${big}</blockquote>` })]);
    expect(stack.querySelector('.a4-block--scaled')).toBeNull();
    expect(stack.querySelectorAll('.a4-sheet').length).toBeGreaterThan(1);
    expect(numbersIn(stack)).toEqual(['1.']);
    expect(stack.querySelectorAll('.pb-look-notice')).toHaveLength(1);
  });

  it('간격을 떼고 앉힌 문항 뒤 자리에는 다음 문항이 붙지 않는다 — 안내가 앞에 있어도 다음 쪽에서 시작한다', () => {
    // 앞 문항 808(6 + 20 + 32줄 640 + 빈칸 48 + 간격 94) → 남은 132 에 2번의 내용(46)은 들고 간격(94)은 안 든다.
    // 뗀 자리 86 에는 3번의 내용(46)이 들어갈 만하다 — '다음 단에서 시작' 표시가 3번이 아니라 한 칸 앞(2번)에
    // 걸리면 2번이 다음 쪽으로 밀리고 3번이 그 뒤에 간격 없이 붙는다
    const stack = draw([item(1, { stem_html: boxed(32), choices: [] }), item(2), item(3, { choices: ['가'] })]);
    const tight = Array.from(stack.querySelectorAll('.pb-q'))
      .find((q) => q.querySelector('.q-num--mint')?.textContent === '2.');
    expect(tight?.classList.contains('pb-q--split')).toBe(true);
    expect(numbersIn(tight?.closest('.a4-sheet'))).toEqual(['1.', '2.']);
    expect(numbersIn(stack)).toEqual(['1.', '2.', '3.']);
  });
});

describe('ProblemPaperView — 대체 글꼴 문서는 글꼴을 기다리지 않고 쪼갠다(코덱스 10R)', () => {
  it('안 쓰는 글꼴(화면의 Pretendard)이 끝내 안 와도 대체 글꼴(옛한글 말고는 기기 글꼴)이면 긴 문항을 쪼갠다 — 디자인 글꼴이면 기다린다', () => {
    const fonts = Object.assign(new EventTarget(), {
      status: 'loading', ready: new Promise<void>(() => {}),
      forEach: (cb: (f: unknown) => void) => [{ status: 'loading', family: '"Pretendard Variable"' }].forEach(cb),
    });
    Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
    try {
      const big = Array.from({ length: 4 }, () => stanza(16)).join('');
      const items = [item(1, { stem_html: `<p>물음</p><blockquote data-box="보기">${big}</blockquote>` })];
      const draw = (fontFallback: boolean) => render(
        <ProblemPaperView paper={paper} items={items} imageUrls={new Map()} design="exam" fontFallback={fontFallback} />,
      );
      const waiting = draw(false);
      expect(stackOf(waiting.container).querySelectorAll('.pb-q--split')).toHaveLength(0);
      waiting.unmount();

      const stack = stackOf(draw(true).container);
      expect(stack.classList.contains('pb-look--fallback') || !!stack.querySelector('.pb-look--fallback')).toBe(true);
      expect(stack.querySelectorAll('.pb-q--split').length).toBeGreaterThan(0);
      expect(stack.querySelector('.a4-block--scaled')).toBeNull();
    } finally {
      Reflect.deleteProperty(document, 'fonts');
    }
  });
});

describe('ProblemPaperView — 선지 묶음 문항이 빈 쪽보다 크면(코덱스 13R)', () => {
  it('교사용 긴 발문 + 한 줄 선지 + 정답 줄이 한 쪽을 넘으면 묶음 앞에서 갈린다 — 통째로 줄어들지 않는다', () => {
    // 발문 900 · 한 줄 선지 20 · 정답 20 + 간격 → 한 쪽(≈ 940)을 넘는다. 자를 자리는 묶음 앞(최후의 자리)뿐
    const long = item(1, { stem_html: `<p>${'가'.repeat(1800)}</p>`, choices: ['가', '나', '다', '라', '마'] });
    const stack = stackOf(render(
      <ProblemPaperView paper={paper} items={[long]} imageUrls={new Map()} design="exam" showAnswers />,
    ).container);
    expect(stack.querySelector('.a4-block--scaled')).toBeNull();
    expect(stack.querySelectorAll('.a4-sheet').length).toBeGreaterThan(1);
    expect(numbersIn(stack)).toEqual(['1.']);
  });
});
