import { describe, expect, it, vi } from 'vitest';
import { CAPACITY_SAFETY_PX } from '@/lib/print/constants';
import * as engine from '@/lib/print/paginate';
import type { PartMeasure } from './part-measure';
import { planSplitRound } from './part-split-plan';
import { mayAllFit, ROUND_SETTLE_BUDGET } from './part-split-search';

vi.mock('@/lib/print/paginate', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/print/paginate')>();
  return { ...real, paginate: vi.fn(real.paginate) };
});

/**
 * 실제 배치 탐색의 비용 — 긴 묶음 문항이 여럿이어도 엔진 호출이 라운드 상한 안이다(코덱스 마지막 라운드 8).
 */

/** 48px 간격 후보 30개 뒤에 자를 수 없는 1,200px 덩어리 — 어느 단보다도 높아 끝까지 놓일 수 없다 */
const stuck = (): PartMeasure => {
  const prefixHeights = Array.from({ length: 30 }, (_, i) => 48 * (i + 1));
  return {
    prefixHeights, totalHeight: prefixHeights[29] + 1200, topChrome: 0, bottomChrome: 0, lineHeight: 0,
    continuationTop: prefixHeights.map(() => 6), minChunkPx: 0, grouped: true,
  };
};

describe('실제 배치 탐색 — 비용', () => {
  it('자를 수 없는 덩어리가 어느 단보다도 높으면 놓일 수 없다고 본다', () => {
    const input = { blockHeights: [], columns: 2 as const, firstPageBodyHeight: 800, laterPageBodyHeight: 950 };
    expect(mayAllFit(input, stuck(), { from: -1, to: Number.POSITIVE_INFINITY })).toBe(false);
    expect(mayAllFit(input, { ...stuck(), totalHeight: 48 * 30 + 900 }, { from: -1, to: Number.POSITIVE_INFINITY })).toBe(true);
    // 덩어리만 재면 윗여백 20 이 붙어 987 이지만, 그 앞에서 안 자르면 첫 조각 981 로 든다(마지막 라운드 4 의 문항)
    const late: PartMeasure = { ...stuck(), prefixHeights: [14, 981, 1018], continuationTop: [20, 6, 6], totalHeight: 1926 };
    const roomy = { ...input, firstPageBodyHeight: 784 + CAPACITY_SAFETY_PX, laterPageBodyHeight: 981 + CAPACITY_SAFETY_PX };
    expect(mayAllFit(roomy, late, { from: -1, to: Number.POSITIVE_INFINITY })).toBe(true);
  });

  it('그런 묶음 문항 100개 — 엔진 호출이 라운드 상한 + 자른 수만큼 안이다', () => {
    const count = 100;
    const input = {
      blockHeights: Array.from({ length: count }, () => stuck().totalHeight),
      columns: 2 as const,
      firstPageBodyHeight: 800 + CAPACITY_SAFETY_PX,
      laterPageBodyHeight: 950 + CAPACITY_SAFETY_PX,
      splittable: Array.from({ length: count }, () => true),
    };
    const calls = vi.mocked(engine.paginate);
    calls.mockClear();
    const cuts = planSplitRound(input, () => stuck());
    expect(cuts.size).toBe(count);
    const made = [...cuts.values()].reduce((sum, list) => sum + list.length, 0);
    // 자를 때마다 요청을 다시 받고(1) 앞 조각이 놓이는 자리를 고르며 후보를 넣어 본다(최대 30)
    expect(calls.mock.calls.length).toBeLessThanOrEqual(ROUND_SETTLE_BUDGET + made * 32);
  });
});
