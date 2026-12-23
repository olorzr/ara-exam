/**
 * 그림 관문 — 주인(합친 문항·지문 id)과 쪽마다 '본 그림 수' 를 세어 초안 그림 수와 견준다(순수 함수, 코덱스 16·17R).
 *
 * 본 그림 수 = 묶음마다 본 수(자리표시자·좌표·has_figure 중 큰 것, 묶음 안은 더하고 글자까지 같은 항목은 하나로)의 최댓값과,
 * 모든 묶음이 낸 **잘라 낸 자리**를 겹침으로 묶은 서로 다른 자리 수 가운데 큰 쪽이다. 묶음마다 하나씩 다른 자리(위·아래)를
 * 냈으면 그림은 둘이다 — 수만 세면 하나로 보아 한 그림이 말없이 빠졌다(17R). 같은 자리는 같은 단 · 세로 겹침(IoU) 0.5 이상.
 * 애매하면 다른 자리로 센다(헛막힘은 다시 올리면 되지만 빠진 그림은 모른다).
 */
import type { OcrBox, OcrDraft } from '@/lib/problem-ocr/schema';
import type { BatchEvidence } from './completeness-scan';
import { ingestWarning, pageTarget, passageTarget, problemTarget } from './draft-warnings';
import type { AutoIngestDraft, AutoIngestWarning } from './types';

const HAND_OFF = ' 이 초안은 넣을 수 없어요 — 버리고 사진을 다시 올리거나 원장님께 알려 주세요.';

/** 같은 자리로 볼 세로 겹침(IoU) 하한 */
export const SAME_REGION_IOU = 0.5;

/** 관문이 보는 묶음 하나 */
export interface GateBatch {
  draft: OcrDraft;
  evidence: BatchEvidence;
}

/** 주인·쪽 하나의 근거 */
export interface PageNeed {
  /** 묶음마다 본 수의 최댓값 */
  count: number;
  /** 모든 묶음이 낸 잘라 낸 자리 */
  boxes: OcrBox[];
}

/** 주인(합친 id) → 쪽 → 근거 */
export type FigureNeed = Map<string, Map<number, PageNeed>>;

/**
 * 같은 자리인가 — 같은 단이고 세로 겹침이 하한 이상.
 * @param a - 자리
 * @param b - 자리
 * @returns 같으면 true
 */
export function sameRegion(a: OcrBox, b: OcrBox): boolean {
  if (a.column !== b.column) return false;
  const inter = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  const union = Math.max(a.bottom, b.bottom) - Math.min(a.top, b.top);
  return inter > 0 && union > 0 && inter / union >= SAME_REGION_IOU;
}

/**
 * 서로 다른 자리 수(겹치는 것끼리 한 무리).
 * @param boxes - 자리들
 * @returns 무리 수
 */
export function distinctRegions(boxes: readonly OcrBox[]): number {
  const groups: OcrBox[][] = [];
  for (const box of boxes) {
    const hit = groups.filter((g) => g.some((b) => sameRegion(b, box)));
    const merged = [box, ...hit.flat()];
    for (const g of hit) groups.splice(groups.indexOf(g), 1);
    groups.push(merged);
  }
  return groups.length;
}

function batchNeed(draft: OcrDraft, ids: ReadonlyMap<string, string> | undefined): FigureNeed {
  const mine: FigureNeed = new Map();
  const seen = new Set<string>();
  for (const item of draft.items) {
    const id = ids?.get(item.ref);
    const key = JSON.stringify(item);
    if (!id || seen.has(key)) continue;
    seen.add(key);
    const pages = mine.get(id) ?? new Map<number, PageNeed>();
    const at = (page: number): PageNeed => {
      const had = pages.get(page);
      if (had) return had;
      const fresh: PageNeed = { count: 0, boxes: [] };
      pages.set(page, fresh);
      return fresh;
    };
    for (const page of item.figure_need ?? item.figures.map((f) => f.page)) at(page).count += 1;
    for (const { page, ...box } of item.figures) at(page).boxes.push(box);
    mine.set(id, pages);
  }
  return mine;
}

/**
 * 주인마다 쪽별 근거 — 수는 묶음끼리 최댓값, 자리는 모두 모은다.
 * @param batches - 관문 묶음(입력 차례)
 * @param refIds - 묶음마다 ref → 합친 id
 * @returns 주인 → 쪽 → 근거
 */
export function figureNeedByOwner(batches: readonly GateBatch[], refIds: readonly Map<string, string>[]): FigureNeed {
  const out: FigureNeed = new Map();
  batches.forEach((b, i) => {
    for (const [id, pages] of batchNeed(b.draft, refIds[i])) {
      const all = out.get(id) ?? new Map<number, PageNeed>();
      for (const [page, need] of pages) {
        const prev = all.get(page) ?? { count: 0, boxes: [] };
        all.set(page, { count: Math.max(prev.count, need.count), boxes: [...prev.boxes, ...need.boxes] });
      }
      out.set(id, all);
    }
  });
  return out;
}

/**
 * 본 그림 수 — 묶음마다 본 수의 최댓값과 서로 다른 자리 수 가운데 큰 쪽.
 * @param need - 주인·쪽 하나의 근거
 * @returns 있어야 할 그림 수
 */
export function requiredFigures(need: PageNeed): number {
  return Math.max(need.count, distinctRegions(need.boxes));
}

/**
 * 주인마다 본 그림 수와 초안의 그 주인 그림 수를 쪽마다 견준다.
 * @param need - 주인 → 쪽 → 근거
 * @param draft - 완성된 초안
 * @returns 막는 경고
 */
export function figureWarnings(need: FigureNeed, draft: AutoIngestDraft): AutoIngestWarning[] {
  const owners = new Map([
    ...draft.passages.map((p) => [p.id, { figures: p.figures, target: passageTarget(p) }] as const),
    ...draft.problems.map((q) => [q.id, { figures: q.figures, target: problemTarget(q) }] as const),
  ]);
  return [...need].flatMap(([id, pages]) => [...pages].sort(([a], [b]) => a - b).flatMap(([page, one]) => {
    const n = requiredFigures(one);
    const owner = owners.get(id);
    const got = owner ? owner.figures.filter((f) => f.page === page).length : 0;
    if (got >= n) return [];
    const who = owner ? owner.target.label : `${page}쪽 항목`;
    return [ingestWarning('figure_lost', 'block',
      `${who}에서 ${page}쪽 그림 ${n}개를 봤는데 초안에는 ${got}개뿐이에요(그림 자리를 못 읽었거나 묶음마다 다른 자리를 읽었어요).${HAND_OFF}`,
      owner?.target ?? pageTarget(page))];
  }));
}
