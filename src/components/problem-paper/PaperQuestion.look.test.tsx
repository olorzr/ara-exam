import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { buildPaperBlocks, type PaperProblemBlock } from '@/lib/problem-paper/blocks';
import type { PaperLook } from '@/lib/problem-paper/paper-look';
import type { PaperItemSnapshot, PaperSettings } from '@/types/problem-bank';
import PaperQuestion from './PaperQuestion';

/**
 * 수능형·내신형 디자인의 문항 — 번호 `1.`, 한 줄·세 칸 선지 묶음, 채운 정답 기호.
 * ⚠️ 디자인을 안 주면 마크업이 예전 그대로여야 한다.
 */

const SETTINGS: PaperSettings = { columns: 2, showScore: false, showSource: true, omr: false };

function snapshot(over: Partial<PaperItemSnapshot> = {}): PaperItemSnapshot {
  return {
    number: 7, question_type: '객관식', stem_html: '<p>물음</p>', choices: ['가', '나', '다', '라', '마'], answer: '3',
    score: null, explanation_html: '', area_path: [], work_title: '', render_mode: 'text', image_path: '',
    figure_paths: [], passage: null,
    source: {
      source_type: '내신기출', title: '', school_name: '효문고등학교', year: '2025', grade: '고1',
      semester: '2학기', exam_type: '중간', publisher: '',
    },
    ...over,
  };
}

/** n번째 문항으로 그린다 — 앞을 같은 문항으로 채워 번호를 만든다 */
function draw(
  item: PaperItemSnapshot,
  { look, showAnswers = false, number = 1 }: { look?: PaperLook; showAnswers?: boolean; number?: number } = {},
) {
  const items = Array.from({ length: number }, () => item);
  const blocks = buildPaperBlocks(items, showAnswers, { look, columns: SETTINGS.columns });
  const block = blocks.filter((b): b is PaperProblemBlock => b.kind === 'problem')[number - 1];
  const view = render(
    <PaperQuestion block={block} settings={SETTINGS} imageUrls={new Map()} showAnswers={showAnswers} look={look} />,
  );
  return { c: view.container, block };
}

const LONG = Array.from({ length: 5 }, () => '소리의 길이에 따라 뜻이 달라지는 낱말이다.');

describe('PaperQuestion — 디자인 없음(예전 그대로)', () => {
  it("번호는 두 자리 '01', 선지는 하나하나가 단위", () => {
    const { c, block } = draw(snapshot());
    expect(c.querySelector('.q-num')?.textContent).toBe('01');
    expect(c.querySelector('.pb-q')?.className).toBe('pb-q');
    expect(c.querySelector('.pb-q__choices')?.className).toBe('pb-q__choices');
    expect(c.querySelectorAll('.pb-q__choice[data-q-unit]')).toHaveLength(5);
    expect(c.querySelectorAll('[data-q-unit]')).toHaveLength(block.units.length);
  });

  it('교사용 정답 선지는 빈 기호 그대로다', () => {
    const { c } = draw(snapshot(), { showAnswers: true });
    expect(c.querySelector('.pb-q__choice--answer .pb-q__choice-glyph')?.textContent).toBe('③');
    expect(c.querySelector('.pb-q__answer')?.textContent).toBe('정답③');
  });

  it('두 자리 번호에도 자릿수 클래스가 붙지 않는다', () => {
    const { c } = draw(snapshot(), { number: 12 });
    expect(c.querySelector('.q-num')?.textContent).toBe('12');
    expect(c.querySelector('.pb-q')?.className).toBe('pb-q');
  });
});

describe('PaperQuestion — 수능형', () => {
  it("번호는 '1.' 꼴이고 짧은 선지는 한 줄 묶음이다", () => {
    const { c, block } = draw(snapshot(), { look: 'exam' });
    expect(c.querySelector('.q-num')?.textContent).toBe('1.');
    const group = c.querySelector('.pb-q__choices');
    expect(group?.className).toBe('pb-q__choices pb-q__choices--row');
    expect(group?.hasAttribute('data-q-unit')).toBe(true);
    // 묶음 안의 선지는 단위가 아니다 — 재는 쪽이 단위 수와 `[data-q-unit]` 수를 견준다
    expect(c.querySelectorAll('.pb-q__choice')).toHaveLength(5);
    expect(c.querySelectorAll('.pb-q__choice[data-q-unit]')).toHaveLength(0);
    expect(c.querySelectorAll('[data-q-unit]')).toHaveLength(block.units.length);
  });

  it('세 칸 묶음은 수정자가 다르다', () => {
    const { c } = draw(snapshot({ choices: ['비음화', '유음화', '구개음화', '된소리', '축약'] }), { look: 'exam' });
    expect(c.querySelector('.pb-q__choices')?.className).toBe('pb-q__choices pb-q__choices--grid');
  });

  it('긴 선지는 세로 — 선지마다 단위 그대로', () => {
    const { c, block } = draw(snapshot({ choices: LONG }), { look: 'exam' });
    expect(c.querySelector('.pb-q__choices')?.className).toBe('pb-q__choices');
    expect(c.querySelectorAll('.pb-q__choice[data-q-unit]')).toHaveLength(5);
    expect(c.querySelectorAll('[data-q-unit]')).toHaveLength(block.units.length);
  });

  it('두 자리·세 자리 번호는 자릿수 클래스로 들여쓰기를 넓힌다', () => {
    expect(draw(snapshot(), { look: 'exam', number: 9 }).c.querySelector('.pb-q')?.className).toBe('pb-q');
    const two = draw(snapshot(), { look: 'exam', number: 12 }).c;
    expect(two.querySelector('.q-num')?.textContent).toBe('12.');
    expect(two.querySelector('.pb-q')?.className).toBe('pb-q pb-q--d2');
    expect(draw(snapshot(), { look: 'exam', number: 100 }).c.querySelector('.pb-q')?.className).toBe('pb-q pb-q--d3');
  });

  it("교사용 — 정답 선지는 채운 기호 + '정답' 글자, 답 줄도 채운 기호", () => {
    const { c, block } = draw(snapshot(), { look: 'exam', showAnswers: true });
    const answer = c.querySelector('.pb-q__choice--answer');
    expect(answer?.querySelector('.pb-q__choice-glyph')?.textContent).toBe('❸');
    expect(answer?.querySelector('.pb-q__choice-answer-mark')?.textContent).toBe('정답');
    // 다른 선지는 빈 기호 그대로
    expect([...c.querySelectorAll('.pb-q__choice-glyph')].map((el) => el.textContent)).toEqual(['①', '②', '❸', '④', '⑤']);
    expect(c.querySelector('.pb-q__answer')?.textContent).toBe('정답❸');
    expect(c.querySelectorAll('[data-q-unit]')).toHaveLength(block.units.length);
  });

  it('복수 정답은 둘 다 채운다', () => {
    const { c } = draw(snapshot({ answer: '1,5' }), { look: 'exam', showAnswers: true });
    expect([...c.querySelectorAll('.pb-q__choice-glyph')].map((el) => el.textContent)).toEqual(['❶', '②', '③', '④', '❺']);
    expect(c.querySelector('.pb-q__answer')?.textContent).toContain('❶');
    expect(c.querySelector('.pb-q__answer')?.textContent).toContain('❺');
  });

  it('주관식 답은 글자 그대로다 — 기호가 아니다', () => {
    const { c } = draw(snapshot({ question_type: '주관식', choices: [], answer: '① 장음' }), { look: 'exam', showAnswers: true });
    expect(c.querySelector('.pb-q__answer')?.textContent).toBe('정답① 장음');
  });
});

describe('PaperQuestion — 상자로 시작하는 발문 표시(pb-q--boxlead)', () => {
  const BOX = '<blockquote data-box="보기"><p>가</p><p>나</p></blockquote>';

  it('발문이 물음으로 시작하면 표시가 없다 — 내신형이 상자를 번호 칸까지 당긴다', () => {
    const { c } = draw(snapshot({ stem_html: `<p>물음</p>${BOX}` }), { look: 'school' });
    expect(c.querySelector('.pb-q')?.classList.contains('pb-q--boxlead')).toBe(false);
  });

  it('터뜨린 상자 조각으로 시작하면 표시한다 — 번호 옆 상자를 당기면 번호와 겹친다', () => {
    const { c, block } = draw(snapshot({ stem_html: BOX }), { look: 'school' });
    expect(block.units[0]).toMatchObject({ kind: 'head', box: expect.anything() });
    expect(c.querySelector('.pb-q')?.classList.contains('pb-q--boxlead')).toBe(true);
  });

  it('통째로 실린 상자(표가 든 〈보기〉)로 시작해도 표시한다', () => {
    const whole = '<blockquote data-box="보기"><table><tbody><tr><td>가</td></tr></tbody></table></blockquote>';
    const { c } = draw(snapshot({ stem_html: whole }), { look: 'exam' });
    expect(c.querySelector('.pb-q')?.classList.contains('pb-q--boxlead')).toBe(true);
  });

  it('디자인이 없으면 상자로 시작해도 클래스가 예전 그대로다', () => {
    const { c } = draw(snapshot({ stem_html: BOX }));
    expect(c.querySelector('.pb-q')?.className).toBe('pb-q');
  });
});

describe('PaperQuestion — 내신형', () => {
  it("번호 '1.' · 한 줄 묶음은 같고, 세 칸 묶음은 없다", () => {
    const row = draw(snapshot(), { look: 'school' }).c;
    expect(row.querySelector('.q-num')?.textContent).toBe('1.');
    expect(row.querySelector('.pb-q__choices')?.className).toBe('pb-q__choices pb-q__choices--row');
    const vertical = draw(snapshot({ choices: ['비음화', '유음화', '구개음화', '된소리', '축약'] }), { look: 'school' }).c;
    expect(vertical.querySelector('.pb-q__choices')?.className).toBe('pb-q__choices');
  });
});

describe('PaperQuestion — 표 선지의 정답(코덱스 1R)', () => {
  // 행렬 표 선지 — 발문의 ㉠ ㉡ 두 칸 + 줄바꿈 선지
  const MATRIX = snapshot({
    stem_html: '<p>물음</p><p>㉠ ㉡</p>', choices: ['가<br>나', '다<br>라', '마<br>바', '사<br>아', '자<br>차'],
  });

  it.each(['exam', 'school'] as const)('%s 교사용 — 표의 정답 줄 번호도 채운 기호, 꼬리표와 함께', (look) => {
    const { c } = draw(MATRIX, { look, showAnswers: true });
    const answer = c.querySelector('.pb-q__paired-choices .pb-q__choice--answer');
    expect(answer?.querySelector('.pb-q__choice-glyph')?.textContent).toBe('❸');
    expect(answer?.querySelector('.pb-q__choice-answer-mark')?.textContent).toBe('정답');
    // 다른 줄은 빈 기호 그대로
    expect(c.querySelector('.pb-q__paired-choices tbody tr .pb-q__choice-glyph')?.textContent).toBe('①');
  });

  it('디자인이 없으면 표의 정답 줄 번호는 예전 그대로 빈 기호다', () => {
    const { c } = draw(MATRIX, { showAnswers: true });
    expect(c.querySelector('.pb-q__paired-choices .pb-q__choice--answer .pb-q__choice-glyph')?.textContent).toBe('③');
  });
});
