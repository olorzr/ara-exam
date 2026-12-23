import { describe, expect, it } from 'vitest';
import { assembleDraft } from './assemble';
import { spotWarnings } from './test-spots';
import { SAMPLE_IDENTITY } from './test-fixtures';
import { parseBatchOutput, type ParsedBatch } from './transcribe';

// 코덱스 26R 하네스가 '막는 경고 0' 으로 낸 갈래들 — 묶음 응답 → 초안까지 돌려 막히는지, 평범한 입력은 안 막히는지 본다
const PAGES = [1, 2, 3, 4, 5].map((n) => ({ n, width: 1000, height: 1400 }));
const q = {
  kind: 'problem', ref: 'Q1', page: 3, box: { column: 1, top: 0.1, bottom: 0.3 }, passage_ref: null, number: 1, label: null, works: [],
  html: '', continued: false, continues: false, question_type: '객관식', stem_html: '<p>알맞은 것은?</p>', choices: ['가', '나', '다', '라', '마'],
  answer: null, has_figure: false, figures: [], area_path: ['문학'], unit_path: [], grammar_paths: [], essay_section: false,
};

function b(pages: number[], items: unknown[]): ParsedBatch {
  const parsed = parseBatchOutput({ pages, raw: JSON.stringify({ items, warnings: [], marks: [], name_boxes: [] }) });
  if (!parsed) throw new Error('견본 묶음을 못 읽음');
  return parsed;
}

let seq = 0;
const newId = () => `00000000-0000-4000-8000-${String((seq += 1)).padStart(12, '0')}`;
const spotCodes = (batches: ParsedBatch[]) => spotWarnings(
  assembleDraft({ identity: SAMPLE_IDENTITY, subject: null, textbook: null, pages: PAGES, batches, proof: null, newId }).draft.warnings,
).map((w) => w.code);
const both = (item: unknown, other: unknown = item) => spotCodes([b([1, 2, 3], [item]), b([3, 4, 5], [other])]);
const stem = (html: string) => ({ ...q, stem_html: html });

describe('코덱스 26R 재현 — 블록이 닫히는 자리·깊이', () => {
  it('글은 같고 칸·목록이 닫히는 자리만 다르면 알리지 않는다 — 한쪽만 표면 알린다(원장님 결정 2026-12-23)', () => {
    const inCell = stem('<table><tbody><tr><td>가 나</td></tr></tbody></table>');
    const after = stem('<table><tbody><tr><td>가</td></tr></tbody></table><p>나</p>');
    expect(both(inCell, after)).toEqual([]);
    expect(both(stem('<ol><li>가</li></ol><ol><li>나</li></ol>'), stem('<ol><li>가<ol><li>나</li></ol></li></ol>'))).toEqual([]);
    expect(both(inCell, stem('<p>가 나</p>'))).toContain('reading_conflict');
    expect(both(stem('<p>가 나</p>'), inCell)).toContain('reading_conflict');
  });

  it('같은 표·목록·겹친 목록은 지나간다', () => {
    expect(both(stem('<table><tbody><tr><td>가</td></tr></tbody></table><p>나</p>'))).toEqual([]);
    expect(both(stem('<ol><li>가<ol><li>나</li></ol></li></ol>'))).toEqual([]);
  });
});

describe('코덱스 26R 재현 — 정화가 지운 요소·속성', () => {
  it('선지 안의 번호 목록은 알린다', () => {
    const choices = ['<ol><li>갑</li><li>을</li></ol>', '나', '다', '라', '마'];
    expect(spotCodes([b([1, 2, 3], [{ ...q, choices }])])).toContain('markup_lost');
  });

  it('빨간 글자를 묻는 발문은 알린다', () => {
    expect(spotCodes([b([1, 2, 3], [stem('<p>다음 중 <span style="color: red">빨간</span> 낱말의 뜻은?</p>')])])).toContain('markup_lost');
  });

  it('평범한 발문·선지는 지나간다', () => {
    expect(spotCodes([b([1, 2, 3], [stem('<p><b>알맞은</b> 것은? <u>ㄱ</u> &middot; 3 &lt; 5</p>')])])).toEqual([]);
    expect(spotCodes([b([1, 2, 3], [{ ...q, choices: ['<u>갑</u>', '<strong>을</strong>', '병', '정', '무'] }])])).toEqual([]);
  });
});
