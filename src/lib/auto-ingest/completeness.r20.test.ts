import { describe, expect, it } from 'vitest';
import { assembleDraft } from './assemble';
import { blockingWarnings } from './draft-edits';
import { parseDraft } from './draft-schema';
import type { ProofEdit, ProofResult } from './proof';
import { SAMPLE_IDENTITY } from './test-fixtures';
import { parseBatchOutput, type ParsedBatch } from './transcribe';

// 코덱스 20R 하네스가 '넣을 수 있음' 으로 낸 갈래들 — 묶음 응답 → 초안까지 돌려 막히는지, 평범한 입력은 안 막히는지 본다
const PAGES = [1, 2, 3, 4, 5].map((n) => ({ n, width: 1000, height: 1400 }));
const q = {
  kind: 'problem', ref: 'Q1', page: 2, box: { column: 1, top: 0.1, bottom: 0.3 }, passage_ref: 'P1', number: 1, label: null, works: [],
  html: '', continued: false, continues: false, question_type: '객관식', stem_html: '<p>알맞은 것은?</p>', choices: ['가', '나', '다', '라', '마'],
  answer: null, has_figure: false, figures: [], area_path: ['문학'], unit_path: [], grammar_paths: [], essay_section: false,
};
const p = (o: Record<string, unknown>) => ({ ...q, kind: 'passage', ref: 'P1', number: null, label: '', stem_html: '', choices: [], passage_ref: null, box: null, ...o });
const A = { column: 1, top: 0.1, bottom: 0.25, page: 2 };
const B = { column: 1, top: 0.55, bottom: 0.75, page: 2 };
const TWO_FIGS = '<p>두 그림을 비교하시오.</p><figure data-figure="1"></figure><figure data-figure="2"></figure>';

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
const count = (text: string, part: string) => text.split(part).length - 1;

describe('코덱스 20R 재현', () => {
  it('다음 쪽의 후렴이 앞 쪽 가운데에도 있으면 둘 다 남는다(refrain survives)', () => {
    const draft = assemble([b([1, 2, 3], [
      p({ page: 1, html: '<p>바람이 분다.</p><p>잎이 진다.</p><p>새가 운다.</p>', continues: true }),
      p({ ref: 'P2', page: 2, html: '<p>바람이 분다.</p>', continued: true }), q,
    ])]);
    expect(blockingWarnings(draft.warnings)).toEqual([]);
    expect(count(draft.passages[0].html, '바람이 분다.')).toBe(2);
    expect(parseDraft(draft, SAMPLE_IDENTITY).ok).toBe(true);
  });

  it('다음 쪽 첫머리가 앞 쪽 마지막 줄을 되풀이하면 막는다(boundary repeat) — 잘라 내지 않는다', () => {
    const draft = assemble([b([1, 2, 3], [
      p({ page: 1, html: '<p>잎이 진다. 바람이 분다.</p>', continues: true }),
      p({ ref: 'P2', page: 2, html: '<p>바람이 분다. 새가 운다.</p>', continued: true }), q,
    ])]);
    expect(blockingWarnings(draft.warnings).map((w) => w.code)).toContain('passage_boundary_repeat');
    expect(count(draft.passages[0].html, '바람이 분다.')).toBe(2);
  });

  it('주인이 시의 줄바꿈을 잃으면 막는다(verse break lost)', () => {
    expect(blockCodes([
      b([1, 2], [p({ page: 2, html: '<p>먼 길을 홀로 갔다</p>' }), q]),
      b([2, 3], [p({ page: 2, html: '<p>먼 길을<br>홀로 갔다</p>' }), q]),
    ])).toContain('reading_conflict');
  });

  it('두 묶음이 같은 줄바꿈으로 읽은 시는 막지 않는다', () => {
    const poem = '<p>먼 길을<br>홀로 갔다</p><p>다시<br>돌아왔다</p>';
    const draft = assemble([b([1, 2], [p({ page: 2, html: poem }), q]), b([2, 3], [p({ page: 2, html: poem }), q])]);
    expect(blockingWarnings(draft.warnings)).toEqual([]);
    expect(draft.passages[0].html).toBe(poem);
  });

  it('같은 본문에 그림 두 개를 반대 차례로 짝지은 읽기는 막는다(figure swap)', () => {
    const fig = (figures: unknown[]) => ({ ...q, passage_ref: null, stem_html: TWO_FIGS, has_figure: true, figures });
    expect(blockCodes([b([1, 2], [fig([A, B])]), b([2, 3], [fig([B, A])])])).toContain('reading_conflict');
    const same = assemble([b([1, 2], [fig([A, B])]), b([2, 3], [fig([{ ...A, top: 0.11 }, { ...B, top: 0.56 }])])]);
    expect(blockingWarnings(same.warnings)).toEqual([]);
    expect(same.problems[0].figures).toHaveLength(2);
  });

  it('교정이 그림 자리를 맞바꾸면 적용하지 않고 견줘 보라고 알린다(proof figure swap)', () => {
    const fig = { ...q, passage_ref: null, stem_html: TWO_FIGS, has_figure: true, figures: [A, B] };
    const draft = assemble([b([1, 2], [fig])], proofOf([
      { target: 'Q1', field: 'html', choice: null, find: '<figure data-figure="1">', replace: '<figure data-figure="2">' },
      { target: 'Q1', field: 'html', choice: null, find: '<figure data-figure="2">', replace: '<figure data-figure="1">' },
    ]));
    expect(draft.problems[0].html).toBe(TWO_FIGS);
    expect(draft.warnings.find((w) => w.code === 'proof_removal_skipped')?.level).toBe('warn');
  });

  it('교정 둘이 합쳐 글을 지우면 적용하지 않는다(combined deletion) — 작은 오타 고침 여럿은 적용한다', () => {
    const stem = '<p>갑과 을 모두의 발언을 고려하시오.</p>';
    const one = { ...q, passage_ref: null, stem_html: stem };
    const cut = assemble([b([1, 2], [one])], proofOf([
      { target: 'Q1', field: 'html', choice: null, find: '갑과 ', replace: '' },
      { target: 'Q1', field: 'html', choice: null, find: ' 모두', replace: '' },
    ]));
    expect(cut.problems[0].html).toBe(stem);
    expect(cut.warnings.find((w) => w.code === 'proof_removal_skipped')?.level).toBe('warn');
    const typo = assemble([b([1, 2], [{ ...one, stem_html: '<p>갑과 을 모두의 발언을 고러하시오. 둘째 문다 기준.</p>' }])], proofOf([
      { target: 'Q1', field: 'html', choice: null, find: '고러', replace: '고려' },
      { target: 'Q1', field: 'html', choice: null, find: '문다', replace: '문단' },
    ]));
    expect(typo.problems[0].html).toBe('<p>갑과 을 모두의 발언을 고려하시오. 둘째 문단 기준.</p>');
    expect(typo.warnings.map((w) => w.code)).not.toContain('proof_removal_skipped');
    expect(blockingWarnings(typo.warnings)).toEqual([]);
  });
});
