import { CAPACITY_SAFETY_PX } from '@/lib/print/constants';
import type { PaginateInput } from '@/lib/print/paginate';
import type { PartMeasure } from './part-measure';
import { localPlacer, positionOf, withCut, type Plan } from './part-split-place';
import { segmentHeight, type PartSegment } from './part-segment';

export { place, placeKey, withCut, type Plan } from './part-split-place';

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

/**
 * 가장 큰 단에 실제로 들어가는 높이 — 엔진(`paginate`)의 용량과 같은 식(단 머리·재기 오차 여유를 뺀다). 몸 높이를 그대로
 * 쓰면 놓일 수 없는 3px 안쪽의 조각을 놓일 수 있다고 보고 끝까지 잘라 보기가 라운드 상한을 다 써, 뒤 문항이 되살릴 수
 * 없는 자리에서 잘렸다(코덱스 마지막 라운드 10)
 * @param input - 엔진 입력
 * @returns 높이(px)
 */
export function tallestColumn(input: PaginateInput): number {
  const header = input.columnHeaderHeight ?? 0;
  return Math.max(0, Math.max(input.firstPageBodyHeight, input.laterPageBodyHeight) - header - CAPACITY_SAFETY_PX);
}

/** 끝까지 잘라 보기에서 한 판정이 엔진을 돌리는 횟수 상한 — 문항 단위 사이 후보는 보통 열 개 안팎이다 */
const SETTLE_BUDGET = 400;

/**
 * 한 라운드(`planSplitRound` 한 번)의 모든 판정이 함께 쓰는 엔진 호출 상한 — 긴 묶음 문항이 여럿이면 조각마다 판정을
 * 새로 만들어 수만 번 돌았다(코덱스 마지막 라운드 8: 문항 100개에 14만 번 · 4.5초). 다 쓰면 판정은 늘 거짓 — 앞 조각이라도
 * 놓이는 자리로 넘어간다
 */
export const ROUND_SETTLE_BUDGET = 3000;

/**
 * 라운드가 함께 쓰는 탐색 상태 — 남은 엔진 호출 수와 **확정된 판정**. 판정은 그 문항의 구간·놓인 자리(단·높이)·여유·자를
 * 자리로만 정해지므로(뒤에 놓인 것은 앞 조각에 영향이 없다) 라운드 안에서 다시 쓴다 — 놓일 수 없는 문항을 뒤 문항을 자를
 * 때마다 처음부터 다시 탐색해 상한을 다 썼다(코덱스 마지막 라운드 11). 상한에 걸려 멈춘 판정은 확정이 아니라 적지 않는다
 */
export interface SettleBudget {
  left: number;
  known: Map<string, boolean>;
  /** 조각(원래 블록 자리 · 구간)마다 따로 보장한 남은 횟수 — 없으면 `PIECE_SETTLE_FLOOR` */
  own: Map<string, number>;
}

/**
 * 조각마다 라운드 상한과 따로 보장하는 엔진 호출 수 — 앞 문항들이 라운드 상한을 다 쓰면 뒤 문항은 몇 번만 보면 되살릴
 * 자리를 못 보고 발문만 남기는 자리에서 잘렸다(코덱스 마지막 라운드 10·12). 자기 몫을 먼저 쓰고 그다음 라운드 상한을 쓴다.
 * 라운드 전체는 `ROUND_SETTLE_BUDGET + PIECE_SETTLE_FLOOR × 조각 수` 로 묶인다
 */
export const PIECE_SETTLE_FLOOR = 48;

/**
 * 엔진 호출 한 번을 쓴다 — 그 조각 몫이 남았으면 그것을, 아니면 라운드 상한을.
 * @param shared - 라운드 탐색 상태
 * @param piece - 조각 열쇠(`placeKey` 에서 놓인 자리를 뺀 것)
 * @returns 쓸 수 있었으면 참
 */
function take(shared: SettleBudget, piece: string): boolean {
  const own = shared.own.get(piece) ?? PIECE_SETTLE_FLOOR;
  if (own > 0) {
    shared.own.set(piece, own - 1);
    return true;
  }
  if (shared.left <= 0) return false;
  shared.left -= 1;
  return true;
}

/** `placeKey` 에서 놓인 자리를 뺀 조각 열쇠 — 앞 블록을 잘라 자리가 바뀌어도 몫을 새로 받지 않는다 */
const pieceOf = (where: string) => where.slice(0, where.lastIndexOf('|'));

/**
 * 라운드 탐색 상태를 새로 만든다.
 * @returns 상한이 가득 찬 빈 상태
 */
export function newSettleBudget(): SettleBudget {
  return { left: ROUND_SETTLE_BUDGET, known: new Map(), own: new Map() };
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
 * @param shared - 라운드가 함께 쓰는 탐색 상태
 * @param where - 그 블록의 원래 자리·구간·놓인 자리를 묶은 열쇠(`placeKey`) — 확정된 판정을 라운드 안에서 다시 쓴다
 * @returns 처음 자를 후보 → 다 놓이는가
 */
export function settler(
  input: PaginateInput, plan: Plan, at: number, measure: PartMeasure, segment: PartSegment, safety: number,
  shared: SettleBudget, where: string,
): (cut: number) => boolean {
  const failed = new Set<string>();
  let budget = SETTLE_BUDGET;
  let aborted = false;
  const piece = pieceOf(where);
  /** 엔진 호출 한 번을 쓴다 — 판정 상한·조각 몫·라운드 상한이 다 바닥이면 멈춤(확정 아님)으로 적는다 */
  const charge = () => {
    if (budget > 0 && take(shared, piece)) {
      budget -= 1;
      return true;
    }
    aborted = true;
    return false;
  };
  // 어느 단보다도 높은 앞 조각은 엔진에 넣어 볼 것도 없다 — 긴 문항에서 그런 후보에 상한을 다 써 버렸다(마지막 라운드 6)
  const tallest = tallestColumn(input);
  const canFit = (part: PartSegment, k: number) => segmentHeight(measure, { from: part.from, to: k }) + safety <= tallest;
  const cutAt = (from: Plan, index: number, part: PartSegment, k: number) => {
    const tried = withCut(from, index, measure, part, k);
    tried.heights[index] += safety;
    return tried;
  };
  const { local, heightIn, placeLocal } = localPlacer(input, plan, at);
  // `current` 는 그 문항 조각만 담은 배치 입력, `piece` 는 그 안의 번호(문서 번호는 at + piece)
  const tryFrom = (current: Plan, piece: number, rest: PartSegment): boolean => {
    if (!charge()) return false;
    // 지금 조각과 뒤 조각까지만 놓아 본다
    const { pages, oversized } = placeLocal(current, piece + 2);
    if (oversized.includes(at + piece)) return false;
    if (!oversized.includes(at + piece + 1)) return true;
    const key = `${rest.from}|${positionOf(pages, at + piece + 1, heightIn(current))}`;
    if (failed.has(key)) return false;
    for (const k of layoutOrder(measure, rest).filter((j) => canFit(rest, j))) {
      if (aborted) return false;
      if (tryFrom(cutAt(current, piece + 1, rest, k), piece + 1, { from: k, to: segment.to })) return true;
    }
    if (!aborted) failed.add(key);
    return false;
  };
  return (cut) => {
    const key = `settle|${where}|${safety}|${cut}`;
    const known = shared.known.get(key);
    if (known !== undefined) return known;
    if (!canFit(segment, cut)) return false;
    aborted = false;
    const settles = tryFrom(cutAt(local, 0, segment, cut), 0, { from: cut, to: segment.to });
    if (!aborted) shared.known.set(key, settles);
    return settles;
  };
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
  const tallest = tallestColumn(input);
  const inner = layoutOrder(measure, segment).sort((a, b) => a - b);
  const bounds = [segment.from, ...inner, segment.to];
  return bounds.slice(1).every((to, i) => bounds.slice(0, i + 1).some((from) => segmentHeight(measure, { from, to }) <= tallest));
}

/**
 * 앞 조각이라도 놓이는 첫 후보 — 끝까지 놓이는 자르기를 못 찾았을 때 쓴다(뒤 조각은 다음 차례에 또 본다). 어느 단보다도
 * 높은 앞 조각은 엔진에 넣지 않고 거르고, 엔진 호출은 라운드 상한을 함께 쓴다 — 안 그러면 못 자르는 문항이 많을 때 뒤
 * 문항을 자를 때마다 앞 문항의 후보를 다시 다 돌려 30만 번 · 12초 멈췄다(코덱스 마지막 라운드 9). 조각 몫과 상한을 다 쓰면 null
 * @param input - 엔진 입력
 * @param plan - 지금까지 자른 배치
 * @param at - 자를 블록 자리
 * @param measure - 문항 실측
 * @param segment - 그 블록의 구간
 * @param candidates - 볼 차례대로의 후보 번호
 * @param shared - 라운드가 함께 쓰는 탐색 상태
 * @param where - 그 블록의 원래 자리·구간·놓인 자리를 묶은 열쇠(`placeKey`)
 * @returns 앞 조각이 줄지 않는 첫 후보. 없거나 상한에 닿으면 null
 */
export function firstPlaceable(
  input: PaginateInput, plan: Plan, at: number, measure: PartMeasure, segment: PartSegment,
  candidates: readonly number[], shared: SettleBudget, where: string,
): number | null {
  const tallest = tallestColumn(input);
  const { local, placeLocal } = localPlacer(input, plan, at);
  for (const k of candidates) {
    if (segmentHeight(measure, { from: segment.from, to: k }) > tallest) continue;
    const key = `lead|${where}|${k}`;
    let fits = shared.known.get(key);
    if (fits === undefined) {
      if (!take(shared, pieceOf(where))) return null;
      fits = !placeLocal(withCut(local, 0, measure, segment, k), 1).oversized.includes(at);
      shared.known.set(key, fits);
    }
    if (fits) return k;
  }
  return null;
}
