import { describe, expect, it } from 'vitest';
import type { OcrItem } from '@/lib/problem-ocr/schema';
import { emptyEvidence } from './completeness-scan';
import type { GateBatch } from './figure-need';
import { flaggedItemWarnings, unseenItemWarnings } from './item-flags';

const item = (o: Partial<OcrItem>): OcrItem => ({ kind: 'problem', ref: 'Q1', page: 1, number: 1, ...o } as OcrItem);
const batch = (items: OcrItem[], evidence = emptyEvidence([1, 2])): GateBatch => ({ draft: { items, warnings: [] }, evidence });

const REFS = new Map([['Q1', 'q-1']]);

describe('item-flags — 코덱스 22R', () => {
  it('표시마다 알리고, 같은 표시·쪽·자리는 하나로', () => {
    const flagged = item({ content_changed: true, figure_misplaced: true });
    const out = flaggedItemWarnings([batch([flagged]), batch([flagged])], [REFS, REFS]);
    expect(out.map((w) => [w.code, w.level])).toEqual([['content_changed', 'warn'], ['figure_misplaced', 'warn']]);
    expect(out[0].target).toMatchObject({ kind: 'problem', id: 'q-1', page: 1 });
    // 합친 카드를 못 찾으면 쪽을 가리키고 이름을 앞에 적는다
    const loose = flaggedItemWarnings([batch([flagged])], [new Map()]);
    expect(loose[0].target?.id).toBeUndefined();
    expect(loose[0].message.startsWith('1번 문항 — ')).toBe(true);
    expect(flaggedItemWarnings([batch([item({})])], [REFS])).toEqual([]);
  });

  it('잘린 읽기·안 본 쪽 그림은 어느 묶음이든 알린다(코덱스 24R)', () => {
    const out = flaggedItemWarnings([batch([item({ truncated: true, figure_unseen: [3] })])], [REFS]);
    expect(out.map((w) => w.code)).toEqual(['body_cut', 'figure_page_unseen']);
  });

  it('앞뒤 쪽으로 이어진다고 읽힌 문항은 알린다', () => {
    expect(flaggedItemWarnings([batch([item({ continued: true })])], [REFS]).map((w) => w.code)).toEqual(['problem_head_missing']);
    expect(flaggedItemWarnings([batch([item({ continues: true })])], [REFS]).map((w) => w.code)).toEqual(['problem_open']);
    expect(flaggedItemWarnings([batch([item({ kind: 'passage', continues: true })])], [REFS])).toEqual([]);
  });

  it('종류가 버리는 칸이라도 글이 아닌 칸(이름표·이어짐)이면 알리지 않는다', () => {
    const codes = (f: string[]) => flaggedItemWarnings([batch([item({ field_discarded: f })])], [REFS]).map((w) => w.code);
    expect(codes(['label', 'continued'])).toEqual([]);
    expect(codes(['label', 'html'])).toEqual(['field_discarded']);
  });

  it('안 본 쪽 항목은 다른 묶음이 그 자리를 읽어도 늘 알린다(코덱스 24R)', () => {
    const unseen = { ...emptyEvidence([1, 2]), unseen: [{ slot: '2', label: '2번' }, { slot: null, label: '4쪽 지문' }] };
    const reader = { ...emptyEvidence([3, 4]), problems: [{ slot: '2', label: '2번', choiceCount: 5, filledChoices: 5, choiceCut: false }] };
    expect(unseenItemWarnings([batch([], unseen)]).map((w) => [w.code, w.level])).toEqual([['item_page_unseen', 'warn'], ['item_page_unseen', 'warn']]);
    expect(unseenItemWarnings([batch([], unseen), batch([], reader as typeof unseen)])).toHaveLength(2);
    expect(unseenItemWarnings([batch([], unseen), batch([], unseen)])).toHaveLength(2);
    expect(unseenItemWarnings([batch([], reader as typeof unseen)])).toEqual([]);
  });
});
