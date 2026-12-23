import { describe, expect, it } from 'vitest';
import { emptyEvidence, scanBatchEvidence, slotEvidence } from './completeness-scan';

function item(over: Record<string, unknown>): Record<string, unknown> {
  return {
    kind: 'problem', ref: 'Q1', page: 1, number: 1, question_type: '객관식', html: '', stem_html: '<p>물음</p>',
    choices: ['가', '나', '다', '라', '마'], has_figure: false, figures: [], ...over,
  };
}

const scan = (items: unknown[], pages = [1, 2]) => scanBatchEvidence(JSON.stringify({ items }), pages);

describe('completeness-scan', () => {
  it('번호를 읽은 문항마다 선지 칸(빈 칸 포함)·글자 있는 칸·잘림을 센다', () => {
    const e = scan([item({ choices: ['가', '나', '다', '라', ''] }), item({ ref: 'Q2', number: 2, choices: ['x'.repeat(601), '나'] })]);
    expect(e.problems.map((p) => [p.slot, p.choiceCount, p.filledChoices, p.choiceCut])).toEqual([['1', 5, 4, false], ['2', 2, 2, true]]);
  });

  it('서술형 구역은 따로 센다 — 번호 없음·범위 밖은 자리가 없다', () => {
    expect(slotEvidence(item({ essay_section: true, question_type: '주관식' }), 1)).toMatchObject({ slot: '서술형 1', label: '서술형 1번' });
    expect(slotEvidence(item({ question_type: '서술형' }), 1)?.slot).toBe('서술형 1');
    expect(slotEvidence(item({ question_type: '이상함' }), 1)?.slot).toBe('1');
    expect(slotEvidence(item({ number: null }), 1)).toBeNull();
    expect(slotEvidence(item({ number: 0 }), 1)).toBeNull();
  });

  it('보낸 쪽의 지문·문항 항목 수 — 글자까지 같은 항목은 하나로, 모르는 종류는 세지 않는다(코덱스 16R)', () => {
    const passage = item({ kind: 'passage', ref: 'P1', number: null, choices: [] });
    const e = scan([item({ ref: '' }), passage, passage, { ...passage, page: 2 }, item({ ref: 'Q1', number: 2 }), { kind: 'note' }]);
    expect(e.rawItems).toBe(4);
    expect(e.problems.map((p) => p.slot)).toEqual(['1', '2']);
    const many = scan(Array.from({ length: 61 }, (_, i) => item({ ref: `Q${i}`, number: i + 1 })), [1]);
    expect(many.rawItems).toBe(61);
    expect(many.problems).toHaveLength(61);
  });

  it('보내지 않은 쪽의 항목은 세지 않고 안 본 항목으로 적는다 — 깨진 응답은 세지 않는다(코덱스 22R)', () => {
    expect(scan([item({ page: 7 })])).toEqual({ ...emptyEvidence([1, 2]), unseen: [{ slot: '1', label: '1번' }] });
    expect(scan([item({ kind: 'passage', page: null, number: null })]).unseen).toEqual([{ slot: null, label: '쪽을 모르는 지문' }]);
    expect(scanBatchEvidence('nope', [1])).toEqual(emptyEvidence([1]));
    expect(scanBatchEvidence('{"items":3}', [1]).problems).toHaveLength(0);
  });
});
