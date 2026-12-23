import { describe, expect, it } from 'vitest';
import { assembleDraft } from './assemble';
import { blockingWarnings } from './draft-edits';
import type { ProofEdit, ProofResult } from './proof';
import { SAMPLE_IDENTITY } from './test-fixtures';
import { parseBatchOutput, type ParsedBatch } from './transcribe';

// 코덱스 22R 하네스가 '넣을 수 있음' 으로 낸 갈래들 — 묶음 응답 → 초안까지 돌려 막히는지, 평범한 입력은 안 막히는지 본다
const PAGES = [1, 2, 3, 4, 5].map((n) => ({ n, width: 1000, height: 1400 }));
const q = {
  kind: 'problem', ref: 'Q1', page: 2, box: { column: 1, top: 0.1, bottom: 0.3 }, passage_ref: null, number: 1, label: null, works: [],
  html: '', continued: false, continues: false, question_type: '객관식', stem_html: '<p>알맞은 것은?</p>', choices: ['가', '나', '다', '라', '마'],
  answer: null, has_figure: false, figures: [], area_path: ['문학'], unit_path: [], grammar_paths: [], essay_section: false,
};
const one = (o: Record<string, unknown>) => ({ ...q, ...o });
const p = (o: Record<string, unknown>) => ({ ...q, kind: 'passage', ref: 'P1', number: null, label: '', stem_html: '', choices: [], box: null, ...o });
const A = { column: 1, top: 0.1, bottom: 0.25, page: 3 };
const FIG = '<figure data-figure="1"></figure>';

function b(pages: number[], items: unknown[]): ParsedBatch {
  const parsed = parseBatchOutput({ pages, raw: JSON.stringify({ items, warnings: [], marks: [], name_boxes: [] }) });
  if (!parsed) throw new Error('견본 묶음을 못 읽음');
  return parsed;
}

let seq = 0;
const newId = () => `00000000-0000-4000-8000-${String((seq += 1)).padStart(12, '0')}`;
const proofOf = (edits: ProofEdit[]): ProofResult => ({ edits, marks: new Map(), notes: [] });
const assemble = (batches: ParsedBatch[], proof: ProofResult | null = null) =>
  assembleDraft({ identity: SAMPLE_IDENTITY, subject: null, textbook: null, pages: PAGES, batches, proof, newId }).draft;
const blockCodes = (batches: ParsedBatch[], proof: ProofResult | null = null) =>
  blockingWarnings(assemble(batches, proof).warnings).map((w) => w.code);
const edit = (target: string, find: string, replace: string): ProofEdit => ({ target, field: 'html', choice: null, find, replace });

describe('코덱스 22R 재현 — 글 지키기', () => {
  it('문장 가운데의 배점 표기가 다듬기에서 지워지면 막는다 — 물음 뒤 배점은 그대로 지운다', () => {
    expect(blockCodes([b([1, 2], [one({ stem_html: '<p>철수의 점수는 [3점]<br>몇 점인가?</p>' })])])).toContain('content_changed');
    const ok = assemble([b([1, 2], [one({ stem_html: '<p>알맞은 것은? [3점]</p>' })])]);
    expect(blockingWarnings(ok.warnings)).toEqual([]);
    expect(ok.problems[0].html).not.toContain('3점');
  });

  it('정화가 수식(MathML)을 통째로 지우면 막는다', () => {
    const math = '<p>다음 식 <math><mi>x</mi><mo>=</mo><mn>3</mn></math> 을 보고 답하시오.</p>';
    expect(blockCodes([b([1, 2], [one({ stem_html: math })])])).toContain('content_changed');
  });

  it('그림 자리표시자 하나가 두 자리에 있으면 막는다', () => {
    const twice = one({ stem_html: `<p>자료 A</p>${FIG}<p>자료 B</p>${FIG}`, has_figure: true, figures: [{ ...A, page: 2 }] });
    expect(blockCodes([b([1, 2], [twice])])).toContain('figure_misplaced');
  });

  it('안 본 쪽 그림은 같은 자리 그림이 있든 없든 막는다(코덱스 24R)', () => {
    const asked = one({ stem_html: `<p>그림을 보시오.</p>${FIG}`, has_figure: true, figures: [A] });
    const other = one({ stem_html: `<p>그림을 보시오.</p>${FIG}`, has_figure: true, figures: [{ column: 2, top: 0.7, bottom: 0.9, page: 3 }] });
    expect(blockCodes([b([1, 2], [asked]), b([2, 3], [other])])).toContain('figure_page_unseen');
    expect(blockCodes([b([1, 2], [asked]), b([2, 3], [asked])])).toContain('figure_page_unseen');
  });
});

describe('코덱스 22R 재현 — 지문·항목 빠짐', () => {
  it('앞이 없는 이어지는 지문 조각 하나는 막는다', () => {
    const tail = p({ html: '<p>그리하여 끝났다.</p>', continued: true });
    expect(blockCodes([b([1, 2], [tail, one({ passage_ref: 'P1' })])])).toContain('passage_head_missing');
    expect(blockCodes([b([1, 2], [p({ html: '<p>처음부터 끝까지.</p>' }), one({ passage_ref: 'P1' })])])).toEqual([]);
  });

  it('가리킨 지문을 아무 읽기도 못 찾으면 막는다', () => {
    expect(blockCodes([b([1, 2], [one({ passage_ref: 'P9' })])])).toContain('passage_link_lost');
  });

  it('묶음이 안 본 쪽에 적은 문항은 그 쪽을 본 묶음이 읽어도 막는다(코덱스 24R)', () => {
    const q2 = one({ ref: 'Q2', number: 2, page: 4 });
    expect(blockCodes([b([1, 2], [one({}), q2])])).toContain('item_page_unseen');
    expect(blockCodes([b([1, 2], [one({}), q2]), b([3, 4], [q2])])).toContain('item_page_unseen');
    expect(blockCodes([b([1, 2], [one({})]), b([3, 4], [q2])])).not.toContain('item_page_unseen');
  });

  it('같은 자리를 주관식·서술형으로 다르게 읽으면 막는다 — 같은 유형이면 막지 않는다', () => {
    const essay = (type: string) => one({ question_type: type, choices: [], essay_section: true, stem_html: '<p>까닭을 쓰시오.</p>' });
    expect(blockCodes([b([1, 2], [essay('주관식')]), b([2, 3], [essay('서술형')])])).toContain('reading_conflict');
    expect(blockCodes([b([1, 2], [essay('서술형')]), b([2, 3], [essay('서술형')])])).toEqual([]);
  });
});

describe('코덱스 22R 재현 — 교정', () => {
  it('늘린 고침이 지운 고침을 덮어도 적용하지 않는다', () => {
    const text = '<p>갑과 을 모두의 발언을 고려하시오.</p>';
    const draft = assemble([b([1, 2], [one({ stem_html: text })])],
      proofOf([edit('Q1', '갑과 ', ''), edit('Q1', ' 모두', ''), edit('Q1', '고려하시오', '차근차근 검토하시오')]));
    expect(draft.problems[0].html).toBe(text);
    expect(draft.warnings.some((w) => w.code === 'proof_removal_skipped')).toBe(true);
  });

  it('선지를 <math> 로 감싸는 교정은 적용하지 않는다 — 굵게 넣는 교정은 strong 으로 살린다', () => {
    const draft = assemble([b([1, 2], [one({ choices: ['B가 아니다', '나', '다', '라', '마'] })])],
      proofOf([{ target: 'Q1', field: 'choice', choice: 1, find: 'B가 아니다', replace: '<math>B가 아니다</math>' }]));
    expect(draft.problems[0].choices[0]).toBe('B가 아니다');
    expect(draft.warnings.some((w) => w.code === 'proof_removal_skipped')).toBe(true);
    const bold = assemble([b([1, 2], [one({ stem_html: '<p>밑줄 친 말을 고르시오.</p>' })])], proofOf([edit('Q1', '밑줄 친 말', '<b>밑줄 친 말</b>')]));
    expect(bold.problems[0].html).toBe('<p><strong>밑줄 친 말</strong>을 고르시오.</p>');
    expect(blockingWarnings(bold.warnings)).toEqual([]);
  });
});
