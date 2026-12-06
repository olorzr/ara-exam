import {
  paginate, type BreakBefore, type PaginateInput, type PaginateResult, type PaginateState,
} from '@/lib/print/paginate';
import type { PartMeasure } from './part-measure';
import { segmentHeight, type PartSegment } from './part-segment';

/**
 * 잘라 보기의 배치 — 라운드 안 배치 입력(`Plan`)과 자르기, 엔진 호출, 문항 하나만 다시 배치하기(`localPlacer`),
 * 판정을 다시 쓰는 열쇠(`placeKey`). 300줄 때문에 `part-split-search.ts` 에서 뗐다
 */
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

/**
 * 문항 하나만 다시 배치하는 엔진 호출 — 문항 앞까지는 한 번 뜬 상태(`snapshotAt`)에서 잇고(`resume`), 블록 배열에는
 * **그 문항의 조각만** 담는다(`local` — 0 번 칸이 `at` 번 블록). 그리디라 문항 조각의 자리는 앞 배치와 자기 자신으로만
 * 정해진다. 후보마다 문서 전체를 다시 배치하면 2.5초(코덱스 마지막 라운드 13), 후보마다 문서 전체 배열을 복사해도
 * 앞 블록이 많으면 2.5초였다(마지막 라운드 15) — 문서 전체 계획은 실제로 자를 때만 고친다(`planSplitRound`)
 */
export function localPlacer(input: PaginateInput, plan: Plan, at: number) {
  let start: PaginateState | null | undefined;
  /** 그 문항 하나만 담은 배치 입력 */
  const local: Plan = { heights: [plan.heights[at]], splittable: [plan.splittable[at]], breaks: [plan.breaks[at]] };
  /** 문서 전체 번호의 블록 높이 — 문항 앞은 계획에서, 문항 조각은 그 배치 입력에서 */
  const heightIn = (current: Plan) => (index: number) => (index < at ? plan.heights[index] : current.heights[index - at]);
  const placeLocal = (current: Plan, end: number) => {
    if (start === undefined) start = place({ ...input, snapshotAt: at, padPagesTo: undefined }, plan).state ?? null;
    if (start === null) {
      // 뜰 수 없으면(문항이 계획 밖) 문서 전체로 — 실제로는 오지 않는다
      const whole = <T>(list: readonly T[], piece: readonly T[]) => [...list.slice(0, at), ...piece, ...list.slice(at + 1)];
      return place(input, {
        heights: whole(plan.heights, current.heights), splittable: whole(plan.splittable, current.splittable),
        breaks: whole(plan.breaks, current.breaks),
      });
    }
    return paginate({
      ...input, padPagesTo: undefined,
      blockHeights: current.heights.slice(0, end), splittable: current.splittable.slice(0, end),
      breakBefore: current.breaks.slice(0, end),
      gapTop: input.gapTop?.slice(at, at + end), gapBottom: input.gapBottom?.slice(at, at + end),
      resume: { from: at, state: start },
    });
  };
  return { local, heightIn, placeLocal };
}

/** 블록이 놓인 자리 — 몇 번째 단인가와 그 단에서 앞 블록들이 쓴 높이 */
export function positionOf(pages: PaginateResult['pages'], index: number, heightAt: (index: number) => number): string {
  let ordinal = 0;
  for (const page of pages) {
    for (const column of page.columns) {
      const at = column.indexOf(index);
      if (at >= 0) return `${ordinal}:${Math.round(column.slice(0, at).reduce((sum, i) => sum + heightAt(i), 0))}`;
      ordinal += 1;
    }
  }
  return 'none';
}

/**
 * 판정을 다시 쓰는 열쇠 — 라운드를 시작할 때의 블록 자리 · 그 블록의 구간 · 지금 놓인 자리(단·높이).
 * @param origin - 라운드를 시작할 때의 블록 자리
 * @param segment - 그 블록의 구간
 * @param pages - 지금 배치
 * @param at - 지금 블록 자리
 * @param heights - 지금 블록 높이들
 * @returns 열쇠 글자
 */
export function placeKey(
  origin: number, segment: PartSegment, pages: PaginateResult['pages'], at: number, heights: readonly number[],
): string {
  return `${origin}|${segment.from}|${segment.to}|${positionOf(pages, at, (index) => heights[index])}`;
}
