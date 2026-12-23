import { describe, expect, it } from 'vitest';
import { assembleDraft } from './assemble';
import { blockingWarnings } from './draft-edits';
import { SAMPLE_IDENTITY } from './test-fixtures';
import { parseBatchOutput, type ParsedBatch } from './transcribe';

// 코덱스 30R 재현 — 묶음 응답 → 초안까지 돌려 막히는지, 평범한 입력은 안 막히는지 본다
const PAGES = [1, 2, 3, 4, 5].map((n) => ({ n, width: 1000, height: 1400 }));
const q = {
  kind: 'problem', ref: 'Q1', page: 3, box: { column: 1, top: 0.4, bottom: 0.6 }, passage_ref: 'P1', number: 1, label: null, works: [],
  html: '', continued: false, continues: false, question_type: '객관식', stem_html: '<p>알맞은 것은?</p>', choices: ['가', '나', '다', '라', '마'],
  answer: null, has_figure: false, figures: [], area_path: ['문학'], unit_path: [], grammar_paths: [], essay_section: false,
};
const p = (o: Record<string, unknown>) => ({ ...q, kind: 'passage', ref: 'P1', number: null, label: '', stem_html: '', choices: [], passage_ref: null, box: null, ...o });

function b(pages: number[], items: unknown[]): ParsedBatch {
  const parsed = parseBatchOutput({ pages, raw: JSON.stringify({ items, warnings: [], marks: [], name_boxes: [] }) });
  if (!parsed) throw new Error('견본 묶음을 못 읽음');
  return parsed;
}

let seq = 0;
const newId = () => `00000000-0000-4000-8000-${String((seq += 1)).padStart(12, '0')}`;
const assemble = (batches: ParsedBatch[]) =>
  assembleDraft({ identity: SAMPLE_IDENTITY, subject: null, textbook: null, pages: PAGES, batches, proof: null, newId }).draft;
const blockCodes = (batches: ParsedBatch[]) =>
  blockingWarnings(assemble(batches).warnings).map((w) => w.code);

const two = (first: string, second: string) =>
  blockCodes([b([1, 2, 3], [p({ label: '(가)', html: first }), q]), b([3, 4, 5], [p({ label: '(가)', html: second }), q])]);

describe('코덱스 30R 재현 — 색칠한 빈칸', () => {
  const plain = '<p>가&nbsp;나</p>';

  it.each([
    ['색칠한 빈칸', '<p>가<span style="background-color:yellow">&nbsp;</span>나</p>'],
    ['밑줄 빈칸', '<p>가<u>&nbsp;&nbsp;&nbsp;</u>나</p>'],
    ['겹친 꾸밈 속 빈칸', '<p>가<span style="background-color:yellow"><strong>&nbsp;</strong></span>나</p>'],
  ])('한쪽만 %s으로 읽으면 어느 쪽이 주인이든 막는다', (_name, marked) => {
    expect(two(plain, marked)).toContain('reading_conflict');
    expect(two(marked, plain)).toContain('reading_conflict');
    expect(two(marked, marked)).toEqual([]);
  });

  it('보통 경우 — 띄어쓰기를 꾸밈 안에 넣든 밖에 넣든, 빈칸을 굵게 읽든 막지 않는다', () => {
    expect(two('<p>가 <u>나</u> 다</p>', '<p>가<u> 나 </u>다</p>')).toEqual([]);
    expect(two('<p>가 나</p>', '<p>가<strong> </strong>나</p>')).toEqual([]);
  });

  it('빈칸 길이만 다르게 읽은 것은 막지 않는다', () => {
    expect(two('<p>가 <u>&nbsp;</u> 나</p>', '<p>가 <u>&nbsp;&nbsp;&nbsp;</u> 나</p>')).toEqual([]);
  });
});

describe('코덱스 30R 재현 — 여러 줄 띄운 자리', () => {
  it('줄바꿈이 둘 이상인 빈 문단은 그대로 남고 막지 않는다', () => {
    const draft = assemble([b([1, 2, 3], [p({ html: '<p>첫 연</p><p><br><br><br></p><p>둘째 연</p>' }), q])]);
    expect(draft.passages[0].html.match(/<br/g)).toHaveLength(3);
    expect(blockingWarnings(draft.warnings)).toEqual([]);
  });

  it('보통 경우 — 줄바꿈 하나뿐인 빈 문단은 맞춘다', () => {
    const draft = assemble([b([1, 2, 3], [p({ html: '<p>첫 연</p><p><br></p><p>둘째 연</p>' }), q])]);
    expect(draft.passages[0].html).toBe('<p>첫 연</p><p></p><p>둘째 연</p>');
  });
});
