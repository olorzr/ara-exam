import { describe, expect, it } from 'vitest';
import { assembleDraft } from './assemble';
import { blockingWarnings } from './draft-edits';
import { parseDraft } from './draft-schema';
import type { ProofEdit, ProofResult } from './proof';
import { SAMPLE_IDENTITY } from './test-fixtures';
import { parseBatchOutput, type ParsedBatch } from './transcribe';

// 코덱스 19R 하네스가 '넣을 수 있음' 으로 낸 갈래들 — 실제 묶음 응답 → 초안까지 돌려 막히는지, 평범한 입력은 안 막히는지 본다
const PAGES = [1, 2, 3, 4, 5].map((n) => ({ n, width: 1000, height: 1400 }));
const q = {
  kind: 'problem', ref: 'Q1', page: 2, box: { column: 1, top: 0.1, bottom: 0.3 }, passage_ref: 'P1', number: 1, label: null, works: [],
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
const proofOf = (edits: ProofEdit[]): ProofResult => ({ edits, marks: new Map(), notes: [] });
const assemble = (batches: ParsedBatch[], proof: ProofResult | null = null) =>
  assembleDraft({ identity: SAMPLE_IDENTITY, subject: null, textbook: null, pages: PAGES, batches, proof, newId }).draft;
const blockCodes = (batches: ParsedBatch[], proof: ProofResult | null = null) =>
  blockingWarnings(assemble(batches, proof).warnings).map((w) => w.code);

const TABLE = '<table><tr><th>시간</th><th>거리</th></tr><tr><td>1</td><td>10</td></tr><tr><td>2</td><td>20</td></tr></table>';
const FLAT = '<p>자료를 보고 답하시오.</p><table><tr><td>시간</td><td>거리</td></tr><tr><td>측정값</td><td>5</td></tr></table>';
const SPANS = FLAT.replace('<td>시간', '<td rowspan="2">시간');

describe('코덱스 19R 재현', () => {
  it('한 묶음 안 이어 붙이기가 밑줄만 다른 조각을 버리면 막는다(discarded marked continuation)', () => {
    expect(blockCodes([b([1, 2, 3], [
      p({ page: 1, html: '<p>자료를 확인하시오. ㄱ 와 ㄴ 을 비교하시오.</p>', continues: true }),
      p({ ref: 'P2', page: 2, html: '<p><u>ㄱ</u> 와 ㄴ 을 비교하시오.</p>', continued: true }), q,
    ])])).toContain('passage_boundary_repeat'); // 20R: 버리지 않고 이어 붙인 뒤 쪽 경계 되풀이로 막는다
  });

  it('한 묶음 안 이어 붙이기가 표 조각을 문단 글과 같다고 버리면 막는다(same-batch table fragment flattened)', () => {
    expect(blockCodes([b([1, 2, 3], [
      p({ page: 1, html: '<p>시간 거리 1 10 2 20</p>', continues: true }), p({ ref: 'P2', page: 2, html: TABLE, continued: true }), q,
    ])])).toContain('passage_boundary_repeat');
  });

  it('이어지는 글의 앞부분이 겹쳐 같은 문장이 두 번 들면 막는다(partial duplicate same batch)', () => {
    expect(blockCodes([b([1, 2, 3], [
      p({ page: 1, html: '<p>자료를 확인하시오.</p><p>이 문장은 다음 쪽에서도 다시 읽힙니다.</p>', continues: true }),
      p({ ref: 'P2', page: 2, html: '<p>이 문장은 다음 쪽에서도 다시 읽힙니다.</p><p>다음에 오는 새로운 조건입니다.</p>', continued: true }), q,
    ])])).toContain('passage_boundary_repeat');
  });

  it('합친 칸(rowspan)을 읽은 묶음과 평평한 표를 읽은 주인은 같지 않다(lost rowspan)', () => {
    expect(blockCodes([b([1, 2, 3], [p({ html: FLAT }), q]), b([2, 3, 4], [p({ html: SPANS }), q])])).toContain('reading_conflict');
  });

  it('다음 쪽으로 이어진다는데 이어지는 글이 어디에도 없으면 막는다(open passage)', () => {
    expect(blockCodes([b([1, 2, 3], [p({ page: 2, html: '<p>자료를 확인하시오.</p>', continues: true }), q])])).toContain('passage_open');
  });

  it('교정이 조건절을 지우거나 선지 밑줄을 걷으면 적용하지 않고 견줘 보라고 알린다', () => {
    const stem = '<p>알맞은 것은? (단, 둘째 문단 기준)</p>';
    const draft = assemble([b([1, 2, 3], [p({ html: '<p>자료를 확인하시오.</p>' }), { ...q, stem_html: stem, choices: ['<u>ㄱ</u>', '나', '다', '라', '마'] }])],
      proofOf([{ target: 'Q1', field: 'html', choice: null, find: ' (단, 둘째 문단 기준)', replace: '' },
        { target: 'Q1', field: 'choice', choice: 1, find: '<u>ㄱ</u>', replace: 'ㄱ' }]));
    expect(draft.problems[0].html).toBe(stem);
    expect(draft.problems[0].choices[0]).toBe('<u>ㄱ</u>');
    expect(draft.warnings.find((w) => w.code === 'proof_removal_skipped')?.level).toBe('warn');
  });

  it('교정의 뒤 고침이 앞 고침이 만든 글을 다시 고치지 않는다(proof retargets overlapping edit)', () => {
    const draft = assemble([b([1, 2, 3], [p({ html: '<p>자료를 확인하시오.</p>' }), { ...q, stem_html: '<p>ㄱ은 A이고 ㄴ은 B이다.</p>' }])], proofOf([
      { target: 'Q1', field: 'html', choice: null, find: 'ㄱ은 A이고 ㄴ은 B이다.', replace: 'ㄱ은 B이고 ㄴ은 C이다.' },
      { target: 'Q1', field: 'html', choice: null, find: 'B', replace: 'C' },
    ]));
    expect(draft.problems[0].html).toBe('<p>ㄱ은 A이고 ㄴ은 B이다.</p>');
    expect(draft.warnings.map((w) => w.code)).toContain('proof_skipped');
  });

  it('평범한 입력은 막지 않는다 — 한 묶음 안 이어짐(밑줄·표 그대로)·같은 합친 칸·지우지 않는 교정', () => {
    const batches = [
      b([1, 2, 3], [p({ page: 1, html: '<p>자료를 확인하시오. <u>ㄱ</u>과 ㄴ을 비교하시오.</p>', continues: true }),
        p({ ref: 'P2', page: 2, html: TABLE, continued: true }), q, p({ ref: 'P3', page: 3, label: '[2]', html: SPANS }),
        { ...q, ref: 'Q2', number: 2, page: 3, passage_ref: 'P3', stem_html: '<p>알맞은 거슨?</p>' }]),
      b([3, 4, 5], [p({ ref: 'P3', page: 3, label: '[2]', html: SPANS }), { ...q, ref: 'Q2', number: 2, page: 3, passage_ref: 'P3', stem_html: '<p>알맞은 거슨?</p>' }]),
    ];
    const draft = assemble(batches, proofOf([{ target: 'Q2', field: 'html', choice: null, find: '거슨', replace: '것은' }]));
    expect(blockingWarnings(draft.warnings)).toEqual([]);
    expect(draft.passages).toHaveLength(2);
    expect(draft.passages[0].html).toContain('<u>ㄱ</u>');
    expect(draft.passages[0].html).toContain('<th>');
    expect(draft.problems[1].html).toBe('<p>알맞은 것은?</p>');
    expect(parseDraft(draft, SAMPLE_IDENTITY).ok).toBe(true);
  });
});
