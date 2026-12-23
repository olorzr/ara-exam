import { describe, expect, it } from 'vitest';
import type { OcrItem } from '@/lib/problem-ocr/schema';
import { figuresCovered, figuresInOrder, hasDuplicateFigure, ownerBatch, slotSpan } from './owner-readings';

const A = { page: 1, box: { column: 1 as const, top: 0.1, bottom: 0.3 } };
const A2 = { page: 1, box: { column: 1 as const, top: 0.12, bottom: 0.31 } };
const B = { page: 1, box: { column: 1 as const, top: 0.5, bottom: 0.7 } };
const C = { page: 2, box: A.box };

describe('owner-readings', () => {
  it('걸친 쪽 — 모든 묶음의 쪽·그림 쪽·그림 자리 쪽', () => {
    const it1 = { ref: 'Q1', page: 3, figures: [{ ...A.box, page: 4 }], figure_need: [3] } as unknown as OcrItem;
    const it2 = { ref: 'Q1', page: 3, figures: [] } as unknown as OcrItem;
    const batches = [{ pages: [1, 2, 3], draft: { items: [it2], warnings: [] } }, { pages: [3, 4, 5], draft: { items: [it1], warnings: [] } }];
    const ids = [new Map([['Q1', 'q']]), new Map([['Q1', 'q']])];
    expect(slotSpan('q', batches, ids)).toEqual([3, 4]);
    expect(slotSpan('x', batches, ids)).toBeNull();
    expect(ownerBatch([3, 4], batches, () => true)).toBe(1);
    expect(ownerBatch([3, 3], batches, () => true)).toBe(0);
    expect(ownerBatch([3, 3], batches, (i) => i === 1)).toBe(1);
    expect(ownerBatch([2, 4], batches, () => true)).toBe(-1);
  });

  it('그림 — 다른 읽기의 그림이 자리 차례 그대로 주인 그림에 있다(코덱스 20R)', () => {
    expect(figuresCovered([A, B], [A2])).toBe(true);
    expect(figuresCovered([A, B], [A2, A, B])).toBe(true);
    expect(figuresCovered([A, B], [B, A2])).toBe(false);
    expect(figuresCovered([A, B], [B, A2, A])).toBe(false);
    expect(figuresCovered([A], [A, B])).toBe(false);
    expect(figuresCovered([A, A2], [A, B])).toBe(false);
    expect(figuresCovered([A], [C])).toBe(false);
    expect(figuresCovered([], [])).toBe(true);
  });

  it('그림을 자리표시자 차례로 — 자리표시자 없는 그림은 맨 뒤', () => {
    expect(figuresInOrder('<figure data-figure="2"></figure><figure data-figure="1"></figure>', [A, B])).toEqual([B, A]);
    expect(figuresInOrder('<figure data-figure="2"></figure>', [A, B, C])).toEqual([B, A, C]);
    expect(figuresInOrder('<figure data-figure="9"></figure>', [A])).toEqual([A]);
  });

  it('한 읽기 안의 같은 자리 그림 둘', () => {
    expect(hasDuplicateFigure([A, A2])).toBe(true);
    expect(hasDuplicateFigure([A, B, C])).toBe(false);
  });
});
