import { describe, expect, it } from 'vitest';
import { CAPACITY_SAFETY_PX } from '@/lib/print/constants';
import { paginate, type PaginateInput } from '@/lib/print/paginate';
import type { PartMeasure } from './part-measure';
import { layoutOrder, pickCut, planSplitRound, segmentHeight, WHOLE_SEGMENT } from './part-split-plan';

/**
 * 최후의 자리(선지 묶음 앞) — 안 자르면 통째로 줄어 찍힐 때만, **실제 배치로** 두 조각이 다 줄지 않는 자리를 고른다
 * (코덱스 13~17R). 머리 · 한 줄 선지 묶음(· 교사용 답) — 자리 0 은 묶음 앞(최후의 자리), 자리 1 은 여백 앞.
 */
const grouped = (head: number, total: number): PartMeasure => ({
  prefixHeights: [head], totalHeight: total, topChrome: 0, bottomChrome: 0, lineHeight: 0,
  continuationTop: [6], minChunkPx: 0, lastResortCuts: [0], grouped: true,
});
/** 묶음 앞(0) · 여백 앞(1) 두 자리 — 여백 앞에서 자르면 뒤 조각이 없다 */
const tailed = (head: number, body: number, total: number): PartMeasure => ({
  ...grouped(head, total), prefixHeights: [head, body], continuationTop: [6, 0], emptyTailCut: 1,
});
const body = (usable: number) => usable + CAPACITY_SAFETY_PX;
/** 1쪽 단 `first` · 뒤 쪽 단 `later`, 앞 블록들 다음에 문항 하나(마지막, 쪼갤 수 있음) */
const layout = (before: number[], question: number, first: number, later: number, columns: 1 | 2 = 2): PaginateInput => ({
  blockHeights: [...before, question],
  columns,
  firstPageBodyHeight: body(first),
  laterPageBodyHeight: body(later),
  splittable: [...before.map(() => false), true],
});
const plan = (input: PaginateInput, m: PartMeasure) => {
  const at = input.blockHeights.length - 1;
  return planSplitRound(input, (index) => (index === at ? m : null)).get(at);
};

describe('pickCut — 최후의 자리는 허락할 때만', () => {
  it('허락이 없으면 쓰지 않는다 — 번호와 발문만 단 바닥에 남기지 않고 통째로 넘긴다', () => {
    expect(pickCut(grouped(100, 560), WHOLE_SEGMENT, 300, 900)).toBeNull();
    expect(pickCut(grouped(100, 560), WHOLE_SEGMENT, 300, 500)).toBeNull();
  });

  it('허락하면 쓴다', () => {
    expect(pickCut(grouped(100, 560), WHOLE_SEGMENT, 300, 500, true)).toBe(0);
  });
});

describe('layoutOrder — 실제 배치로 볼 차례', () => {
  it('뒤쪽 자리부터, 최후의 자리는 맨 나중', () => {
    expect(layoutOrder(tailed(100, 130, 158), WHOLE_SEGMENT)).toEqual([1, 0]);
    expect(layoutOrder({ ...tailed(100, 130, 158), lastResortCuts: [1] }, WHOLE_SEGMENT)).toEqual([0, 1]);
  });
});

describe('planSplitRound — 축소될 묶음 문항(코덱스 14~17R)', () => {
  it('오른쪽 단에 통째로 들어가는 문항은 자르지 않는다(14R) — 1쪽 단 800 · 뒤 쪽 950 · 2쪽 왼쪽 단 780 남음', () => {
    const input = layout([800, 800, 170], 880, 800, 950);
    expect(paginate(input).oversized).toEqual([]);
    expect(plan(input, grouped(750, 880))).toBeUndefined();
  });

  it('어느 단에도 안 들어가면 묶음 앞에서 자르고, 두 조각은 줄지 않는다 — 발문이 뒤 쪽 큰 단에만 들어가도(15R)', () => {
    const input = layout([800, 800, 170], 1000, 800, 950);
    expect(paginate(input).oversized).toEqual([3]);
    expect(plan(input, grouped(750, 1000))).toEqual([0]);
    expect(plan(input, grouped(850, 1000))).toEqual([0]);
    const pieces = { ...input, blockHeights: [800, 800, 170, 850, 156], splittable: [false, false, false, false, true] };
    expect(paginate(pieces).oversized).toEqual([]);
  });

  it('여백만 떼면 뒤 쪽 단에 들어가는 문항은 여백만 뗀다(16R) — 1쪽 단 850 · 뒤 쪽 950 · 830 남음', () => {
    const input = layout([850, 850, 120], 958, 850, 950);
    expect(paginate(input).oversized).toEqual([3]);
    expect(plan(input, tailed(900, 930, 958))).toEqual([1]);
    expect(plan(input, tailed(830, 930, 958))).toEqual([1]);
    // 여백을 떼도 안 들어가면 묶음 앞
    expect(plan(input, tailed(900, 949, 958))).toEqual([0]);
  });

  it('빈 첫 쪽에서 여백을 떼도 안 들어가면 묶음 앞에서 자른다 — 2단·1단(17R)', () => {
    expect(plan(layout([], 958, 850, 950), tailed(830, 930, 958))).toEqual([0]);
    expect(plan(layout([], 958, 850, 950, 1), tailed(830, 930, 958))).toEqual([0]);
  });

  it('여유(2px)를 얹으면 어느 자리도 안 맞으면 실측 높이로 다시 본다 — 발문이 첫 쪽 단에 딱 맞으면 묶음 앞(마지막 라운드)', () => {
    // 1단 · 빈 첫 쪽 850 · 뒤 쪽 950 · 발문 849 · 여백 뗀 문항 925 · 전체 953
    const input = layout([], 953, 850, 950, 1);
    expect(paginate(input).oversized).toEqual([0]);
    expect(plan(input, tailed(849, 925, 953))).toEqual([0]);
    const pieces = { ...input, blockHeights: [849, 110], splittable: [false, true] };
    expect(paginate(pieces).oversized).toEqual([]);
  });

  it('한 번 잘라선 안 들어가도 앞 조각이 들고 뒤 조각을 또 자를 수 있으면 자른다 — 두 번 잘라 다 놓인다(마지막 라운드 2)', () => {
    // 2단 · 1쪽 단 800 · 뒤 쪽 950 · 앞 블록 226 · 문항 1928(자리 0 = 890, 자리 1 = 1590, 뒤 조각 윗여백 6)
    const twice: PartMeasure = {
      ...grouped(890, 1928), prefixHeights: [890, 1590], continuationTop: [6, 6], lastResortCuts: undefined,
    };
    const input = layout([226], 1928, 800, 950);
    expect(paginate(input).oversized).toEqual([1]);
    expect(plan(input, twice)).toEqual([0, 1]);
    const pieces = { ...input, blockHeights: [226, 890, 706, 344], splittable: [false, false, false, true] };
    expect(paginate(pieces).oversized).toEqual([]);
  });

  it('두 번 자르는 단계도 여유 없이 다시 본다 — 첫 조각이 첫 단에 딱 맞으면(마지막 라운드 3)', () => {
    // 2단 · 빈 첫 쪽 단 850 · 뒤 쪽 950 · 문항 1826(자리 0 = 849, 자리 1 = 1782, 뒤 조각 윗여백 6)
    const tight: PartMeasure = {
      ...grouped(849, 1826), prefixHeights: [849, 1782], continuationTop: [6, 6], lastResortCuts: undefined,
    };
    const input = layout([], 1826, 850, 950);
    expect(paginate(input).oversized).toEqual([0]);
    expect(plan(input, tight)).toEqual([0, 1]);
    const pieces = { ...input, blockHeights: [849, 939, 50], splittable: [false, false, true] };
    expect(paginate(pieces).oversized).toEqual([]);
  });

  it('앞 조각이 지금 단을 채워도 뒤 조각이 못 살면 그 자리를 버린다 — 끝까지 잘라 봐서 다 놓이는 자리(마지막 라운드 4)', () => {
    // 2단 · 1쪽 단 784 · 뒤 쪽 981 · 앞 블록 309 · 문항 1926(자리 14 / 981 / 1018, 뒤 조각 윗여백 20·6·6)
    const late: PartMeasure = {
      ...grouped(14, 1926), prefixHeights: [14, 981, 1018], continuationTop: [20, 6, 6], lastResortCuts: undefined,
    };
    const input = layout([309], 1926, 784, 981);
    expect(paginate(input).oversized).toEqual([1]);
    // 0(발문만)에서 자르면 뒤 조각 1932 가 어느 단에도 안 든다 — 1 에서 자른다(뒤 조각은 평소처럼 단을 채우려 또 자를 수 있다)
    expect(plan(input, late)?.[0]).toBe(1);
    const pieces = { ...input, blockHeights: [309, 981, 951], splittable: [false, false, true] };
    expect(paginate(pieces).oversized).toEqual([]);
  });

  it('둘째 자리도 되돌아가며 고른다 — 가장 뒤 자리에서 막히면 그 앞 자리(마지막 라운드 5)', () => {
    // 2단 · 1쪽 단 771 · 뒤 쪽 908 · 앞 블록 502 · 문항 2515(자리 841 / 1590 / 1597 / 2487, 윗여백 6·10·20·0, 마지막은 여백 앞)
    const deep: PartMeasure = {
      ...grouped(841, 2515), prefixHeights: [841, 1590, 1597, 2487], continuationTop: [6, 10, 20, 0], emptyTailCut: 3,
      lastResortCuts: undefined,
    };
    const input = layout([502], 2515, 771, 908);
    expect(paginate(input).oversized).toEqual([1]);
    const cuts = plan(input, deep) ?? [];
    expect(cuts.slice(0, 2)).toEqual([0, 1]);
    // 자른 계획을 그대로 엔진에 — 문항 조각이 하나도 줄지 않는다
    const bounds = [-1, ...cuts, Number.POSITIVE_INFINITY];
    const pieces = bounds.slice(0, -1).map((from, i) => segmentHeight(deep, { from, to: bounds[i + 1] }));
    const placed = paginate({ ...input, blockHeights: [502, ...pieces], splittable: [false, ...pieces.map(() => false)] });
    expect(placed.oversized).toEqual([]);
  });

  it('아주 긴 문항도 단보다 높은 후보에 상한을 다 쓰지 않고 자른다 — 다 놓인다(마지막 라운드 6)', () => {
    // 2단 · 1쪽 단 800 · 뒤 쪽 950 · 앞 블록 226 · 문항 14170(자리 850 부터 245 간격 — 단마다 후보가 수십 개)
    const cutsAt = Array.from({ length: 54 }, (_, i) => 850 + 245 * i);
    const long: PartMeasure = {
      ...grouped(850, 14170), prefixHeights: cutsAt, continuationTop: cutsAt.map(() => 6), lastResortCuts: undefined,
    };
    const input = layout([226], 14170, 800, 950);
    expect(paginate(input).oversized).toEqual([1]);
    const cuts = plan(input, long) ?? [];
    expect(cuts.length).toBeGreaterThan(0);
    const bounds = [-1, ...cuts, Number.POSITIVE_INFINITY];
    const pieces = bounds.slice(0, -1).map((from, i) => segmentHeight(long, { from, to: bounds[i + 1] }));
    const placed = paginate({ ...input, blockHeights: [226, ...pieces], splittable: [false, ...pieces.map(() => false)] });
    expect(placed.oversized).toEqual([]);
  });

  it('놓이는 묶음 문항 조각을 단을 채우려 또 자를 때도 새 축소가 생기면 안 자른다(마지막 라운드 7)', () => {
    // 2단 · 1쪽 단 735 · 뒤 쪽 881 · 앞 블록 705 · 문항 2080(자리 732 / 1208 / 1213 / 2076(여백 앞), 윗여백 6·6·20·0)
    const fill: PartMeasure = {
      ...grouped(732, 2080), prefixHeights: [732, 1208, 1213, 2076], continuationTop: [6, 6, 20, 0], emptyTailCut: 3,
      lastResortCuts: undefined,
    };
    const input = layout([705], 2080, 735, 881);
    const cuts = plan(input, fill) ?? [];
    const bounds = [-1, ...cuts, Number.POSITIVE_INFINITY];
    const pieces = bounds.slice(0, -1).map((from, i) => segmentHeight(fill, { from, to: bounds[i + 1] }));
    const placed = paginate({ ...input, blockHeights: [705, ...pieces], splittable: [false, ...pieces.map(() => false)] });
    expect(placed.oversized).toEqual([]);
  });

  it('발문 뒤 묶음처럼 묶음 앞이 일반 자리여도(최후의 자리 없음) 실제 배치로 고른다(19R)', () => {
    // 머리 · 발문 · 묶음 · 답 — 자리 0 은 묶음 앞(일반), 자리 1 은 여백 앞
    const stemmed: PartMeasure = { ...tailed(850, 972, 1000), lastResortCuts: undefined };
    expect(plan(layout([800, 800, 170], 1000, 800, 950), stemmed)).toEqual([0]);
  });

  it('예전 판정이 지금 단을 채우는 자리를 찾으면 그 자리 — 실제 배치로 고르기가 앞 조각을 다음 단으로 미루지 않게', () => {
    // 머리 · 발문 둘 · 묶음 — 자리 0(발문 사이, 500) · 1(묶음 앞, 850) · 2(여백 앞)
    const long: PartMeasure = {
      ...tailed(500, 850, 1000), prefixHeights: [500, 850, 972], continuationTop: [6, 6, 0], emptyTailCut: 2,
      lastResortCuts: undefined,
    };
    expect(plan(layout([800, 800, 170], 1000, 800, 950), long)).toEqual([0]);
  });

  it('묶음이 없는 측정(지문·기본 디자인 문항)은 실제 배치로 고르지 않는다 — 예전 판정 그대로', () => {
    const passage: PartMeasure = { ...grouped(850, 1000), lastResortCuts: undefined, grouped: undefined };
    expect(plan(layout([800, 800, 170], 1000, 800, 950), passage)).toBeUndefined();
  });

  it('머리 뒤 발문 조각 다음에 묶음이 와도 머리 바로 뒤를 최후의 자리로 실제 배치에서 고른다(마지막 라운드 14)', () => {
    // 머리 550 · 묶음 앞 990 · 끝 여백 앞 1,070 · 전체 1,092 — 자리 0(머리 뒤, 최후의 자리) · 1(묶음 앞) · 2(여백 앞)
    const twoStems: PartMeasure = {
      ...grouped(550, 1092), prefixHeights: [550, 990, 1070], continuationTop: [6, 6, 0], emptyTailCut: 2,
      lastResortCuts: [0],
    };
    const input = layout([], 1092, 800, 950);
    expect(paginate(input).oversized).toEqual([0]);
    // 묶음 앞(990)·여백 앞으로는 두 조각이 다 안 든다 — 머리 뒤에서 잘라 550 · 548 두 조각
    expect(plan(input, twoStems)).toEqual([0]);
    const pieces = { ...input, blockHeights: [550, 548], splittable: [false, true] };
    expect(paginate(pieces).oversized).toEqual([]);
  });
});
