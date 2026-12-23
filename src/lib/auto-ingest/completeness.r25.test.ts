import { describe, expect, it } from 'vitest';
import { assembleDraft } from './assemble';
import { blockingWarnings } from './draft-edits';
import { SAMPLE_IDENTITY } from './test-fixtures';
import { parseBatchOutput, type ParsedBatch } from './transcribe';

// 코덱스 25R 하네스가 '막는 경고 0' 으로 낸 갈래들 — 묶음 응답 → 초안까지 돌려 막히는지, 평범한 입력은 안 막히는지 본다
const PAGES = [1, 2, 3, 4, 5].map((n) => ({ n, width: 1000, height: 1400 }));
const q = {
  kind: 'problem', ref: 'Q1', page: 3, box: { column: 1, top: 0.1, bottom: 0.3 }, passage_ref: null, number: 1, label: null, works: [],
  html: '', continued: false, continues: false, question_type: '객관식', stem_html: '<p>알맞은 것은?</p>', choices: ['가', '나', '다', '라', '마'],
  answer: null, has_figure: false, figures: [], area_path: ['문학'], unit_path: [], grammar_paths: [], essay_section: false,
};
const passage = { ...q, kind: 'passage', ref: 'P1', number: null, html: '<p>옛날 옛적에 호랑이가 살았다.</p>', stem_html: '', choices: [] };

function b(pages: number[], items: unknown[]): ParsedBatch {
  const parsed = parseBatchOutput({ pages, raw: JSON.stringify({ items, warnings: [], marks: [], name_boxes: [] }) });
  if (!parsed) throw new Error('견본 묶음을 못 읽음');
  return parsed;
}

let seq = 0;
const newId = () => `00000000-0000-4000-8000-${String((seq += 1)).padStart(12, '0')}`;
const blockCodes = (batches: ParsedBatch[]) => blockingWarnings(
  assembleDraft({ identity: SAMPLE_IDENTITY, subject: null, textbook: null, pages: PAGES, batches, proof: null, newId }).draft.warnings,
).map((w) => w.code);
const both = (item: unknown, other: unknown = item) => blockCodes([b([1, 2, 3], [item]), b([3, 4, 5], [other])]);

describe('코덱스 25R 재현 — 종류가 버리는 칸', () => {
  it('문항의 지문 칸에 적은 조건절은 막는다', () => {
    expect(blockCodes([b([1, 2, 3], [{ ...q, html: '<p>단, 갑은 제외한다.</p>' }])])).toContain('field_discarded');
  });

  it('지문의 발문 칸에 적은 글은 막는다', () => {
    expect(blockCodes([b([1, 2, 3], [{ ...passage, stem_html: '<p>호랑이는 산에 살았다.</p>' }, { ...q, passage_ref: 'P1' }])]))
      .toContain('field_discarded');
  });

  it('제 칸에 적은 평범한 문항·지문은 지나간다', () => {
    expect(blockCodes([b([1, 2, 3], [passage, { ...q, passage_ref: 'P1' }])])).toEqual([]);
  });
});

describe('코덱스 25R 재현 — 겹쳐 읽은 표·목록 모양', () => {
  const table = (td: string) => ({ ...q, stem_html: `<p>색칠한 칸은?</p><table><tbody><tr>${td}<td>나</td></tr></tbody></table>` });
  const list = (tag: string) => ({ ...q, stem_html: `<p>알맞은 것은?</p><${tag}><li>가</li><li>나</li></${tag}>` });

  it('한 읽기만 칸 바탕색이 있으면 막는다', () => {
    expect(both(table('<td>가</td>'), table('<td style="background-color: #eeeeee">가</td>'))).toContain('reading_conflict');
    expect(both(table('<td style="background-color: #eeeeee">가</td>'), table('<td>가</td>'))).toContain('reading_conflict');
  });

  it('번호 목록과 점 목록, 항목 경계가 다르면 막는다', () => {
    expect(both(list('ol'), list('ul'))).toContain('reading_conflict');
    expect(both(list('ul'), list('ol'))).toContain('reading_conflict');
    // 항목 둘을 하나로 읽은 읽기가 주인이면 막는다(주인이 경계를 더 가진 쪽이면 잃는 것이 없다)
    const merged = { ...q, stem_html: '<p>알맞은 것은?</p><ol><li>가 나</li></ol>' };
    expect([...both(list('ol'), merged), ...both(merged, list('ol'))]).toContain('reading_conflict');
  });

  it('같은 표·목록·꾸밈은 지나간다', () => {
    expect(both(table('<td style="background-color: #eeeeee; text-align: center">가</td>'))).toEqual([]);
    expect(both(list('ol'))).toEqual([]);
    expect(both({ ...q, stem_html: '<p><u>ㄱ</u>에 <strong>알맞은</strong> 것은?</p>' })).toEqual([]);
  });
});
