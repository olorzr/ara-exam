import { describe, expect, it } from 'vitest';
import { assembleDraft } from './assemble';
import { blockingWarnings } from './draft-edits';
import { parseDraft } from './draft-schema';
import { photoBase } from './owner-readings';
import { proofPayload } from './proof';
import { proofBaseKey } from './proof-steps';
import { SAMPLE_IDENTITY } from './test-fixtures';
import { parseBatchOutput, type ParsedBatch } from './transcribe';

// 코덱스 18R — 한 주인 읽기(그대로 쓰고 다른 읽기는 견주기만)를 실제 묶음 응답 → 초안까지 돌려 본다
const PAGES = [1, 2, 3, 4, 5].map((n) => ({ n, width: 1000, height: 1400 }));
const A = { column: 1, top: 0.1, bottom: 0.25 };
const B = { column: 1, top: 0.55, bottom: 0.75 };
const TWO_FIGS = '<p>두 그림을 비교하시오.</p><figure data-figure="1"></figure><figure data-figure="2"></figure>';

function item(over: Record<string, unknown>): Record<string, unknown> {
  return {
    kind: 'problem', ref: 'Q1', page: 2, box: A, passage_ref: null, number: 1, label: null, works: [], html: '', continued: false,
    continues: false, question_type: '객관식', stem_html: '<p>알맞은 것은?</p>', choices: ['가', '나', '다', '라', '마'], answer: null,
    has_figure: false, figures: [], area_path: ['문학'], unit_path: [], grammar_paths: [], essay_section: false, ...over,
  };
}

const passage = (over: Record<string, unknown>) => item({
  kind: 'passage', ref: 'P1', number: null, label: '', stem_html: '', choices: [], box: null, ...over,
});

function batch(pages: number[], items: unknown[]): ParsedBatch {
  const parsed = parseBatchOutput({ pages, raw: JSON.stringify({ items, warnings: [], marks: [], name_boxes: [] }) });
  if (!parsed) throw new Error('견본 묶음을 못 읽음');
  return parsed;
}

let seq = 0;
const newId = () => `00000000-0000-4000-8000-${String((seq += 1)).padStart(12, '0')}`;
const assemble = (batches: ParsedBatch[]) =>
  assembleDraft({ identity: SAMPLE_IDENTITY, subject: null, textbook: null, pages: PAGES, batches, proof: null, newId }).draft;
const blockCodes = (batches: ParsedBatch[]) => blockingWarnings(assemble(batches).warnings).map((w) => w.code);

const TABLE = '<table><tr><th>시간</th><th>거리</th></tr><tr><td>1</td><td>10</td></tr><tr><td>2</td><td>20</td></tr></table>';

describe('한 주인 읽기 — 코덱스 18R', () => {
  it('깨끗한 여러 묶음 초안(같은 표·같은 그림·같은 지문 연결)은 막지 않는다', () => {
    const shared = [
      passage({ html: `<p>자료를 보고 답하시오.</p>${TABLE}` }),
      item({ passage_ref: 'P1', stem_html: TWO_FIGS, has_figure: true, figures: [{ ...A, page: 2 }, { ...B, page: 2 }] }),
    ];
    const jitter = [shared[0], item({ passage_ref: 'P1', stem_html: TWO_FIGS, has_figure: true,
      figures: [{ ...A, top: 0.11, page: 2 }, { ...B, top: 0.56, page: 2 }] })]; // 좌표만 조금 다르다 — 차례가 바뀌면 막는다(코덱스 20R)
    const draft = assemble([batch([1, 2], shared), batch([2, 3], [...jitter, item({ ref: 'Q2', number: 2, page: 3 })])]);
    expect(blockingWarnings(draft.warnings)).toEqual([]);
    expect(draft.problems.map((q) => q.number)).toEqual([1, 2]);
    expect(draft.problems[0].figures).toHaveLength(2);
    expect(draft.problems[0].passageKey).toBe(draft.passages[0].key);
    expect(parseDraft(draft, SAMPLE_IDENTITY).ok).toBe(true);
  });

  it('두 쪽에 걸친 지문은 두 쪽을 함께 본 묶음의 읽기를 쓴다 — 앞 쪽만 본 묶음은 견주기만', () => {
    const head = '<p>첫 쪽의 글이다.</p>';
    const tail = '<p>둘째 쪽에서 이어지는 글이다.</p>';
    const draft = assemble([
      batch([1, 2, 3], [passage({ page: 3, html: head, continues: true })]),
      batch([3, 4, 5], [passage({ page: 3, html: head, continues: true }), passage({ ref: 'P2', page: 4, html: tail, continued: true })]),
    ]);
    expect(blockingWarnings(draft.warnings)).toEqual([]);
    expect(draft.passages).toHaveLength(1);
    expect(draft.passages[0].html).toContain('이어지는 글');
  });

  it('걸친 쪽을 모두 함께 본 묶음이 없으면 막는다(span_unseen)', () => {
    expect(blockCodes([
      batch([1, 2], [passage({ page: 2, html: '<p>앞 쪽 글.</p>', continues: true })]),
      batch([3, 4], [passage({ page: 3, html: '<p>뒤 쪽 글.</p>', continued: true })]),
    ])).toContain('span_unseen');
  });

  it('선지 몸은 1번 칸의 (1) + (2) · ②와 ③ 도 그대로다', () => {
    const choices = ['(1) + (2)', '②와 ③', '(3)', '④ 만', '⑤ 만'];
    const draft = assemble([batch([1, 2], [item({ choices })]), batch([2, 3], [item({ choices })])]);
    expect(blockingWarnings(draft.warnings)).toEqual([]);
    expect(draft.problems[0].choices).toEqual(choices);
    const second = assemble([batch([1, 2], [item({ choices: ['②와 ③', '가', '나', '다', '라'] })])]);
    expect(second.problems[0].choices[0]).toBe('②와 ③');
  });

  it('주인 읽기가 같은 자리를 그림 둘로 잘랐으면 막고, 다른 묶음의 다른 자리가 주인에 없어도 막는다', () => {
    const dup = item({ stem_html: TWO_FIGS, has_figure: true, figures: [{ ...A, page: 2 }, { ...A, page: 2 }] });
    const both = item({ stem_html: TWO_FIGS, has_figure: true, figures: [{ ...A, page: 2 }, { ...B, page: 2 }] });
    const codes = blockCodes([batch([1, 2], [dup]), batch([2, 3], [both])]);
    expect(codes).toContain('figure_duplicate');
    expect(codes).toContain('reading_conflict');
    const one = item({ stem_html: TWO_FIGS, has_figure: true, figures: [{ ...A, page: 2 }] });
    expect(blockCodes([batch([1, 2], [one]), batch([2, 3], [both])])).toContain('reading_conflict');
  });

  it('표를 문단으로 읽은 읽기와는 같은 글로 보지 않는다', () => {
    const flat = passage({ html: '<p>자료를 보고 답하시오.</p><p>시간 거리 1 10 2 20</p>' });
    const table = passage({ html: `<p>자료를 보고 답하시오.</p>${TABLE}` });
    expect(blockCodes([batch([1, 2], [flat]), batch([2, 3], [table])])).toContain('reading_conflict');
    expect(blockCodes([batch([1, 2], [table]), batch([2, 3], [flat])])).toContain('reading_conflict');
  });

  it('겹쳐 읽은 두 묶음이 같은 문항을 다른 지문에 붙였으면 막는다', () => {
    const ga = passage({ ref: 'P1', label: '(가)', html: '<p>가 지문의 글.</p>' });
    const na = passage({ ref: 'P2', label: '(나)', html: '<p>나 지문의 글.</p>' });
    const draft = assemble([batch([1, 2], [ga, na, item({ passage_ref: 'P1' })]), batch([2, 3], [ga, na, item({ passage_ref: 'P2' })])]);
    expect(blockingWarnings(draft.warnings).map((w) => w.code)).toContain('reading_conflict');
  });

  it('교정이 보는 바탕 = 초안이 고칠 곳을 붙이는 바탕 — 다른 묶음만 조건을 읽었으면 갈아 끼우지 않고 막는다', () => {
    const short = item({ stem_html: '<p>알맞은 것은?</p>' });
    const long = item({ stem_html: '<p>알맞은 것은? (단, 둘째 문단 기준)</p>' });
    const batches = [batch([1, 2], [short]), batch([2, 3], [long])];
    const sent = proofPayload(photoBase(batches).merged) as { problems: Array<{ html: string }> };
    const draft = assemble(batches);
    expect(draft.problems[0].html).toBe(sent.problems[0].html);
    expect(blockingWarnings(draft.warnings).map((w) => w.code)).toContain('reading_conflict');
    const range = { first: 1, last: 3 };
    expect(proofBaseKey(photoBase(batches).merged, range)).toBe(proofBaseKey(photoBase(batches, newId).merged, range));
    expect(proofBaseKey(photoBase([batch([1, 2], [long])]).merged, range)).not.toBe(proofBaseKey(photoBase(batches).merged, range));
  });
});
