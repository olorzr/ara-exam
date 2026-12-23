import { describe, expect, it } from 'vitest';
import { assembleDraft } from './assemble';
import { blockingWarnings } from './draft-edits';
import { SAMPLE_IDENTITY } from './test-fixtures';
import { parseBatchOutput, type ParsedBatch } from './transcribe';

// 코덱스 28R — 앞에 0 을 붙인 그림 번호가 표 칸의 그림을 표 밖으로 옮겼다. 묶음 응답 → 초안까지 돌려 본다
const PAGES = [1, 2, 3].map((n) => ({ n, width: 1000, height: 1400 }));
const A = { column: 1, top: 0.1, bottom: 0.25, page: 2 };
const q = {
  kind: 'problem', ref: 'Q1', page: 2, box: { column: 1, top: 0.1, bottom: 0.3 }, passage_ref: null, number: 1, label: null, works: [],
  html: '', continued: false, continues: false, question_type: '객관식', stem_html: '<p>알맞은 것은?</p>', choices: ['가', '나', '다', '라', '마'],
  answer: null, has_figure: true, figures: [A], area_path: ['문학'], unit_path: [], grammar_paths: [], essay_section: false,
};

function b(items: unknown[]): ParsedBatch {
  const parsed = parseBatchOutput({ pages: [1, 2, 3], raw: JSON.stringify({ items, warnings: [], marks: [], name_boxes: [] }) });
  if (!parsed) throw new Error('견본 묶음을 못 읽음');
  return parsed;
}

let seq = 0;
const newId = () => `00000000-0000-4000-8000-${String((seq += 1)).padStart(12, '0')}`;
const draftOf = (stem: string) =>
  assembleDraft({ identity: SAMPLE_IDENTITY, subject: null, textbook: null, pages: PAGES, batches: [b([{ ...q, stem_html: stem }])], proof: null, newId }).draft;
const blockCodes = (stem: string) => blockingWarnings(draftOf(stem).warnings).map((w) => w.code);
const table = (fig: string) => `<p>표를 보고 답하시오.</p><table><tr><td>가</td><td>${fig}</td></tr></table><p>끝</p>`;

describe('코덱스 28R 재현 — 그림 번호 표기', () => {
  it('앞에 0 을 붙인 번호는 제자리(표 칸)에 1 로 남고 막지 않는다', () => {
    const d = draftOf(table('<figure data-figure="01"></figure>'));
    expect(d.problems[0].html).toContain('<td><figure data-figure="1"></figure></td>');
    expect(blockCodes(table('<figure data-figure="01"></figure>'))).toEqual([]);
  });

  it('정수로 못 읽는 번호는 figure_misplaced 로 막는다 — 표 뒤로 옮기지 않는다', () => {
    expect(blockCodes(table('<figure data-figure="1.0"></figure>'))).toContain('figure_misplaced');
    expect(blockCodes(table('<figure></figure>'))).toContain('figure_misplaced');
  });

  it('보통 경우 — 문단 사이 data-figure="1" 은 막지 않는다', () => {
    expect(blockCodes('<p>자료 A</p><figure data-figure="1"></figure><p>자료 B</p>')).toEqual([]);
  });
});
