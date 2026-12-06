import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { EXPLANATION_INLINE_MAX_CHARS } from '@/lib/problem-paper/answers';
import { buildPaperBlocks } from '@/lib/problem-paper/blocks';
import type { PaperLook } from '@/lib/problem-paper/paper-look';
import type { PaperItemSnapshot, PaperSettings } from '@/types/problem-bank';
import { renderPaperBlocks } from './PaperPrintBlocks';

/**
 * 인쇄 블록 그리기의 디자인 갈래 — 그림 문항·따로 흘러가는 해설도 글 문항과 같은 번호 표기·들여쓰기를 쓴다.
 * ⚠️ `look` 을 안 주면 마크업이 글자 그대로 예전과 같다(기존 PaperPrintBlocks.test 가 고치지 않고 통과).
 */

const SETTINGS: PaperSettings = { columns: 2, showScore: false, showSource: true, omr: false };

function snapshot(over: Partial<PaperItemSnapshot> = {}): PaperItemSnapshot {
  return {
    number: 1, question_type: '객관식', stem_html: '<p>다음 글의 갈래는?</p>',
    choices: ['소설', '시', '수필', '희곡', '극'], answer: '1', score: null,
    explanation_html: '', area_path: [], work_title: '', render_mode: 'text',
    image_path: '', figure_paths: [], passage: null,
    source: {
      source_type: '내신기출', title: '', school_name: '상현중학교', year: '2026', grade: '중2',
      semester: '1학기', exam_type: '중간', publisher: '',
    },
    ...over,
  };
}

/** 따로 흘려 보낼 만큼 긴 해설 */
const LONG = `<p>${'해'.repeat(EXPLANATION_INLINE_MAX_CHARS + 50)}</p>`;

function draw(items: PaperItemSnapshot[], showAnswers: boolean, look?: PaperLook) {
  const nodes = renderPaperBlocks({
    blocks: buildPaperBlocks(items, showAnswers, { look, columns: SETTINGS.columns }),
    settings: SETTINGS, imageUrls: new Map([['q/a.png', 'https://example.test/a.png']]), showAnswers, look,
  });
  return render(<div>{nodes}</div>).container;
}

/**
 * 인쇄 번호는 스냅샷의 원래 번호가 아니라 **문제지 안의 차례**다 — `count` 번째 문항이 그 번호를 받게 앞을 채운다.
 * 돌려주는 것은 그 마지막 문항의 블록 뿌리들만 고르기 쉽게 한 목록 전체다.
 */
const upTo = (count: number, last: Partial<PaperItemSnapshot>): PaperItemSnapshot[] =>
  [...Array.from({ length: count - 1 }, () => snapshot()), snapshot(last)];

const IMAGE: Partial<PaperItemSnapshot> = { render_mode: 'image', image_path: 'q/a.png' };

/** 마지막 문항(그림 문항)의 뿌리 */
const lastImage = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('.pb-q')).filter((el) => el.querySelector('img') !== null).at(-1);

describe('renderPaperBlocks — 그림 문항', () => {
  it('기본 디자인은 두 자리 번호이고 자릿수 클래스가 없다', () => {
    const root = lastImage(draw(upTo(12, IMAGE), false));
    expect(root?.querySelector('.q-num')?.textContent).toBe('12');
    expect(root?.className).not.toContain('pb-q--d');
    expect(lastImage(draw(upTo(3, IMAGE), false))?.querySelector('.q-num')?.textContent).toBe('03');
  });

  it.each(['exam', 'school'] as const)('%s — 번호는 1. 꼴이고 두·세 자리면 자릿수 클래스가 붙는다', (look) => {
    const one = lastImage(draw(upTo(3, IMAGE), false, look));
    expect(one?.querySelector('.q-num')?.textContent).toBe('3.');
    expect(one?.className).not.toContain('pb-q--d');
    const two = lastImage(draw(upTo(12, IMAGE), false, look));
    expect(two?.querySelector('.q-num')?.textContent).toBe('12.');
    expect(two?.classList.contains('pb-q--d2')).toBe(true);
    const three = lastImage(draw(upTo(120, IMAGE), false, look));
    expect(three?.querySelector('.q-num')?.textContent).toBe('120.');
    expect(three?.classList.contains('pb-q--d3')).toBe(true);
  });

  it('교사용 답 줄 — 새 디자인이면 채운 기호, 기본 디자인이면 예전 기호', () => {
    expect(draw([snapshot(IMAGE)], true).querySelector('.pb-q__answer')?.textContent).toBe('정답①');
    expect(draw([snapshot(IMAGE)], true, 'exam').querySelector('.pb-q__answer')?.textContent).toBe('정답❶');
  });
});

describe('renderPaperBlocks — 따로 흘러가는 해설', () => {
  const parts = (container: HTMLElement) => Array.from(container.querySelectorAll('.pb-q__explanation--part'));

  it('기본 디자인은 클래스가 예전 그대로다', () => {
    const [first] = parts(draw(upTo(12, { explanation_html: LONG }), true));
    expect(first.className).toBe('pb-q__explanation pb-q__explanation--part pb-q__explanation--first pb-q__explanation--last');
  });

  it('새 디자인은 번호 자릿수를 따라 들여 쓴다 — 조각마다 같은 클래스', () => {
    const two = parts(draw(upTo(12, { explanation_html: `${LONG}${LONG}` }), true, 'school'));
    expect(two.length).toBeGreaterThan(1);
    for (const part of two) expect(part.classList.contains('pb-q--d2')).toBe(true);
    const [one] = parts(draw(upTo(3, { explanation_html: LONG }), true, 'school'));
    expect(one.className).not.toContain('pb-q--d');
  });
});

describe('renderPaperBlocks — 글 문항', () => {
  it('look 을 문항까지 넘긴다 — 번호 1. · 채운 정답 기호', () => {
    const container = draw([snapshot({ answer: '2' })], true, 'exam');
    expect(container.querySelector('.q-num')?.textContent).toBe('1.');
    expect(container.querySelector('.pb-q__choice--answer .pb-q__choice-glyph')?.textContent).toBe('❷');
  });

  it('look 이 없으면 예전 번호·기호다', () => {
    const container = draw([snapshot({ answer: '2' })], true);
    expect(container.querySelector('.q-num')?.textContent).toBe('01');
    expect(container.querySelector('.pb-q__choice--answer .pb-q__choice-glyph')?.textContent).toBe('②');
  });
});
