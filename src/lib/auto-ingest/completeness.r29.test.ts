import { describe, expect, it } from 'vitest';
import { assembleDraft } from './assemble';
import { spotWarnings } from './test-spots';
import type { ProofEdit, ProofResult } from './proof';
import { SAMPLE_IDENTITY } from './test-fixtures';
import { parseBatchOutput, type ParsedBatch } from './transcribe';

// 코덱스 29R 재현 — 묶음 응답 → 초안까지 돌려 막히는지, 평범한 입력은 안 막히는지 본다
const PAGES = [1, 2, 3, 4, 5].map((n) => ({ n, width: 1000, height: 1400 }));
const FIG = { column: 1, top: 0.1, bottom: 0.25, page: 3 };
const q = {
  kind: 'problem', ref: 'Q1', page: 3, box: { column: 1, top: 0.4, bottom: 0.6 }, passage_ref: 'P1', number: 1, label: null, works: [],
  html: '', continued: false, continues: false, question_type: '객관식', stem_html: '<p>알맞은 것은?</p>', choices: ['가', '나', '다', '라', '마'],
  answer: null, has_figure: false, figures: [], area_path: ['문학'], unit_path: [], grammar_paths: [], essay_section: false,
};
const p = (o: Record<string, unknown>) => ({ ...q, kind: 'passage', ref: 'P1', number: null, label: '', stem_html: '', choices: [], passage_ref: null, box: null, ...o });
const alone = (o: Record<string, unknown>) => ({ ...q, passage_ref: null, ...o });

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
const spotCodes = (batches: ParsedBatch[], proof: ProofResult | null = null) =>
  spotWarnings(assemble(batches, proof).warnings).map((w) => w.code);

describe('코덱스 29R 재현 — 낱말 경계', () => {
  it('두 묶음이 띄어쓰기만 다르게 읽은 머리글 없는 지문은 하나로 합쳐지고 알리지 않는다(표기 차이)', () => {
    const one = p({ html: '<p>아버지가방에 들어가신다.</p>' });
    const two = p({ html: '<p>아버지가 방에 들어가신다.</p>' });
    const linked = assemble([b([1, 2, 3], [one, q]), b([3, 4, 5], [two, q])]);
    expect(linked.passages).toHaveLength(1);
    expect(spotWarnings(linked.warnings)).toEqual([]);
    const loose = assemble([b([1, 2, 3], [one, alone({})]), b([3, 4, 5], [two, alone({})])]);
    expect(loose.passages).toHaveLength(1);
  });

  it('보통 경우 — 두 묶음이 같은 띄어쓰기로 읽으면(띄어쓰기 수·줄바꿈만 다름) 알리지 않는다', () => {
    const one = p({ html: '<p>아버지가 방에 들어가신다.</p>' });
    const two = p({ html: '<p>아버지가  방에\n들어가신다. </p>' });
    expect(spotCodes([b([1, 2, 3], [one, q]), b([3, 4, 5], [two, q])])).toEqual([]);
  });

  it('교정의 띄어쓰기 고침은 적용되고 글 지키기에 걸리지 않는다(교정으로 남는다)', () => {
    const stem = '<p>아버지가방에 들어가신다. 알맞은 것은?</p>';
    const draft = assemble([b([1, 2, 3], [alone({ stem_html: stem })])],
      proofOf([{ target: 'Q1', field: 'html', choice: null, find: '아버지가방에', replace: '아버지가 방에' }]));
    expect(draft.problems[0].html).toBe('<p>아버지가 방에 들어가신다. 알맞은 것은?</p>');
    expect(spotWarnings(draft.warnings)).toEqual([]);
    expect(draft.warnings.map((w) => w.code)).not.toContain('proof_removal_skipped');
  });
});

describe('코덱스 29R 재현 — 빈 문단의 속성', () => {
  it('속성 있는 빈 문단은 속성째 남는다(맨 문단으로 맞추지 않는다)', () => {
    const stem = '<p>알맞은 것은?</p><p style="background-color:yellow">&nbsp;</p>';
    const draft = assemble([b([1, 2, 3], [alone({ stem_html: stem })])]);
    expect(draft.problems[0].html).toContain('background-color');
    expect(spotWarnings(draft.warnings)).toEqual([]);
  });

  it('보통 경우 — 속성 없는 빈 문단(띄어쓰기·<br>)은 맞추고 알리지 않는다', () => {
    const draft = assemble([b([1, 2, 3], [alone({ stem_html: '<p>알맞은 것은?</p><p> </p><p><br></p><p>끝</p>' })])]);
    expect(draft.problems[0].html).toBe('<p>알맞은 것은?</p><p></p><p></p><p>끝</p>');
    expect(spotWarnings(draft.warnings)).toEqual([]);
  });
});

describe('코덱스 29R 재현 — 그림 자리표시자 옮겨 쓰기', () => {
  const table = (fig: string) => `<p>표를 보고 답하시오.</p><table><tr><td>가</td><td>${fig}</td></tr></table>`;
  const withFig = (stem: string) => [b([1, 2, 3], [alone({ stem_html: stem, has_figure: true, figures: [FIG] })])];

  it('속성·글이 든 자리표시자는 맨 자리로 다시 쓰면 글이 밖으로 나간다 — figure_misplaced 로 알린다', () => {
    expect(spotCodes(withFig(table('<figure data-figure="1" style="background-color:yellow">가나다</figure>')))).toContain('figure_misplaced');
  });

  it('보통 경우 — 맨 자리표시자는 알리지 않는다', () => {
    expect(spotCodes(withFig(table('<figure data-figure="1"></figure>')))).toEqual([]);
    expect(spotCodes(withFig('<p>자료 A</p><figure data-figure="1"></figure><p>자료 B</p>'))).toEqual([]);
  });
});

describe('코덱스 29R 재현 — 다른 읽기의 이어짐 표시', () => {
  const page3 = '<p>셋째 쪽의 지문입니다.</p>';

  it('뒤 묶음만 3쪽 지문이 이어진다고 읽었는데 주인(앞 묶음)은 닫혔으면 passage_open 으로 알린다', () => {
    expect(spotCodes([b([1, 2, 3], [p({ html: page3 }), q]), b([3, 4, 5], [p({ html: page3, continues: true }), q])])).toContain('passage_open');
  });

  it('뒤 묶음만 앞 쪽에서 이어진다고 읽었으면 passage_head_missing 으로 알린다', () => {
    expect(spotCodes([b([1, 2, 3], [p({ html: page3 }), q]), b([3, 4, 5], [p({ html: page3, continued: true }), q])]))
      .toContain('passage_head_missing');
  });

  it('보통 경우 — 두 읽기의 이어짐 표시가 같으면 알리지 않는다', () => {
    expect(spotCodes([b([1, 2, 3], [p({ html: page3 }), q]), b([3, 4, 5], [p({ html: page3 }), q])])).toEqual([]);
  });
});
