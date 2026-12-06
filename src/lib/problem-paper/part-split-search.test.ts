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
    // 엔진의 단 용량(몸 높이 − 재기 오차 여유)으로 본다 — 몸 높이 950 에 949 덩어리는 놓일 수 없다(마지막 라운드 10)
    expect(mayAllFit(input, { ...stuck(), totalHeight: 48 * 30 + 943 }, { from: -1, to: Number.POSITIVE_INFINITY })).toBe(false);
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

  it('못 자르는 묶음 문항 100개 뒤에 한 번 자르면 드는 묶음 문항 100개 — 앞 조각 경로도 상한 안이다(마지막 라운드 9)', () => {
    // 첫 후보부터 1,200px — 어느 단에도 앞 조각이 안 든다
    const blocked = (): PartMeasure => {
      const prefixHeights = Array.from({ length: 30 }, (_, i) => 1200 + 48 * i);
      return {
        prefixHeights, totalHeight: prefixHeights[29] + 48, topChrome: 0, bottomChrome: 0, lineHeight: 0,
        continuationTop: prefixHeights.map(() => 6), minChunkPx: 0, grouped: true,
      };
    };
    const once: PartMeasure = {
      prefixHeights: [500], totalHeight: 1000, topChrome: 0, bottomChrome: 0, lineHeight: 0,
      continuationTop: [6], minChunkPx: 0, grouped: true,
    };
    const measures = [...Array.from({ length: 100 }, blocked), ...Array.from({ length: 100 }, () => once)];
    const input = {
      blockHeights: measures.map((m) => m.totalHeight),
      columns: 2 as const,
      firstPageBodyHeight: 800 + CAPACITY_SAFETY_PX,
      laterPageBodyHeight: 950 + CAPACITY_SAFETY_PX,
      splittable: measures.map(() => true),
    };
    const calls = vi.mocked(engine.paginate);
    calls.mockClear();
    const cuts = planSplitRound(input, (index) => measures[index] ?? null);
    const made = [...cuts.values()].reduce((sum, list) => sum + list.length, 0);
    expect(made).toBeGreaterThan(0);
    expect(calls.mock.calls.length).toBeLessThanOrEqual(ROUND_SETTLE_BUDGET + made * 32);
  });

  it('놓일 수 없는 문항이 상한을 다 쓰지 않아 뒤 문항이 되살릴 자리에서 잘린다(마지막 라운드 10)', () => {
    // 끝 덩어리 983px — 단 용량 981 에 안 든다(몸 높이 984 에는 들어 보였다)
    const tight = (): PartMeasure => {
      const prefixHeights = Array.from({ length: 30 }, (_, i) => 48 * (i + 1));
      return {
        prefixHeights, totalHeight: prefixHeights[29] + 977, topChrome: 0, bottomChrome: 0, lineHeight: 0,
        continuationTop: prefixHeights.map(() => 6), minChunkPx: 0, grouped: true,
      };
    };
    const late: PartMeasure = {
      prefixHeights: [14, 981, 1018], totalHeight: 1926, topChrome: 0, bottomChrome: 0, lineHeight: 0,
      continuationTop: [20, 6, 6], minChunkPx: 0, grouped: true,
    };
    const measures: (PartMeasure | null)[] = [tight(), tight(), tight(), tight(), null, late];
    const input = {
      blockHeights: [...measures.slice(0, 4).map((m) => m?.totalHeight ?? 0), 309, 1926],
      columns: 2 as const,
      firstPageBodyHeight: 784 + CAPACITY_SAFETY_PX,
      laterPageBodyHeight: 981 + CAPACITY_SAFETY_PX,
      splittable: [true, true, true, true, false, true],
    };
    const cuts = planSplitRound(input, (index) => measures[index] ?? null);
    // 0(14px, 발문만)에서 자르면 뒤 조각 1932 는 어느 단에도 못 든다 — 981 에서 자른다
    expect(cuts.get(5)?.[0]).toBe(1);
  });

  it('첫 쪽에 못 놓이는 문항의 실패를 다시 쓴다 — 뒤 문항 120개를 자르는 동안 상한을 다 쓰지 않는다(마지막 라운드 11)', () => {
    // 첫 후보 800px · 통째 950px — 뒤 쪽 단(981)에는 통째로 들지만 빈 첫 쪽 단(784)에는 어느 앞 조각도 안 든다
    const wide: PartMeasure = {
      prefixHeights: Array.from({ length: 30 }, (_, i) => 800 + 4 * i), totalHeight: 950, topChrome: 0, bottomChrome: 0,
      lineHeight: 0, continuationTop: Array.from({ length: 30 }, () => 6), minChunkPx: 0, grouped: true,
    };
    const once: PartMeasure = {
      prefixHeights: [500], totalHeight: 1000, topChrome: 0, bottomChrome: 0, lineHeight: 0,
      continuationTop: [6], minChunkPx: 0, grouped: true,
    };
    const late: PartMeasure = {
      prefixHeights: [14, 981, 1018], totalHeight: 1948, topChrome: 0, bottomChrome: 0, lineHeight: 0,
      continuationTop: [20, 6, 6], minChunkPx: 0, grouped: true,
    };
    const measures = [wide, ...Array.from({ length: 120 }, () => once), late];
    const input = {
      blockHeights: measures.map((m) => m.totalHeight),
      columns: 2 as const,
      firstPageBodyHeight: 784 + CAPACITY_SAFETY_PX,
      laterPageBodyHeight: 981 + CAPACITY_SAFETY_PX,
      splittable: measures.map(() => true),
    };
    const cuts = planSplitRound(input, (index) => measures[index] ?? null);
    // 0(14px, 발문만)에서 자르면 뒤 조각이 어느 단에도 못 든다 — 981 에서 자른다
    expect(cuts.get(measures.length - 1)?.[0]).toBe(1);
    expect(cuts.has(0)).toBe(false);
  });

  it('앞 문항들이 라운드 상한을 다 써도 뒤 문항은 제 몫으로 되살릴 자리를 본다(마지막 라운드 12)', () => {
    // 긴 묶음 문항 — 후보 428 + 19i(29개) · 981 · 1956, 끝 여백 22 포함 2,378px
    const long = (): PartMeasure => {
      const prefixHeights = [...Array.from({ length: 29 }, (_, i) => 428 + 19 * i), 981, 1956];
      return {
        prefixHeights, totalHeight: 2378, topChrome: 0, bottomChrome: 0, lineHeight: 0,
        continuationTop: prefixHeights.map(() => 6), minChunkPx: 0, grouped: true,
      };
    };
    const late: PartMeasure = {
      prefixHeights: [14, 981, 1018], totalHeight: 1948, topChrome: 0, bottomChrome: 0, lineHeight: 0,
      continuationTop: [20, 6, 6], minChunkPx: 0, grouped: true,
    };
    const measures: (PartMeasure | null)[] = [null, long(), long(), long(), long(), long(), null, late];
    const input = {
      blockHeights: measures.map((m) => m?.totalHeight ?? 309),
      columns: 2 as const,
      firstPageBodyHeight: 784 + CAPACITY_SAFETY_PX,
      laterPageBodyHeight: 981 + CAPACITY_SAFETY_PX,
      splittable: measures.map((m) => m !== null),
    };
    const cuts = planSplitRound(input, (index) => measures[index] ?? null);
    // 14(발문만)에서 자르면 뒤 조각 1,954px 이 어느 단에도 못 든다 — 981 에서 자른다
    expect(cuts.get(measures.length - 1)?.[0]).toBe(1);
  });

  it('긴 묶음 문항 200개 — 후보마다 문서 전체를 다시 배치하지 않는다(마지막 라운드 13)', () => {
    const long = (): PartMeasure => {
      const prefixHeights = [...Array.from({ length: 29 }, (_, i) => 428 + 19 * i), 981, 1956];
      return {
        prefixHeights, totalHeight: 2378, topChrome: 0, bottomChrome: 0, lineHeight: 0,
        continuationTop: prefixHeights.map(() => 6), minChunkPx: 0, grouped: true,
      };
    };
    const measures = Array.from({ length: 400 }, (_, i) => (i % 2 === 0 ? null : long()));
    const input = {
      blockHeights: measures.map((m) => m?.totalHeight ?? 309),
      columns: 2 as const,
      firstPageBodyHeight: 784 + CAPACITY_SAFETY_PX,
      laterPageBodyHeight: 981 + CAPACITY_SAFETY_PX,
      splittable: measures.map((m) => m !== null),
    };
    const calls = vi.mocked(engine.paginate);
    calls.mockClear();
    planSplitRound(input, (index) => measures[index] ?? null);
    // 엔진이 실제로 훑은 블록 수 — 멈춘 곳(snapshotAt)까지, 이은 곳(resume)부터
    const work = calls.mock.calls.reduce((sum, [args]) => (
      sum + (args.snapshotAt ?? args.blockHeights.length) - (args.resume?.from ?? 0)
    ), 0);
    // 문항 하나만 다시 배치하면 약 131만(라운드마다 한 번씩 문서 전체 + 문항 조각들). 후보마다 문서 전체를 다시 배치하면
    // 약 1천만으로, 이 테스트의 엔진 기록이 메모리를 다 썼다
    expect(work).toBeLessThan(2_000_000);
  });

  it('앞 블록이 많아도 후보마다 넘기는 배열은 그 문항 조각뿐이다(마지막 라운드 15)', () => {
    const long = (): PartMeasure => {
      const prefixHeights = [...Array.from({ length: 29 }, (_, i) => 428 + 19 * i), 981, 1956];
      return {
        prefixHeights, totalHeight: 2378, topChrome: 0, bottomChrome: 0, lineHeight: 0,
        continuationTop: prefixHeights.map(() => 6), minChunkPx: 0, grouped: true,
      };
    };
    /** 문항마다 앞에 `filler` 개의 짧은 블록(합 309px 언저리) */
    const localItems = (filler: number) => {
      const measures = Array.from({ length: 40 }, () => [...Array.from({ length: filler }, () => null), long()]).flat();
      const input = {
        blockHeights: measures.map((m) => m?.totalHeight ?? Math.round(309 / filler)),
        columns: 2 as const,
        firstPageBodyHeight: 784 + CAPACITY_SAFETY_PX,
        laterPageBodyHeight: 981 + CAPACITY_SAFETY_PX,
        splittable: measures.map((m) => m !== null),
      };
      const calls = vi.mocked(engine.paginate);
      calls.mockClear();
      planSplitRound(input, (index) => measures[index] ?? null);
      // 이어 배치(resume) 호출이 받은 블록 배열 길이의 합 — 문서 전체 길이를 담으면 앞 블록 수만큼 는다
      return calls.mock.calls.reduce((sum, [args]) => sum + (args.resume ? args.blockHeights.length : 0), 0);
    };
    const few = localItems(1);
    expect(few).toBeGreaterThan(0);
    expect(localItems(50)).toBeLessThanOrEqual(few * 1.5);
  });
});
