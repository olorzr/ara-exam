import { describe, expect, it } from 'vitest';
import type { OcrItem } from '@/lib/problem-ocr/schema';
import { emptyEvidence } from './completeness-scan';
import type { GateBatch } from './figure-need';
import { flaggedItemWarnings, unseenItemWarnings } from './item-flags';

const item = (o: Partial<OcrItem>): OcrItem => ({ kind: 'problem', ref: 'Q1', page: 1, number: 1, ...o } as OcrItem);
const batch = (items: OcrItem[], evidence = emptyEvidence([1, 2])): GateBatch => ({ draft: { items, warnings: [] }, evidence });

describe('item-flags — 코덱스 22R', () => {
  it('표시마다 막고, 같은 표시·쪽·자리는 하나로', () => {
    const flagged = item({ content_changed: true, figure_misplaced: true });
    const out = flaggedItemWarnings([batch([flagged]), batch([flagged])]);
    expect(out.map((w) => [w.code, w.level])).toEqual([['content_changed', 'block'], ['figure_misplaced', 'block']]);
    expect(flaggedItemWarnings([batch([item({})])])).toEqual([]);
  });

  it('잘린 읽기·안 본 쪽 그림은 어느 묶음이든 막는다(코덱스 24R)', () => {
    const out = flaggedItemWarnings([batch([item({ truncated: true, figure_unseen: [3] })])]);
    expect(out.map((w) => w.code)).toEqual(['body_cut', 'figure_page_unseen']);
  });

  it('안 본 쪽 항목은 다른 묶음이 그 자리를 읽어도 늘 막는다(코덱스 24R)', () => {
    const unseen = { ...emptyEvidence([1, 2]), unseen: [{ slot: '2', label: '2번' }, { slot: null, label: '4쪽 지문' }] };
    const reader = { ...emptyEvidence([3, 4]), problems: [{ slot: '2', label: '2번', choiceCount: 5, filledChoices: 5, choiceCut: false }] };
    expect(unseenItemWarnings([batch([], unseen)]).map((w) => [w.code, w.level])).toEqual([['item_page_unseen', 'block'], ['item_page_unseen', 'block']]);
    expect(unseenItemWarnings([batch([], unseen), batch([], reader as typeof unseen)])).toHaveLength(2);
    expect(unseenItemWarnings([batch([], unseen), batch([], unseen)])).toHaveLength(2);
    expect(unseenItemWarnings([batch([], reader as typeof unseen)])).toEqual([]);
  });
});
