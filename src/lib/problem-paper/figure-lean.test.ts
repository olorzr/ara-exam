import { describe, it, expect } from 'vitest';
import { trimPassageToAskedWorks } from './trim-works';
import type { PaperItemSnapshot, PaperPassageSnapshot, PassageWork } from '@/types/problem-bank';

const WORKS: PassageWork[] = [
  { label: '가', title: '서시', author: '윤동주' },
  { label: '나', title: '광야', author: '이육사' },
];

function passage(html: string, figures: string[]): PaperPassageSnapshot {
  return {
    id: 'p1', label: '', title: '서시 · 광야', author: '윤동주 · 이육사', html,
    render_mode: 'text', image_path: '', works: WORKS, figure_paths: figures,
  };
}

function item(p: PaperPassageSnapshot): PaperItemSnapshot {
  return {
    number: 1, question_type: '객관식', stem_html: '<p>물음</p>', choices: [], answer: '1', score: null,
    explanation_html: '', area_path: [], work_title: '서시', work_titles: ['서시'], render_mode: 'text',
    image_path: '', figure_paths: [], passage: p,
    source: { source_type: '내신기출', title: '', school_name: '', year: '', grade: '', exam_type: '', publisher: '' },
  };
}

const trim = (html: string, figures: string[]) => {
  const p = passage(html, figures);
  return trimPassageToAskedWorks(p, [item(p)]);
};

describe('남기는 작품 구역 밖의 그림', () => {
  const ga = '<blockquote data-box="가"><p>죽는 날까지</p></blockquote>';
  const na = '<blockquote data-box="나"><p>까마득한 날에</p></blockquote>';

  it('두 작품 상자 사이에 따로 둔 그림이 있으면 빼지 않는다(코덱스 r61)', () => {
    expect(trim(`${ga}<figure data-figure="1"></figure>${na}`, ['a.jpg'])).toBeNull();
    expect(trim(`<p>자료</p><figure data-figure="1"></figure>${ga}${na}`, ['a.jpg'])).toBeNull();
  });

  it('남기는 작품 안의 이름 없는 상자도 딸린 자료다 — 그림·원문자가 뺄 구역을 부를 수 있다(코덱스 r127)', () => {
    const withBox = (inner: string) => `<blockquote data-box="가"><p>죽는 날까지</p><blockquote>${inner}</blockquote></blockquote>`;
    expect(trim(`${withBox('<figure data-figure="1"></figure>')}${na}`, ['a.jpg'])).toBeNull();
    const marked = '<blockquote data-box="나"><p>㉡까마득한 날에</p></blockquote>';
    expect(trim(`${withBox('<p>㉡의 표현을 확인하자.</p>')}${marked}`, [])).toBeNull();
    expect(trim(`${withBox('<p>시인의 삶을 떠올리자.</p>')}${marked}`, [])).not.toBeNull();
  });

  it('남기는 작품 구역 안의 그림·경로가 빈 자리표시자는 막지 않는다', () => {
    const inGa = '<blockquote data-box="가"><p>죽는 날까지</p><figure data-figure="1"></figure></blockquote>';
    expect(trim(`${inGa}${na}`, ['a.jpg'])).not.toBeNull();
    expect(trim(`${ga}<figure data-figure="1"></figure>${na}`, [''])).not.toBeNull();
  });
});

describe('남길 구역의 본문', () => {
  const na = '<blockquote data-box="나"><p>까마득한 날에</p></blockquote>';
  it('딸린 상자만 남은 구역은 본문이 없는 것이다 — 빼지 않는다(코덱스 r128)', () => {
    expect(trim(`<blockquote data-box="가"><blockquote data-box="보기"><p>감상</p></blockquote></blockquote>${na}`, [])).toBeNull();
    expect(trim(`<blockquote data-box="가"><blockquote><p>감상</p></blockquote></blockquote>${na}`, [])).toBeNull();
    expect(trim(`<blockquote data-box="가"><blockquote data-box="A"><p>죽는 날까지</p></blockquote></blockquote>${na}`, [])).not.toBeNull();
  });
});
