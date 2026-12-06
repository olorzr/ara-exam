import type { PartMeasure } from './part-measure';

/** 문단·문항의 구간과 그 높이 — 자르기 계획(`part-split-plan.ts`)과 실제 배치 탐색(`part-split-search.ts`)이 같이 쓴다 */

/** 문단의 한 구간 — 자르기 후보 번호로 잰다. `from` 이 -1 이면 문단 처음, `to` 가 후보 수 이상이면 문단 끝 */
export interface PartSegment {
  from: number;
  to: number;
}

/** 아직 자르지 않은 문단 전체 */
export const WHOLE_SEGMENT: PartSegment = { from: -1, to: Number.POSITIVE_INFINITY };

/**
 * 구간의 시작·끝 높이와 위아래 군살.
 * @param m - 문단 실측
 * @param segment - 구간
 * @returns 시작·끝 누적 높이(px)와 위·아래 군살(px)
 */
export function extentOf(m: PartMeasure, segment: PartSegment) {
  const opened = segment.from >= 0;
  const closed = segment.to < m.prefixHeights.length;
  return {
    start: opened ? m.prefixHeights[segment.from] : 0,
    end: closed ? m.prefixHeights[segment.to] : m.totalHeight,
    top: opened ? m.continuationTop[segment.from] : m.topChrome,
    bottom: closed ? 0 : m.bottomChrome,
  };
}

/**
 * 구간의 블록 높이.
 * @param m - 문단 실측
 * @param segment - 구간
 * @returns 조각으로 그렸을 때의 높이(px)
 */
export function segmentHeight(m: PartMeasure, segment: PartSegment): number {
  if (segment.from === m.emptyTailCut) return 0;
  const { start, end, top, bottom } = extentOf(m, segment);
  return top + end - start + bottom;
}
