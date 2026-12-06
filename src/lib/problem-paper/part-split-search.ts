import { paginate, type BreakBefore, type PaginateInput, type PaginateResult } from '@/lib/print/paginate';
import type { PartMeasure } from './part-measure';
import { segmentHeight, type PartSegment } from './part-segment';

/**
 * 축소될 선지 묶음 문항을 **실제 배치로** 자르는 탐색 — 후보마다 엔진(`paginate`)을 다시 돌려 본다(`part-split-plan.ts` 의
 * `firstCut` 이 쓴다). 용량 수치로 어림하던 판정은 코덱스 14~17R·마지막 라운드 1~8 내내 반례가 나왔다
 */

/**
 * 축소될 선지 묶음 문항의 자를 후보를 실제 배치로 볼 차례 — 뒤쪽 자리부터(여백 앞이 들어가면 여백만 뗀다), 최후의
 * 자리(묶음 앞)는 맨 나중. 용량 수치로 어림하던 판정은 2단의 첫 쪽·뒤 쪽 단 높이, 빈 첫 쪽, 여백 몫이 얽힐 때마다
 * 틀렸다(코덱스 14~17R) — 후보마다 엔진에 그대로 넣어 본다(`settler`)
 * @param m - 문항 실측
 * @param segment - 구간
 * @returns 후보 번호들
 */
export function layoutOrder(m: PartMeasure, segment: PartSegment): number[] {
  const last = Math.min(segment.to, m.prefixHeights.length);
  const later: number[] = [];
  for (let k = last - 1; k > segment.from; k -= 1) later.push(k);
  const isResort = (k: number) => m.lastResortCuts?.includes(k) ?? false;
  return [...later.filter((k) => !isResort(k)), ...later.filter(isResort)];
}

/** 한 라운드 안에서 고쳐 가는 배치 입력 */
export interface Plan {
  heights: number[];
  splittable: boolean[];
  breaks: BreakBefore[];
}

/**
 * 블록 하나를 두 조각으로 자른 배치 입력. 앞 조각은 자리에 맞춰 잘랐으니 이번 라운드에는 더 안 쪼갠다. 간격만 뗀
 * 자리는 뒤 조각이 없고, 그 뒤 블록은 다음 단에서 시작한다(`usePaperSplit` 의 `breakBefore` 와 같은 규칙)
 */
export function withCut(plan: Plan, at: number, measure: PartMeasure, segment: PartSegment, cut: number): Plan {
  const pair = <T>(list: readonly T[], lead: T, rest: T) => [...list.slice(0, at), lead, rest, ...list.slice(at + 1)];
  return {
    heights: pair(plan.heights,
      segmentHeight(measure, { from: segment.from, to: cut }), segmentHeight(measure, { from: cut, to: segment.to })),
    splittable: pair(plan.splittable, false, true),
    breaks: pair(plan.breaks, plan.breaks[at], cut === measure.emptyTailCut ? 'column' : false),
  };
}

/** 배치 입력으로 엔진을 돌린다 */
export function place(input: PaginateInput, plan: Plan) {
  return paginate({ ...input, blockHeights: plan.heights, splittable: plan.splittable, breakBefore: plan.breaks });
}

/** 끝까지 잘라 보기에서 한 판정이 엔진을 돌리는 횟수 상한 — 문항 단위 사이 후보는 보통 열 개 안팎이다 */
const SETTLE_BUDGET = 400;

/**
 * 한 라운드(`planSplitRound` 한 번)의 모든 판정이 함께 쓰는 엔진 호출 상한 — 긴 묶음 문항이 여럿이면 조각마다 판정을
 * 새로 만들어 수만 번 돌았다(코덱스 마지막 라운드 8: 문항 100개에 14만 번 · 4.5초). 다 쓰면 판정은 늘 거짓 — 앞 조각이라도
 * 놓이는 자리로 넘어간다
 */
export const ROUND_SETTLE_BUDGET = 3000;

/** 라운드가 함께 쓰는 남은 횟수 */
export interface SettleBudget { left: number }

/** 블록이 놓인 자리 — 몇 번째 단인가와 그 단에서 앞 블록들이 쓴 높이 */
function positionOf(pages: PaginateResult['pages'], index: number, heights: readonly number[]): string {
  let ordinal = 0;
  for (const page of pages) {
    for (const column of page.columns) {
      const at = column.indexOf(index);
      if (at >= 0) return `${ordinal}:${Math.round(column.slice(0, at).reduce((sum, i) => sum + heights[i], 0))}`;
      ordinal += 1;
    }
  }
  return 'none';
}

/**
 * 끝까지 잘라 보는 판정을 만든다 — `at` 자리 블록을 후보에서 자르고, 뒤 조각이 줄면 그 안에서 다시 후보를 골라 자르기를
 * **되돌아가며** 찾아 이 문항의 조각이 하나도 줄지 않는 자르기가 있으면 참. 한 자리씩 그때그때 고르면(두 조각만 보기 ·
 * 앞 조각만 보기 · 둘째 자리를 하나만 보기) 라운드마다 반례가 나왔다(코덱스 마지막 라운드 1~5). 뒤 조각의 답은 그
 * 조각이 시작하는 후보와 놓인 자리(단·높이)로만 정해지므로 실패한 것을 기억해 다시 보지 않는다
 * @param input - 엔진 입력
 * @param plan - 지금까지 자른 배치
 * @param at - 자를 블록 자리
 * @param measure - 문항 실측
 * @param segment - 그 블록의 구간
 * @param safety - 앞 조각마다 얹어 볼 재기 오차 여유
 * @param shared - 라운드가 함께 쓰는 엔진 호출 상한
 * @returns 처음 자를 후보 → 다 놓이는가
 */
export function settler(
  input: PaginateInput, plan: Plan, at: number, measure: PartMeasure, segment: PartSegment, safety: number,
  shared: SettleBudget,
): (cut: number) => boolean {
  const failed = new Set<string>();
  let budget = SETTLE_BUDGET;
  // 어느 단보다도 높은 앞 조각은 엔진에 넣어 볼 것도 없다 — 긴 문항에서 그런 후보에 상한을 다 써 버렸다(마지막 라운드 6)
  const tallest = Math.max(input.firstPageBodyHeight, input.laterPageBodyHeight);
  const canFit = (part: PartSegment, k: number) => segmentHeight(measure, { from: part.from, to: k }) + safety <= tallest;
  const cutAt = (from: Plan, index: number, part: PartSegment, k: number) => {
    const tried = withCut(from, index, measure, part, k);
    tried.heights[index] += safety;
    return tried;
  };
  const tryFrom = (current: Plan, index: number, rest: PartSegment): boolean => {
    budget -= 1;
    shared.left -= 1;
    const { pages, oversized } = place(input, current);
    if (oversized.includes(index)) return false;
    if (!oversized.includes(index + 1)) return true;
    const key = `${rest.from}|${positionOf(pages, index + 1, current.heights)}`;
    if (failed.has(key)) return false;
    for (const k of layoutOrder(measure, rest).filter((j) => canFit(rest, j))) {
      if (budget <= 0 || shared.left <= 0) return false;
      if (tryFrom(cutAt(current, index + 1, rest, k), index + 1, { from: k, to: segment.to })) return true;
    }
    failed.add(key);
    return false;
  };
  return (cut) => budget > 0 && shared.left > 0 && canFit(segment, cut) && tryFrom(cutAt(plan, at, segment, cut), at, { from: cut, to: segment.to });
}

/**
 * 구간을 잘라 조각이 다 놓일 수도 있는가 — 이웃한 두 후보 사이(자를 수 없는 덩어리)를 담는 조각이 어떻게 잘라도 어느
 * 단보다도 높으면 끝까지 잘라 보기는 헛수고다(마지막 라운드 8). 덩어리 하나만 따로 재면 안 된다 — 그 앞 후보에서 안
 * 자르면 앞 덩어리와 한 조각이 되고, 뒤 조각 윗여백(`continuationTop`)은 자른 자리에만 붙는다. 그래서 그 덩어리로
 * 끝나는 조각을 앞 후보마다 재 하나라도 들면 참. 거짓이면 바로 앞 조각이라도 놓이는 자리로 넘어간다
 * @param input - 엔진 입력
 * @param measure - 문항 실측
 * @param segment - 구간
 * @returns 놓일 수도 있으면 참
 */
export function mayAllFit(input: PaginateInput, measure: PartMeasure, segment: PartSegment): boolean {
  const tallest = Math.max(input.firstPageBodyHeight, input.laterPageBodyHeight);
  const inner = layoutOrder(measure, segment).sort((a, b) => a - b);
  const bounds = [segment.from, ...inner, segment.to];
  return bounds.slice(1).every((to, i) => bounds.slice(0, i + 1).some((from) => segmentHeight(measure, { from, to }) <= tallest));
}
