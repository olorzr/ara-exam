import type { PaginateInput } from '@/lib/print/paginate';
import type { PassagePartBlock } from './blocks';
import { narrowBoxPart } from './box-parts';
import type { PartMeasure } from './part-measure';
import { extentOf, segmentHeight, WHOLE_SEGMENT, type PartSegment } from './part-segment';
import {
  firstPlaceable, layoutOrder, mayAllFit, newSettleBudget, place, placeKey, settler, withCut, type Plan, type SettleBudget,
} from './part-split-search';

export { segmentHeight, WHOLE_SEGMENT, type PartSegment } from './part-segment';
export { layoutOrder } from './part-split-search';

/**
 * 지문 문단·문항을 어디서 자를지 정한다 (순수 함수 — 테스트의 중심). 재는 값(`PartMeasure`)만 다르고 계획은 하나다.
 *
 * ⚠️ **한 라운드에 여러 곳을 정한다.** 엔진은 첫 요청의 자리만 정확하다고 말하는데(앞을 쪼개면 뒤가 밀린다),
 *    한 곳 자를 때마다 다시 그려 재면 측정 패스가 쪼갠 곳 수만큼 돈다. 그 패스는 레이아웃 효과 안의 setState 라
 *    **50번을 넘으면 React 가 오류를 던진다**(NESTED_UPDATE_LIMIT) — 긴 시가 많은 문제지와 책은 쉽게 넘는다.
 *    그래서 자른 높이를 계산해 넣고 `paginate` 를 **순수하게 다시 돌려** 다음 요청을 받는다. 다시 재면 계산이
 *    틀린 곳만 다음 패스에 고쳐진다.
 */

/** 조각마다 남길 최소 줄 수 — 단 머리·바닥에 한 줄만 외톨이로 남지 않게 */
export const MIN_CHUNK_LINES = 2;

/** 재기 오차 여유(px) — 딱 맞게 자른 조각이 반올림으로 밀리지 않게 */
export const SPLIT_SAFETY_PX = 2;

/** 한 라운드에 자르는 횟수의 안전 상한 — 진짜 종료 조건은 '자를수록 구간이 줄어든다' 이다 */
export const MAX_ROUND_CUTS = 2000;

/**
 * 구간을 어디서 자를지 고른다 — 앞 조각이 지금 자리에 드는 가장 뒤쪽.
 *
 * 앞 자리에 최소 높이도 안 들어가면 구간을 통째로 다음 단으로 보내면 그만이다. 다음 단에도 안 들어갈 때만
 * 다음 단 크기로 자른다.
 * @param m - 문단 실측
 * @param segment - 구간
 * @param firstCapacity - 지금 자리의 남은 높이
 * @param laterCapacity - 다음 단의 높이
 * @param allowResort - 최후의 자리(선지 묶음 앞, `lastResortCuts`)도 후보로 — 축소될 문항을 실제 배치로 살릴 자리가
 *   없을 때만(`planSplitRound`). 평소에 쓰면 번호와 발문만 단 바닥에 남는다(코덱스 13R)
 * @returns 자를 후보 번호. 안 자르면 null
 */
export function pickCut(
  m: PartMeasure, segment: PartSegment, firstCapacity: number, laterCapacity: number, allowResort = false,
): number | null {
  const { start, end, top } = extentOf(m, segment);
  const last = Math.min(segment.to, m.prefixHeights.length);

  const lastFitting = (capacity: number): number | null => {
    let best: number | null = null;
    for (let k = segment.from + 1; k < last; k += 1) {
      if (!allowResort && m.lastResortCuts?.includes(k)) continue;
      const height = m.prefixHeights[k] - start;
      const rest = end - m.prefixHeights[k];
      if (height >= m.minChunkPx && rest >= m.minChunkPx && top + height <= capacity - SPLIT_SAFETY_PX) best = k;
    }
    return best;
  };

  const lead = lastFitting(firstCapacity);
  if (lead !== null) return lead;
  return segmentHeight(m, segment) <= laterCapacity ? null : lastFitting(laterCapacity);
}

/** 시뮬레이션의 블록 자리 하나 */
interface Slot {
  /** 라운드를 시작할 때의 블록 자리 */
  origin: number;
  segment: PartSegment;
}

/** 요청들 가운데 처음으로 잘리는 것 */
function firstCut(
  input: PaginateInput, plan: Plan, slots: readonly Slot[], measureAt: (index: number) => PartMeasure | null,
  budget: SettleBudget,
) {
  const { pages, splitRequests, oversized } = place(input, plan);
  for (const request of splitRequests) {
    const at = request.index;
    const { origin, segment } = slots[at];
    const measure = measureAt(origin);
    if (!measure) continue;
    const { firstCapacity, laterCapacity } = request;
    const usual = pickCut(measure, segment, firstCapacity, laterCapacity);
    // 묶음 없는 측정(지문·기본 디자인 문항)은 예전 그대로
    if (measure.grouped !== true) {
      if (usual !== null) return { at, origin, segment, measure, cut: usual };
      continue;
    }
    // 선지를 묶은 문항이 놓이는데 단을 채우려고 자를 때도 그 자르기가 새 축소를 만들지 않을 때만 — 놓이는 뒤 조각을 또
    // 잘라 마지막 조각이 줄었다(코덱스 마지막 라운드 7). 안 자르면 그대로 놓인다
    const where = placeKey(origin, segment, pages, at, plan.heights);
    if (!oversized.includes(at)) {
      if (usual !== null && settler(input, plan, at, measure, segment, SPLIT_SAFETY_PX, budget, where)(usual)) {
        return { at, origin, segment, measure, cut: usual };
      }
      continue;
    }
    // 예전 판정의 자리를 먼저 — 지금 단을 채운다. 실제 배치로 고르기를 먼저 하면 앞 조각을 다음 단으로 미뤄 빈자리가
    // 생기고 쪽이 늘었다(하네스 실측 — 다섯 벌 중 셋이 한 쪽씩). 그다음 실제 배치 차례. 각 후보는 끝까지 잘라 봐서
    // 문항이 하나도 안 주는 첫 자리(`settler`) — 여유 2px 로 먼저, 아무 자리도 없으면 여유 없이(발문이 단에 딱 맞는
    // 경우, 마지막 라운드 1·3). 그래도 없으면 예전 최후 수단
    const order = layoutOrder(measure, segment);
    const candidates = usual === null ? order : [usual, ...order.filter((k) => k !== usual)];
    let cut: number | null = null;
    // 자를 수 없는 덩어리가 어느 단보다도 높으면 끝까지 잘라 보기는 헛수고다(마지막 라운드 8)
    for (const safety of mayAllFit(input, measure, segment) ? [SPLIT_SAFETY_PX, 0] : []) {
      const settles = settler(input, plan, at, measure, segment, safety, budget, where);
      cut = candidates.find(settles) ?? null;
      if (cut !== null) break;
    }
    // 끝까지 놓이는 자르기를 못 찾았으면(상한에 닿음 포함) 앞 조각이라도 놓이는 첫 자리 — 뒤 조각은 다음 차례에 또 본다
    cut ??= firstPlaceable(input, plan, at, measure, segment, candidates, budget, where);
    cut ??= pickCut(measure, segment, firstCapacity, laterCapacity, true);
    if (cut !== null) return { at, origin, segment, measure, cut };
  }
  return null;
}

/**
 * 한 라운드의 자르기를 전부 정한다.
 * @param input - 엔진이 방금 쓴 입력(실측 높이)
 * @param measureAt - 블록 자리의 문단 실측. 잴 수 없으면 null
 * @returns 블록 자리 → 자를 후보 번호들(오름차순). 없으면 빈 지도
 */
export function planSplitRound(
  input: PaginateInput, measureAt: (index: number) => PartMeasure | null,
): Map<number, number[]> {
  const heights = [...input.blockHeights];
  let plan: Plan = {
    heights,
    splittable: heights.map((_, i) => input.splittable?.[i] ?? false),
    breaks: heights.map((_, i) => input.breakBefore?.[i] ?? false),
  };
  const slots: Slot[] = heights.map((_, origin) => ({ origin, segment: WHOLE_SEGMENT }));
  const cuts = new Map<number, number[]>();
  const budget: SettleBudget = newSettleBudget();

  for (let round = 0; round < MAX_ROUND_CUTS; round += 1) {
    const hit = firstCut(input, plan, slots, measureAt, budget);
    if (!hit) break;
    const { at, origin, segment, measure, cut } = hit;
    // 뒤 조각은 엔진이 다시 자리를 알려 준다
    plan = withCut(plan, at, measure, segment, cut);
    slots.splice(at, 1, { origin, segment: { from: segment.from, to: cut } }, { origin, segment: { from: cut, to: segment.to } });
    cuts.set(origin, [...(cuts.get(origin) ?? []), cut].sort((a, b) => a - b));
  }
  return cuts;
}

/**
 * 조각 HTML 들을 블록으로 — 지문 틀·상자의 처음·끝 표시는 양 끝 조각에만 남는다.
 *
 * 이미 쪼갠 조각을 다시 쪼개면 그 조각의 표시를 그대로 이어 받는다(끝 조각의 `continues` 도).
 * @param part - 원래 블록
 * @param htmls - 조각 HTML 들 (둘 이상)
 * @returns 조각 블록들
 */
export function chunkPartBlocks(part: PassagePartBlock, htmls: readonly string[]): PassagePartBlock[] {
  const end = htmls.length - 1;
  return htmls.map((html, i) => {
    // ⚠️ 안쪽 틀(`inner`)도 여기서 빼서 좁혀야 한다 — `...rest` 로 새면 가운데 조각마다 [A] 말머리·윗선이 또 찍힌다
    const { continues, box, inner, ...rest } = part;
    return {
      ...rest,
      key: `${part.key}-s${i}`,
      html,
      first: part.first && i === 0,
      last: part.last && i === end,
      ...(i < end || continues ? { continues: true as const } : {}),
      ...(box ? { box: narrowBoxPart(box, i === 0, i === end) } : {}),
      ...(inner ? { inner: narrowBoxPart(inner, i === 0, i === end) } : {}),
    };
  });
}
