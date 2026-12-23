import { describe, expect, it } from 'vitest';
import type { OcrItem } from '@/lib/problem-ocr/schema';
import { completenessWarnings, droppedWarnings, slotWarnings, summarizeSlots, type SlotSummary } from './completeness';
import type { GateBatch } from './figure-need';
import { emptyEvidence, type BatchEvidence, type SlotEvidence } from './completeness-scan';
import { sampleDraft } from './test-fixtures';

const QID = '00000000-0000-4000-8000-000000000003';
const ocr = (ref: string, over: Partial<OcrItem> = {}): OcrItem => ({
  kind: 'problem', ref, page: 1, box: null, passage_ref: null, number: 1, label: null, works: [], html: '', continued: false, continues: false,
  question_type: '객관식', stem_html: '<p>물음</p>', choices: [], answer: null, has_figure: false, figures: [],
  area_path: [], unit_path: [], grammar_paths: [], ...over,
});
const gate = (items: OcrItem[], rawItems = items.length): GateBatch => ({
  draft: { items, warnings: [] }, evidence: { ...emptyEvidence([1]), rawItems },
});
const ids = (pairs: Array<[string, string]>) => new Map(pairs);

const slot = (over: Partial<SlotEvidence> = {}): SlotEvidence => ({
  slot: '1', label: '1번', page: 1, choiceCount: 5, filledChoices: 5, choiceCut: false, ...over,
});
const evidence = (over: Partial<BatchEvidence> = {}): BatchEvidence => ({ ...emptyEvidence([1]), ...over });
const summary = (over: Partial<SlotSummary> = {}): SlotSummary => ({ label: '1번', page: 1, choiceCount: 5, filledChoices: 5, choiceCut: false, ...over });
const codes = (list: { code: string; level: string }[]) => list.map((w) => [w.code, w.level]);

describe('completeness', () => {
  it('자리마다 묶음들의 근거를 합친다 — 칸 수는 최댓값, 잘림은 하나라도', () => {
    const got = summarizeSlots([
      evidence({ problems: [slot({ choiceCount: 4, filledChoices: 4 })] }),
      evidence({ problems: [slot({ choiceCount: 5, filledChoices: 4, choiceCut: true }), slot({ slot: '2', label: '2번' })] }),
    ]);
    expect(got.get('1')).toEqual(summary({ choiceCount: 5, filledChoices: 4, choiceCut: true }));
    expect([...got.keys()]).toEqual(['1', '2']);
  });

  it('읽은 자리가 초안에 없으면 막는다', () => {
    expect(codes(slotWarnings(summary(), undefined))).toEqual([['problem_lost', 'block']]);
  });

  it('선지를 읽었는데 객관식이 아니면 · 칸이 줄었으면 · 잘렸으면 막는다', () => {
    const q = sampleDraft().problems[0];
    expect(slotWarnings(summary(), q)).toEqual([]);
    expect(codes(slotWarnings(summary(), { ...q, type: '주관식', choices: [] }))).toEqual([['type_choices_conflict', 'block']]);
    // 칸 하나라도 글자가 있거나, 빈 칸이라도 둘 이상이면 막는다(코덱스 16R)
    expect(codes(slotWarnings(summary({ choiceCount: 5, filledChoices: 1 }), { ...q, type: '주관식', choices: [] }))).toEqual([['type_choices_conflict', 'block']]);
    expect(codes(slotWarnings(summary({ choiceCount: 2, filledChoices: 0 }), { ...q, type: '주관식', choices: [] }))).toEqual([['type_choices_conflict', 'block']]);
    // 빈 칸 하나라도 막는다(코덱스 21R), 선지 칸이 없으면 안 막는다
    expect(codes(slotWarnings(summary({ choiceCount: 1, filledChoices: 0 }), { ...q, type: '주관식', choices: [] }))).toEqual([['type_choices_conflict', 'block']]);
    expect(slotWarnings(summary({ choiceCount: 0, filledChoices: 0 }), { ...q, type: '주관식', choices: [] })).toEqual([]);
    expect(codes(slotWarnings(summary(), { ...q, choices: ['가', '나', '다', '라'] }))).toEqual([['choice_count_lost', 'block']]);
    expect(codes(slotWarnings(summary({ choiceCount: 4 }), { ...q, choices: ['가', '나', '다', '라'] }))).toEqual([]);
    expect(codes(slotWarnings(summary({ choiceCut: true }), q))).toEqual([['choice_cut', 'block']]);
  });

  it('파서가 원문 항목을 버린 묶음마다 하나씩 막는다', () => {
    expect(droppedWarnings([gate([ocr('Q1')], 1)])).toEqual([]);
    const got = droppedWarnings([gate([ocr('Q1')], 3), gate([], 0)]);
    expect(codes(got)).toEqual([['item_dropped', 'block']]);
    expect(got[0].message).toContain('2개');
  });

  it('빠진 것이 없으면 아무 경고도 없다 — 있으면 모아 돌려준다', () => {
    const draft = sampleDraft();
    const clean = { ...gate([ocr('Q1', { figure_need: [1] })]), evidence: { ...evidence({ problems: [slot()] }), rawItems: 1 } };
    expect(completenessWarnings([clean], [ids([['Q1', QID]])], draft)).toEqual([]);
    const bad = { ...gate([ocr('Q1')], 2), evidence: { ...evidence({ problems: [slot(), slot({ slot: '서술형 1', label: '서술형 1번' })] }), rawItems: 2 } };
    expect(codes(completenessWarnings([bad], [ids([['Q1', QID]])], draft))).toEqual([['problem_lost', 'block'], ['item_dropped', 'block']]);
  });
});
