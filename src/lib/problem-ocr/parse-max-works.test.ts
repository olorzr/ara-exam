import { describe, expect, it } from 'vitest';
import { parseOcrDraft } from './parse';

/** 자동 적재가 전사 후보를 더 받는 선택 인자(maxWorks — 코덱스 6R). 기본은 예전 그대로 */
const ctx = { pages: [1], areaTree: [], unitTree: [] };
const passage = (titles: string[]) => ({
  kind: 'passage', ref: 'P1', page: 1, box: null, passage_ref: null, number: null, label: null,
  works: titles.map((title) => ({ label: null, title, author: '', title_source: 'printed' })),
  html: '<p>지문</p>', continued: false, continues: false, question_type: '객관식', stem_html: '',
  choices: [], answer: null, has_figure: false, figures: [], area_path: [], unit_path: [], grammar_paths: [],
});
const json = (titles: string[]) => JSON.stringify({ items: [passage(titles)], warnings: [] });

describe('parseOcrDraft — 작품 후보 상한(maxWorks)', () => {
  it('기본은 은행 상한 그대로 — 한 칸에 이어 적은 작품도 8편에서 자른다', () => {
    const joined = Array.from({ length: 12 }, (_, i) => `작품${i + 1}`).join(' · ');
    const draft = parseOcrDraft(json([joined]), ctx)!;
    expect(draft.items[0].works).toHaveLength(8);
  });

  it('maxWorks 를 주면 그만큼 후보를 받는다(자동 적재는 16편 — 동의어는 서버가 합친다)', () => {
    const titles = Array.from({ length: 12 }, (_, i) => `작품${i + 1}`);
    const draft = parseOcrDraft(json(titles), { ...ctx, maxWorks: 16 })!;
    expect(draft.items[0].works.map((w) => w.title)).toEqual(titles);
  });
});
