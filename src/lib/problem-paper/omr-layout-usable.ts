/**
 * OMR 양식 좌표가 문제지 채점에 쓸 수 있는가 (순수 함수).
 *
 * ⚠️ 관리자센터 mig639 `public.problem_paper_omr_layout_usable` 의 **1:1 거울**이다 — 성적 등록이 고른 카드를 붙일 때
 *    그 함수로 다시 보고, 못 쓰면 422 `omr_template_unusable` 로 거절한다. 여기가 더 느슨하면 선생님이 고를 수 있는
 *    카드를 등록이 거절하고(코덱스 1R), 더 좁으면 붙일 수 있는 카드가 목록에서 빠진다. 한쪽을 바꾸면 다른 쪽도 바꾼다.
 */

import { add, cmp, dec, mul, sub, ZERO, type Dec } from './exact-decimal';
import {
  atLeast, isRecord, markersNearestCorners, markersUsable, num, rectsInsideQuad, type Page, type Rect,
} from './omr-layout-markers';

/** 문제지 객관식은 ①~⑤ 다 · 보기는 10칸까지(상한이 없으면 한 장이 수십억 번 재는 스캔이 된다, 코덱스 18R) — SQL 과 같다 */
const REQUIRED_OPTIONS = 5, MAX_ANSWER_OPTIONS = 10;
/** 칸 반지름 하한(mm) — 스캐너 표본 간격(mm 당 4px)보다 작으면 칸에 화소가 안 들어 칠해도 빈칸으로 읽는다(= 2px, 코덱스 18R) */
export const OMR_MIN_RADIUS_MM = 0.5;
/** 출결번호 자리 수 — 학생 매칭이 네 자리로만 찾는다(관리자센터 studentMatch.ts, 코덱스 4R) */
const STUDENT_DIGITS = 4;
/** 출결번호 한 자리의 보기 수 — 0~9 열 칸(9 칸이면 숫자 9 를 못 읽는다) */
const STUDENT_DIGIT_OPTIONS = 10;
/** 문항 수 상한 — SQL 이 generate_series 를 묶으려고 둔 값과 같다 */
const MAX_LAYOUT_QUESTIONS = 1000;
/** 쪽 한 변 상한(mm) — 스캐너가 mm 당 4px 로 펴서 큰 쪽은 거대한 버퍼를 잡는다(운영 최대 297, 코덱스 17R). SQL 과 같다 */
export const OMR_PAGE_MAX_MM = 500;
/** 코덱스 19R — 인쇄 칸 크기 상한(인식기 고리 창). SQL 과 같다 */
const BUBBLE_SIZE_MAX_MM = 10;
/** 이름 칸 글자 수 상한 · 자모 칸 상한(겹자모까지 다 둔 종성이 27) — SQL 과 같다 */
const NAME_MAX_DIGITS = 10, NAME_MAX_OPTIONS = 27;
/** 이름 칸 한 글자의 세 줄 — 스캐너가 이 셋을 다 읽는다(관리자센터 bubbleDetection.ts) */
const NAME_COLUMNS = ['choseong', 'jungseong', 'jongseong'] as const;

const positive = (value: unknown): boolean => (num(value) ?? 0) > 0;
const pageSide = (value: unknown): boolean => positive(value) && (value as number) <= OMR_PAGE_MAX_MM;
const radiusOk = (value: unknown): boolean => atLeast(value, OMR_MIN_RADIUS_MM);
/** 인쇄 칸 크기(선택) — 있으면 가로·세로 0 초과 `BUBBLE_SIZE_MAX_MM` 이하 */
const bubbleSizeOk = (v: unknown): boolean =>
  v === undefined || v === null || (isRecord(v) && [v.w, v.h].every((n) => positive(n) && (n as number) <= BUBBLE_SIZE_MAX_MM));

/** 정수이고 min~max 안인가 */
const intIn = (value: unknown, min: number, max: number): boolean => {
  const n = num(value);
  return n !== null && Number.isInteger(n) && n >= min && n <= max;
};

/** 좌표 한 점 — x · y 가 숫자 */
function isPoint(value: unknown): boolean {
  return isRecord(value) && num(value.x) !== null && num(value.y) !== null;
}

/** 정수 배 — k × step */
const times = (k: number, step: number): Dec => mul(dec(k), dec(step));

/** 이웃한 칸이 겹치지 않는 간격인가 — 간격 ≥ 지름(맞닿음은 된다, 코덱스 8R) */
const spaced = (step: Dec, radius: Dec): boolean => cmp(step, add(radius, radius)) >= 0;

/** 버블 묶음의 끝(중심)과 반지름으로 감싼 네모 — 반지름까지 쪽 안이면 그 네모, 아니면 null(정확한 십진수, 코덱스 8·9R) */
function rectInPage(x0: Dec, x1: Dec, y0: Dec, y1: Dec, r: Dec, page: Page): Rect | null {
  const rect = { x0: sub(x0, r), x1: add(x1, r), y0: sub(y0, r), y1: add(y1, r) };
  const inside = cmp(rect.x0, ZERO) >= 0 && cmp(rect.x1, page.width) <= 0
    && cmp(rect.y0, ZERO) >= 0 && cmp(rect.y1, page.height) <= 0;
  return inside ? rect : null;
}

/** 두 네모가 겹치는가 — 변이 맞닿기만 하면 겹침이 아니다(SQL 의 `p.x0 < q.x1 AND q.x0 < p.x1 AND …`) */
const overlaps = (a: Rect, b: Rect): boolean => cmp(a.x0, b.x1) < 0 && cmp(b.x0, a.x1) < 0 && cmp(a.y0, b.y1) < 0 && cmp(b.y0, a.y1) < 0;

/** 출결번호 칸을 감싼 네모 — 못 쓰면 null */
function studentGridRect(grid: unknown, page: Page): Rect | null {
  if (!isRecord(grid)) return null;
  if (num(grid.digits) !== STUDENT_DIGITS || num(grid.options) !== STUDENT_DIGIT_OPTIONS) return null;
  if (!radiusOk(grid.bubble_radius) || !positive(grid.col_step) || !positive(grid.row_step)) return null;
  if (!isPoint(grid.first_bubble)) return null;
  const first = grid.first_bubble as { x: number; y: number };
  const digitX = grid.digit_x;
  let xs: Dec[];
  if (digitX === undefined || digitX === null) {
    xs = [dec(first.x), add(dec(first.x), times(STUDENT_DIGITS - 1, grid.col_step as number))];
  } else {
    if (!Array.isArray(digitX) || digitX.length < STUDENT_DIGITS) return null;
    if (!digitX.every((x) => num(x) !== null)) return null;
    // 스캐너는 자리 수만큼 앞에서부터 digit_x[d] 를 쓴다(bubbleDetection.ts)
    xs = (digitX as number[]).slice(0, STUDENT_DIGITS).map(dec);
  }
  xs.sort(cmp);
  const [r, y0] = [dec(grid.bubble_radius as number), dec(first.y)];
  const y1 = add(y0, times(STUDENT_DIGIT_OPTIONS - 1, grid.row_step as number));
  const rect = rectInPage(xs[0], xs[xs.length - 1], y0, y1, r, page);
  return rect && studentGridSpaced(grid, xs, r) ? rect : null;
}

/**
 * 출결번호 칸끼리 겹치지 않는가(코덱스 8R) — 줄 간격 ≥ 지름, 자리 간격 ≥ 지름. digit_x 가 있으면 정렬한 이웃끼리 본다
 * (두 자리가 같은 x 면 한 표시를 두 자리로 읽는다 — 1234 → 1134)
 * @param sorted - 읽는 자리의 x(오름차순)
 */
function studentGridSpaced(grid: Record<string, unknown>, sorted: Dec[], r: Dec): boolean {
  if (!spaced(dec(grid.row_step as number), r)) return false;
  if (grid.digit_x === undefined || grid.digit_x === null) return spaced(dec(grid.col_step as number), r);
  return sorted.every((x, i) => i === 0 || spaced(sub(x, sorted[i - 1]), r));
}

/** 답안 칸 공통 값 — 묶음마다 쪽 안인지 재는 데 쓴다 */
interface AnswerShape { questions: number; options: number; radius: Dec; page: Page }

/** 묶음 하나 — 번호 범위와 칸을 감싼 네모 */
interface GroupBox { range: [number, number]; rect: Rect }

/**
 * 묶음 하나 — 정수 1 ≤ from ≤ to ≤ 문항 수이고 좌표가 있고 버블이 반지름까지 쪽 안이면 범위와 네모, 아니면 null.
 * 스캐너 좌표: cx = first.x + 보기 순번 × col_step, cy = first.y + (번호 − from) × row_step.
 */
function groupBox(group: unknown, shape: AnswerShape): GroupBox | null {
  if (!isRecord(group)) return null;
  const from = num(group.from);
  const to = num(group.to);
  if (from === null || from < 1 || to === null || to < from) return null;
  if (!Number.isInteger(from) || !Number.isInteger(to) || to > shape.questions) return null;
  const drawable = positive(group.col_step) && positive(group.row_step) && isPoint(group.first_bubble);
  if (!drawable) return null;
  // 칸 간격은 쪽 한 변 이하 — 한 줄짜리 묶음의 줄 간격도 인식기 고리 크기에 든다(코덱스 19R)
  if (cmp(dec(group.col_step as number), shape.page.width) > 0 || cmp(dec(group.row_step as number), shape.page.height) > 0) return null;
  const first = group.first_bubble as { x: number; y: number };
  const [fx, fy] = [dec(first.x), dec(first.y)];
  const x1 = add(fx, times(shape.options - 1, group.col_step as number));
  const y1 = add(fy, times(to - from, group.row_step as number));
  const rect = rectInPage(fx, x1, fy, y1, shape.radius, shape.page);
  if (!rect) return null;
  // 보기끼리·줄끼리 겹치지 않는다(코덱스 8R) — 한 줄짜리 묶음은 줄 간격을 안 쓴다
  if (!spaced(dec(group.col_step as number), shape.radius)) return null;
  if (to > from && !spaced(dec(group.row_step as number), shape.radius)) return null;
  return { range: [from, to], rect };
}

/** 묶음·출결번호·이름 칸·표식이 같은 자리를 덮지 않는가(코덱스 7·10·11R — 같은 구역을 두 번 읽지 않게) */
const noSharedBubbles = (rects: Rect[]): boolean => rects.every((a, i) => rects.slice(i + 1).every((b) => !overlaps(a, b)));

/** 묶음이 1..문항 수를 빠짐없이 한 번씩 덮는가 — 칸 수 합 = 문항 수(겹침 없음), 서로 다른 번호 수 = 문항 수(빠짐 없음) */
function coversEveryQuestionOnce(ranges: [number, number][], questions: number): boolean {
  const seen = new Set<number>();
  let total = 0;
  for (const [from, to] of ranges) {
    total += to - from + 1;
    for (let n = from; n <= to; n += 1) seen.add(n);
  }
  return total === questions && seen.size === questions;
}

/** 두 네모를 감싼 네모 */
function unionRect(a: Rect | null, b: Rect): Rect {
  if (!a) return b;
  const lo = (p: Dec, q: Dec): Dec => (cmp(p, q) <= 0 ? p : q);
  const hi = (p: Dec, q: Dec): Dec => (cmp(p, q) >= 0 ? p : q);
  return { x0: lo(a.x0, b.x0), x1: hi(a.x1, b.x1), y0: lo(a.y0, b.y0), y1: hi(a.y1, b.y1) };
}

/**
 * 이름 칸(선택) — 없으면 'none', 못 쓰면 null, 쓸 수 있으면 칸 전체를 감싼 네모(코덱스 10R — `name_grid: {}` 가 지나가
 * 스캐너가 스캔마다 죽었다). SQL 과 같은 규칙: 글자 수 1~10 · 자모 칸 1~27 정수, 칸이 쪽 안, 줄 간격 ≥ 지름,
 * 한 글자 안 세 줄이 서로 겹치지 않고 한 글자 폭(col_step) 안(그러면 이웃 글자와도 안 겹친다).
 */
function nameGridRect(grid: unknown, page: Page): Rect | null | 'none' {
  if (grid === undefined || grid === null) return 'none';
  if (!isRecord(grid) || !intIn(grid.digits, 1, NAME_MAX_DIGITS)) return null;
  if (!radiusOk(grid.bubble_radius) || !positive(grid.col_step)) return null;
  const r = dec(grid.bubble_radius as number);
  const span = times((grid.digits as number) - 1, grid.col_step as number);
  const xs: Dec[] = [];
  let box: Rect | null = null;
  for (const key of NAME_COLUMNS) {
    const col = grid[key];
    if (!isRecord(col) || !intIn(col.options, 1, NAME_MAX_OPTIONS) || !positive(col.row_step)) return null;
    if (!isPoint(col.first_bubble)) return null;
    const options = col.options as number;
    if (options > 1 && !spaced(dec(col.row_step as number), r)) return null;
    const first = col.first_bubble as { x: number; y: number };
    const [fx, fy] = [dec(first.x), dec(first.y)];
    const rect = rectInPage(fx, add(fx, span), fy, add(fy, times(options - 1, col.row_step as number)), r, page);
    if (!rect) return null;
    xs.push(fx);
    box = unionRect(box, rect);
  }
  xs.sort(cmp);
  if (!xs.every((x, i) => i === 0 || spaced(sub(x, xs[i - 1]), r))) return null;
  const width = add(sub(xs[xs.length - 1], xs[0]), add(r, r));
  return cmp(width, dec(grid.col_step as number)) <= 0 ? box : null;
}

/**
 * 답안 칸 — 쓸 수 있으면 묶음 네모들, 못 쓰면 null
 * @param fixed - 묶음과 겹치면 안 되는 칸(출결번호 · 있으면 이름 칸 · 표식 넷)
 */
function answerGridRects(grid: unknown, page: Page, fixed: Rect[]): Rect[] | null {
  if (!isRecord(grid)) return null;
  if (!atLeast(grid.questions, 1) || !intIn(grid.options, REQUIRED_OPTIONS, MAX_ANSWER_OPTIONS) || !radiusOk(grid.bubble_radius)) return null; // 보기 정수(6R)
  const questions = num(grid.questions) ?? 0;
  if (!Number.isInteger(questions) || questions > MAX_LAYOUT_QUESTIONS || !bubbleSizeOk(grid.bubble_size)) return null;
  if (!Array.isArray(grid.groups) || grid.groups.length < 1) return null;
  const shape: AnswerShape = { questions, options: grid.options as number, radius: dec(grid.bubble_radius as number), page };
  const boxes = grid.groups.map((g) => groupBox(g, shape));
  if (boxes.some((b) => b === null)) return null;
  const ok = boxes as GroupBox[];
  if (!coversEveryQuestionOnce(ok.map((b) => b.range), questions)) return null;
  const rects = ok.map((b) => b.rect);
  return noSharedBubbles([...fixed, ...rects]) ? rects : null;
}

/**
 * 스캐너가 읽는 칸이 다 있는가 — 쪽 크기 · 표식 넷(볼록, 쪽 안) · 출결번호 칸 · 답안 칸(보기 정수 다섯 이상, 1..문항 수를
 * 한 번씩) · 칸이 반지름까지 쪽 안 · 묶음·출결번호·이름 칸·표식(인쇄 막대 네모)이 서로 안 겹침 · 격자 안 간격 ≥ 지름 ·
 * 칸 격자가 전부 표식 중심 사각형 안(코덱스 21R) · 표식마다 제 쪽 귀에서 어느 칸보다 확실히 가까움(코덱스 Ara-system 45R).
 * 정확한 십진수로 견준다(`exact-decimal.ts`). 이름 칸만 있는 신입생 테스트용 카드는 출결번호 칸이 없어 거짓이다.
 * @param layout - `omr_templates.layout`(모양을 믿을 수 없다)
 */
export function omrLayoutUsable(layout: unknown): boolean {
  if (!isRecord(layout)) return false;
  const page = layout.page_size;
  if (!isRecord(page) || !pageSide(page.width) || !pageSide(page.height)) return false;
  const size: Page = { width: dec(page.width as number), height: dec(page.height as number) };
  const markers = markersUsable(layout.alignment_markers, size);
  if (!markers) return false;
  const student = studentGridRect(layout.student_number_grid, size);
  const name = nameGridRect(layout.name_grid, size);
  if (student === null || name === null) return false;
  const grids = [student, ...(name === 'none' ? [] : [name])];
  const groups = answerGridRects(layout.answer_grid, size, [...markers.rects, ...grids]);
  if (groups === null) return false;
  const cells = [...grids, ...groups];
  return rectsInsideQuad(markers.centers, cells) && markersNearestCorners(markers.centers, size, cells);
}
