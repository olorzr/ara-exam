/**
 * OMR 좌표 판정의 모서리 표식 쪽(순수 함수) — `omr-layout-usable.ts` 에서 300줄 상한으로 뗐다.
 *
 * ⚠️ 관리자센터 mig639 `public.problem_paper_omr_layout_usable` 의 표식 검사 · 표식 사각형 품기 검사와 **1:1 거울**이다.
 *    한쪽을 바꾸면 다른 쪽도 바꾼다.
 */

import { add, cmp, dec, HALF, mul, sub, ZERO, type Dec } from './exact-decimal';

/** 모서리 표식 이름 — 하나씩 */
const MARKER_IDS = new Set(['tl', 'tr', 'bl', 'br']);
/** 표식 차례 — 시계 방향(tl→tr→br→bl) */
const MARKER_ORDER = ['tl', 'tr', 'br', 'bl'] as const;
/** 코덱스 19R — 표식 크기 하한(mm) · 표식 사각형 외적 하한(mm², 운영 약 53,000). SQL 과 같다 */
const MARKER_MIN_MM = 1, MARKER_MIN_CROSS = dec(100);
/**
 * 코덱스 20~23R — 표식 넓이는 쪽 넓이 대비 size² ≥ 0.0001 · 2·size² ≤ 0.008. 관리자센터 인식기는 **올린 사진** 넓이의
 * 0.00005~0.01 인 덩어리만(열림 뒤 넓이로) 표식으로 본다 — 0.0001 × 종이 몫 `SCAN_PAPER_MIN_FILL` 0.55 = 0.00005 × 열림
 * 여유 `MARKER_OPEN_SLACK` 1.1(0.000075 이던 때 여백 15% 사진에서 2.17mm 표식을, 종이 몫 0.5 에서는 3° 기운 사진의 2.5mm
 * 네모를 못 찾았고, 인식기 하한을 0.00004 로 낮추니 여백 얼룩을 표식으로 뽑았다). 0.55 는 정면 사진 기준이고 비스듬한 사진은
 * 0.7 이 필요하다(24R). 운영 최소 0.0001002. SQL 과 같다
 */
const MARKER_AREA_MIN = dec(0.0001), MARKER_AREA_MAX = dec(0.008), TWO = dec(2);
/** 표식 네모의 바깥 끝 배수 — 왼쪽 위 = x − size·0.5, 오른쪽 아래 = x + size·1.5(한 변 2·size, SQL 과 같다) */
const MARKER_FAR = dec(1.5);

/** 정확한 십진수 한 점 */
export interface DecPoint { x: Dec; y: Dec }

/** 쪽 크기 — 검사를 지난 뒤에만 부른다 */
export interface Page { width: Dec; height: Dec }

/** 칸 묶음을 감싼 네모(반지름까지) */
export interface Rect { x0: Dec; x1: Dec; y0: Dec; y1: Dec }

/**
 * 객체인가(배열 제외)
 * @param value - 아무 값
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * jsonb 숫자면 그 값, 아니면 null — SQL `omr_layout_number` 와 같다
 * @param value - 아무 값
 */
export function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * 숫자이고 min 이상인가
 * @param value - 아무 값
 * @param min - 하한(포함)
 */
export function atLeast(value: unknown, min: number): boolean {
  const n = num(value);
  return n !== null && n >= min;
}

/** 이웃한 세 점의 외적 — (b − a) × (c − b) */
function turn(a: DecPoint, b: DecPoint, c: DecPoint): Dec {
  return sub(mul(sub(b.x, a.x), sub(c.y, b.y)), mul(sub(b.y, a.y), sub(c.x, b.x)));
}

/** 표식 중심이 tl→tr→br→bl 차례로 넉넉히 볼록한가 — 외적 넷이 하한 이상(코덱스 6·19R, SQL 과 같다) */
function markersConvex(pts: DecPoint[]): boolean {
  return pts.every((a, i) => cmp(turn(a, pts[(i + 1) % 4], pts[(i + 2) % 4]), MARKER_MIN_CROSS) >= 0);
}

/**
 * 표식이 덮는 네모. ⚠️ 저장된 size 는 인쇄된 막대의 짧은 변이라(2.5 × 5mm 막대 = size 2.5, 코덱스 12R) 중심에서 사방 size 로
 * 본다. 쪽 안 검사(13R)와 겹침 검사(11R)가 같은 네모를 쓴다. SQL 과 같은 네모.
 */
function markerRect(x: number, y: number, size: number): Rect {
  const [dx, dy, ds] = [dec(x), dec(y), dec(size)];
  const near = mul(ds, HALF);
  const far = mul(ds, MARKER_FAR);
  return { x0: sub(dx, near), x1: add(dx, far), y0: sub(dy, near), y1: add(dy, far) };
}

/** 표식 크기가 쪽 넓이에 맞나 — 1mm 표식은 A4 스캔에서 하나도 못 찾았다(코덱스 20R, 관리자센터 detectMarkerQuad) */
function markerSizeFits(s: Dec, p: Page): boolean {
  const [s2, area] = [mul(s, s), mul(p.width, p.height)];
  return cmp(s2, mul(MARKER_AREA_MIN, area)) >= 0 && cmp(mul(TWO, s2), mul(MARKER_AREA_MAX, area)) <= 0;
}

/** 표식 하나가 쪽에 맞으면 그 네모, 아니면 null — 크기 하한 · 쪽 넓이 대비 크기 · 네모가 통째로 쪽 안(코덱스 9·13R) */
function markerRectInPage(m: Record<string, unknown>, page: Page): Rect | null {
  const [x, y] = [num(m.x), num(m.y)];
  if (x === null || y === null || !atLeast(m.size, MARKER_MIN_MM)) return null;
  const size = m.size as number;
  if (!markerSizeFits(dec(size), page)) return null;
  const r = markerRect(x, y, size);
  const inside = cmp(r.x0, ZERO) >= 0 && cmp(r.y0, ZERO) >= 0 && cmp(r.x1, page.width) <= 0 && cmp(r.y1, page.height) <= 0;
  return inside ? r : null;
}

/** 쓸 수 있는 표식 넷 — 중심(tl→tr→br→bl 차례)과 표식 네모 */
export interface Markers { centers: DecPoint[]; rects: Rect[] }

/**
 * 표식 넷 — tl/tr/bl/br 하나씩, 네모가 통째로 쪽 안, 중심(x + size × 0.5)이 그 차례의 볼록 사각형. 못 쓰면 null.
 * @param markers - `layout.alignment_markers`(모양을 믿을 수 없다)
 * @param page - 쪽 크기
 */
export function markersUsable(markers: unknown, page: Page): Markers | null {
  if (!Array.isArray(markers) || markers.length !== 4) return null;
  const centers = new Map<string, DecPoint>();
  const rects: Rect[] = [];
  for (const m of markers) {
    if (!isRecord(m) || typeof m.id !== 'string' || !MARKER_IDS.has(m.id)) return null;
    const rect = markerRectInPage(m, page);
    if (!rect) return null;
    const half = mul(dec(m.size as number), HALF);
    centers.set(m.id, { x: add(dec(m.x as number), half), y: add(dec(m.y as number), half) });
    rects.push(rect);
  }
  if (centers.size !== 4) return null;
  const ordered = MARKER_ORDER.map((id) => centers.get(id) as DecPoint);
  return markersConvex(ordered) ? { centers: ordered, rects } : null;
}

/** 네모의 네 귀 */
const cornersOf = (r: Rect): DecPoint[] => [
  { x: r.x0, y: r.y0 }, { x: r.x1, y: r.y0 }, { x: r.x1, y: r.y1 }, { x: r.x0, y: r.y1 },
];

/**
 * 칸 격자 네모가 전부 표식 중심 사각형 안인가(경계 포함, 코덱스 21R) — 변 tl→tr→br→bl 마다 (다음 − 이 점) × (귀 − 이 점) ≥ 0.
 * 볼록하기만 하면 아래 두 표식이 9mm 떨어진 가는 사다리꼴도 지나갔는데, 그 사각형을 보통 사진에 펴면 원근 변환의 분모가
 * 쪽 안에서 0 을 지나 칠한 칸을 흰 바탕에서 읽었다. 사각형이 볼록하니 네 귀가 안이면 네모 전체가 안이다. SQL 과 같다.
 * @param centers - `markersUsable` 의 중심(tl→tr→br→bl)
 * @param rects - 답안 묶음 · 출결번호 · 이름 칸 네모(반지름까지)
 */
export function rectsInsideQuad(centers: DecPoint[], rects: Rect[]): boolean {
  return rects.every((r) => cornersOf(r).every((c) => centers.every((p, i) => {
    const q = centers[(i + 1) % 4];
    return cmp(sub(mul(sub(q.x, p.x), sub(c.y, p.y)), mul(sub(q.y, p.y), sub(c.x, p.x))), ZERO) >= 0;
  })));
}

/** 제곱 */
const sq = (d: Dec): Dec => mul(d, d);
/** 가장 큰 값 */
const maxOf = (...ds: Dec[]): Dec => ds.reduce((a, b) => (cmp(a, b) >= 0 ? a : b));

/**
 * 표식마다 제 쪽 귀에서 **어느 칸보다도 가까운가**(코덱스 Ara-system 45R) — 칸 네모(반지름까지)의 가장 가까운 점까지의 거리 ≥ 표식
 * 중심까지의 거리(제곱으로 견준다 — 반올림 없음, 같으면 된다). 관리자센터 인식기는 사진 귀마다 가장 가까운 표식 모양 덩어리를 표식으로
 * 뽑아, 왼쪽 아래 표식이 귀에서 멀리(15, 60) 있는 양식은 그보다 귀에 가까운 칸의 칠한 자리를 표식으로 뽑고 빈 답안으로 읽었다.
 * 운영 양식 17개의 가장 작은 비는 1.71 이다(2026-12-06). 비율에 여유를 두지 않은 까닭: 겹침 검사의 경계 사례(표식 바로 옆 칸)를
 * 그대로 두려고(운영 양식은 넉넉히 지난다). 사진의 테두리·기울기 여유는 표식 크기 규칙(`SCAN_PAPER_MIN_FILL`)이 맡는다. SQL 과 같다.
 * @param centers - `markersUsable` 의 중심(tl→tr→br→bl)
 * @param page - 쪽 크기
 * @param rects - 답안 묶음 · 출결번호 · 이름 칸 네모(반지름까지)
 */
export function markersNearestCorners(centers: DecPoint[], page: Page, rects: Rect[]): boolean {
  const corners: DecPoint[] = [
    { x: ZERO, y: ZERO }, { x: page.width, y: ZERO }, { x: page.width, y: page.height }, { x: ZERO, y: page.height },
  ];
  return corners.every((k, i) => {
    const m = centers[i];
    const marker = add(sq(sub(m.x, k.x)), sq(sub(m.y, k.y)));
    return rects.every((r) => {
      const dx = maxOf(sub(r.x0, k.x), ZERO, sub(k.x, r.x1));
      const dy = maxOf(sub(r.y0, k.y), ZERO, sub(k.y, r.y1));
      return cmp(add(sq(dx), sq(dy)), marker) >= 0;
    });
  });
}

