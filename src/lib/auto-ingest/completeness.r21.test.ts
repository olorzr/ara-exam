import { describe, expect, it } from 'vitest';
import { assembleDraft } from './assemble';
import { blockingWarnings } from './draft-edits';
import type { ProofEdit, ProofResult } from './proof';
import { SAMPLE_IDENTITY } from './test-fixtures';
import { parseBatchOutput, type ParsedBatch } from './transcribe';

// 코덱스 21R 하네스가 '넣을 수 있음' 으로 낸 갈래들 — 묶음 응답 → 초안까지 돌려 막히는지, 평범한 입력은 안 막히는지 본다
const PAGES = [1, 2, 3, 4, 5].map((n) => ({ n, width: 1000, height: 1400 }));
const q = {
  kind: 'problem', ref: 'Q1', page: 2, box: { column: 1, top: 0.1, bottom: 0.3 }, passage_ref: 'P1', number: 1, label: null, works: [],
  html: '', continued: false, continues: false, question_type: '객관식', stem_html: '<p>알맞은 것은?</p>', choices: ['가', '나', '다', '라', '마'],
  answer: null, has_figure: false, figures: [], area_path: ['문학'], unit_path: [], grammar_paths: [], essay_section: false,
};
const p = (o: Record<string, unknown>) => ({ ...q, kind: 'passage', ref: 'P1', number: null, label: '', stem_html: '', choices: [], passage_ref: null, box: null, ...o });
const A = { column: 1, top: 0.1, bottom: 0.25, page: 2 };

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

const FIG = '<figure data-figure="1"></figure>';
const AFTER_A = `<p>자료 A</p>${FIG}<p>자료 B</p>`;
const AFTER_B = `<p>자료 A</p><p>자료 B</p>${FIG}`;
const one = (o: Record<string, unknown>) => ({ ...q, passage_ref: null, ...o });
const edit = (target: string, find: string, replace: string): ProofEdit => ({ target, field: 'html', choice: null, find, replace });

describe('코덱스 21R 재현', () => {
  it('묶음이 안 본 쪽의 그림은 다른 쪽에서 자르지 않고 막는다(out-of-batch figure page)', () => {
    const asked = one({ stem_html: `<p>그림을 보시오.</p>${FIG}`, has_figure: true, figures: [{ ...A, page: 3 }] });
    const codes = blockCodes([b([1, 2], [asked])]);
    expect(codes).toContain('figure_page_unseen');
    const draft = assemble([b([1, 2], [asked])]);
    expect(draft.problems[0].figures.every((f) => f.page !== 2)).toBe(true);
  });

  it('안 본 쪽 그림은 그 쪽을 본 묶음이 내도 막는다(코덱스 24R) · 묶음 안 그림은 그대로', () => {
    const asked = one({ stem_html: `<p>그림을 보시오.</p>${FIG}`, has_figure: true, figures: [{ ...A, page: 3 }] });
    const draft = assemble([b([1, 2], [asked]), b([2, 3], [asked])]);
    expect(blockingWarnings(draft.warnings).map((w) => w.code)).toEqual(['figure_page_unseen']);
    const inBatch = assemble([b([1, 2], [one({ stem_html: `<p>그림을 보시오.</p>${FIG}`, has_figure: true, figures: [A] })])]);
    expect(blockingWarnings(inBatch.warnings)).toEqual([]);
    expect(inBatch.problems[0].figures.map((f) => f.page)).toEqual([2]);
  });

  it('같은 그림을 다른 글 뒤에 둔 읽기는 막는다(figure placement) — 같은 자리면 막지 않는다', () => {
    const at = (html: string) => one({ stem_html: html, has_figure: true, figures: [A] });
    expect(blockCodes([b([1, 2], [at(AFTER_A)]), b([2, 3], [at(AFTER_B)])])).toContain('reading_conflict');
    expect(blockCodes([b([1, 2], [at(AFTER_A)]), b([2, 3], [at(AFTER_A)])])).toEqual([]);
  });

  it('교정이 그림 자리표시자를 건드리면 적용하지 않는다 — 그림 옆 오타 고침은 적용한다', () => {
    const fig = one({ stem_html: AFTER_A, has_figure: true, figures: [A] });
    const moved = assemble([b([1, 2], [fig])], proofOf([edit('Q1', `${FIG}<p>자료 B</p>`, `<p>자료 B</p>${FIG}`)]));
    expect(moved.problems[0].html).toBe(AFTER_A);
    expect(moved.warnings.find((w) => w.code === 'proof_removal_skipped')?.level).toBe('warn');
    const typo = assemble([b([1, 2], [one({ stem_html: `<p>자료 가를 보고 답하시요</p>${FIG}`, has_figure: true, figures: [A] })])],
      proofOf([edit('Q1', '답하시요', '답하시오')]));
    expect(typo.problems[0].html).toBe(`<p>자료 가를 보고 답하시오</p>${FIG}`);
    expect(blockingWarnings(typo.warnings)).toEqual([]);
  });

  it('같은 지문을 P1·P01 로 나눠 적은 교정도 합쳐 지우면 적용하지 않는다(proof target alias)', () => {
    const text = '<p>갑과 을 모두의 발언을 고려하시오.</p>';
    const draft = assemble([b([1, 2], [p({ html: text }), q])], proofOf([edit('P1', '갑과 ', ''), edit('P01', ' 모두', '')]));
    expect(draft.passages[0].html).toBe(text);
    expect(draft.warnings.find((w) => w.code === 'proof_removal_skipped')?.level).toBe('warn');
  });

  it('정화가 위첨자를 지우면 막는다(markup lost) — 굵게·기울임은 같은 뜻의 태그로 살린다', () => {
    expect(blockCodes([b([1, 2], [one({ stem_html: '<p>x<sup>2</sup>의 값은?</p>' })])])).toContain('markup_lost');
    const kept = assemble([b([1, 2], [one({ stem_html: '<p><b>굵은</b> 말과 <i>기운</i> 말, <u>밑줄</u>, x<br>y</p>' })])]);
    expect(blockingWarnings(kept.warnings)).toEqual([]);
    expect(kept.problems[0].html).toBe('<p><strong>굵은</strong> 말과 <em>기운</em> 말, <u>밑줄</u>, x<br>y</p>');
  });

  it('주관식인데 빈 선지 칸 하나를 읽었어도 막는다(type conflict)', () => {
    expect(blockCodes([b([1, 2], [one({ question_type: '주관식', choices: [''] })])])).toContain('type_choices_conflict');
    expect(blockCodes([b([1, 2], [one({ question_type: '주관식', choices: [] })])])).toEqual([]);
  });
});
