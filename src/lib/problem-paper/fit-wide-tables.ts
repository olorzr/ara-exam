/**
 * 해설 표를 **그려진 실제 폭**으로 단에 맞춘다 (DOM 함수).
 *
 * 답지는 2단이라 해설 한 칸이 좁다(≈278px). 표 자동 배치는 칸마다 글자 최소 폭 + 안쪽 여백을 지켜 단 밖으로 나가므로
 * (한 글자 네모 12칸이면 옆 단을 침범하고 오른쪽 단은 쪽 끝에서 잘린다, 코덱스 1R) 넘치는 표만 `zoom` 으로 줄인다.
 * `zoom` 은 줄인 크기로 자리를 잡아 높이까지 함께 준다.
 *
 * ⚠️ 열 수를 미리 세어 줄이던 방식(2~8R)은 병합 칸·상자 안·칸 안 표·칸마다 붙는 여백에서 차례로 어긋나 걷었다(9R) —
 *    표의 최소 폭은 브라우저만 정확히 안다. 작게 찍히는 것이 옆 단을 덮는 것보다 낫다(축소 하한 없음).
 *    받아들인 한계: 선은 1px 아래로 줄지 않아 한 글자 네모를 수십 칸 늘어놓으면 선 몫만큼 넘친다. 중철 미리보기는 화면에서만
 *    면 전체를 `zoom: 0.5` 로 줄여(print-booklet.css, 인쇄는 1) 표 행 높이가 다시 반올림된다 — 이번 변경 전부터 모든 표·지문에
 *    있던 화면 미리보기의 성질이고 인쇄물과 무관하다(코덱스 12R, 범위 밖).
 */

/** 반올림 여유 — 줄인 뒤에도 1px 안팎 넘치지 않게 조금 더 줄인다 */
const FIT_SLACK = 0.99;

/**
 * 다시 재어 좁히는 횟수 — 선(1px 아래로 안 준다)·글자 맞춤처럼 비율대로 줄지 않는 몫이 있어 한 번 계산한 배율로는
 * 모자랄 때가 있다. 줄인 뒤 **화면에 그려진 폭**을 다시 재 그 비율만큼 더 줄인다.
 */
const FIT_PASSES = 6;

/** 넘친 몫(넘침 비율 − 1)이 이 비율 아래로 줄어야 '더 나은 배율' 로 친다 */
const FIT_PROGRESS = 0.9;

/** 칸 넘침으로 셀 최소 차이(px) — 이보다 작으면 반올림으로 본다 */
const CELL_TOLERANCE_PX = 1;

/** 인쇄 엔진의 측정용 사본 — 여기서 구한 배율이 정본이다 */
const MEASURE_SCOPE = '.a4-measure';

/** 측정용 사본이 구한 배율(자리 폭 + 조각 HTML → 바깥 표마다) — 문서(답지 한 벌)마다 하나, 낱장이 그대로 따라 쓴다 */
export type MeasuredZooms = Map<string, MeasuredTable[]>;

/** 측정용 사본이 표 하나에 정한 것 — 배율과 상자마다 말머리 최소 폭(px, 0 이면 없음) */
export interface MeasuredTable {
  zoom: number;
  labels: number[];
}

/**
 * 이 요소가 인쇄 엔진의 측정용 사본 안에 있는가 — 거기서 구한 배율이 정본이다.
 * @param el - 해설 조각을 그린 요소
 * @returns 측정용 사본이면 true
 */
export function isMeasureCopy(el: HTMLElement): boolean {
  return Boolean(el.closest(MEASURE_SCOPE));
}

/**
 * 요소의 안쪽(여백·선을 뺀) 폭 — **표의 그려진 폭과 같은 좌표**로.
 *
 * ⚠️ 중철 미리보기는 낱장을 `zoom` 으로 줄여 보여 준다. 그려진 폭(getBoundingClientRect)에서 줄이기 전 여백(계산값)을
 *    빼면 좌표가 섞인다(코덱스 10R). 안쪽 폭의 **비율**은 제 좌표에서 구하고(clientWidth·offsetWidth·여백 모두 같은 값),
 *    그려진 폭에 곱한다.
 */
function contentWidth(el: HTMLElement): number {
  if (el.offsetWidth <= 0) return 0;
  const style = getComputedStyle(el);
  const pad = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
  return el.getBoundingClientRect().width * ((el.clientWidth - pad) / el.offsetWidth);
}

/**
 * 표가 실제로 그리는 가로 범위 — 표 상자만이 아니라 칸 밖으로 삐져나온 글자·네모·밑줄까지(코덱스 11R: 표는 꼭 맞아도
 * 칸 안 네모 빈칸이 표 밖으로 62px 나갔다). 배치가 없으면(jsdom) 표 상자 폭이다.
 */
function drawnWidth(table: HTMLTableElement): number {
  const box = table.getBoundingClientRect();
  if (typeof document.createRange !== 'function') return box.width;
  const range = document.createRange();
  range.selectNodeContents(table);
  if (typeof range.getBoundingClientRect !== 'function') return box.width;
  const ink = range.getBoundingClientRect();
  if (!ink || ink.width <= 0) return box.width;
  return Math.max(box.right, ink.right) - Math.min(box.left, ink.left);
}

/** 내용의 가로 범위(글자·네모까지) — 배치가 없으면 null */
function inkWidth(el: Element): number | null {
  if (typeof document.createRange !== 'function') return null;
  const range = document.createRange();
  range.selectNodeContents(el);
  if (typeof range.getBoundingClientRect !== 'function') return null;
  const ink = range.getBoundingClientRect();
  return ink && ink.width > 0 ? ink.width : null;
}

/**
 * 칸 안 내용이 칸보다 넓은 비율 중 가장 큰 것(1 이하면 다 든다) — 표는 단에 들어도 칸 안 네모 빈칸이 옆 칸을 덮을 수
 * 있다(코덱스 11R). 표를 줄이면 칸은 넓어지고(표 폭 100%) 글자는 그대로라 이 비율만큼 더 줄이면 든다.
 */
function cellOverflow(table: HTMLTableElement): number {
  let worst = 1;
  table.querySelectorAll('td, th').forEach((cell) => {
    const ink = inkWidth(cell);
    const box = cell.getBoundingClientRect().width;
    if (ink === null || box <= 0) return;
    const style = getComputedStyle(cell);
    const pad = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    const scale = box / ((cell as HTMLElement).offsetWidth || box);
    const need = ink + pad * scale;
    // 1px 안쪽 차이는 반올림이다 — 세면 멀쩡한 표가 괜히 줄어든다
    if (need > box + CELL_TOLERANCE_PX) worst = Math.max(worst, need / box);
  });
  return worst;
}

/** CSS 문자열 값의 따옴표를 벗긴다(`'〈'` → `〈`) */
function unquote(value: string): string {
  return value.trim().replace(/^(['"])(.*)\1$/, '$2');
}

/** 상자에 말머리 몫으로 단 최소 폭 표시 — 다시 맞출 때 걷는다 */
const LABEL_RESERVED_ATTR = 'data-label-min';

/**
 * 칸 안 상자 말머리(〈조건〉 — CSS `::before` 로 그려 칸 폭 계산에 안 든다)만큼 상자에 최소 폭을 준다(코덱스 13·15R).
 *
 * 좁은 칸에서 말머리가 여러 줄로 접혀 위 글을 덮었다. 표를 줄여서 풀면 나란히 표 격자처럼 칸이 표와 함께 줄어드는 표는
 * 끝없이 작아졌다 — 그래서 말머리는 **칸 폭에 넣고**, 그 때문에 표가 단보다 넓어지면 표 줄이기가 맡는다.
 * 폭은 제 좌표로 구한다(조상 배율로 나눔). 낱장은 이 값을 다시 재지 않고 측정용 사본이 정한 값을 그대로 단다(`applyLabels`).
 * @returns 상자마다 단 최소 폭(px, 0 이면 없음)
 */
function reserveBoxLabels(table: HTMLTableElement): number[] {
  const boxes = labelBoxes(table);
  boxes.forEach(clearLabel);
  // 말머리 폭은 상자 폭과 상관없다 — 모두 재고 나서 **모든** 상자에 단다. 좁은 상자에만 달면 그 칸이 넓어지며 다른 칸이
  // 좁아져 처음엔 넉넉하던 상자의 말머리가 접혔다(코덱스 17R). 지금 넓은 상자에는 최소 폭이 아무 일도 하지 않는다
  const needs = boxes.map((box) => labelNeed(box));
  boxes.forEach((box, i) => { if (needs[i] > 0) setLabel(box, needs[i]); });
  return needs;
}

/** 상자 말머리 한 줄 폭(px, 제 좌표) — 말머리가 없거나 잴 수 없으면 0 */
function labelNeed(box: HTMLElement): number {
  const rect = box.getBoundingClientRect().width;
  if (rect <= 0 || box.offsetWidth <= 0) return 0;
  const label = getComputedStyle(box, '::before');
  if (!label || label.content === 'none' || label.content === '') return 0;
  const style = getComputedStyle(box);
  const probe = document.createElement('span');
  probe.textContent = unquote(style.getPropertyValue('--pb-box-open')) + (box.getAttribute('data-box') ?? '')
    + unquote(style.getPropertyValue('--pb-box-close'));
  probe.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font-size:${label.fontSize};`
    + `font-weight:${label.fontWeight};padding:${label.padding}`;
  // 글자 사이·글꼴을 바꾼 말머리(시험지 디자인)도 같은 폭으로 잰다 — 기본 말머리는 둘 다 물려받은 값이라 그대로다
  if (label.letterSpacing && label.letterSpacing !== 'normal') probe.style.letterSpacing = label.letterSpacing;
  if (label.fontFamily) probe.style.fontFamily = label.fontFamily;
  box.appendChild(probe);
  const scale = rect / box.offsetWidth;
  const need = probe.getBoundingClientRect().width / scale + labelSlack(label, style);
  probe.remove();
  return need > 0 ? Math.ceil(need) : 0;
}

/**
 * 말머리 한 줄 폭 말고 상자에 더 잡을 폭(px).
 * - 상자 안 **흐름에 둔** 말머리(`--pb-box-label-flow: 1` — 수능형 표 칸 안·내신형 상자)는 상자의 안쪽 폭에 놓이므로 좌우
 *   안쪽 여백·테두리와 말머리 자신의 가로 여백을 더한다(최소 폭은 테두리까지 센다). 빼면 최소 폭 상자에서 말머리가
 *   꺾였다(코덱스 12·13·20R)
 * - 왼쪽에 붙은 말머리는 그 거리(`left`)만큼 양옆에 둔다 — 예전 그대로. 놓임새(`position`)로 가르지 말 것: 기본 (가)
 *   말머리는 static 인데 `left: 8px` 이 남아 그만큼 잡아 왔다(코덱스 6R)
 * - ⚠️ 제 폭의 반만큼 왼쪽으로 당긴 말머리(`left: 50%` + `translate(-50%)`)는 가운데라 0 — 계산된 `left` 는 상자 폭의
 *   반이라 그대로 더하면 상자 폭만큼 넓게 잡는다(코덱스 5R)
 */
function labelSlack(label: CSSStyleDeclaration, box: CSSStyleDeclaration): number {
  // 표시는 상속된다 — 그 상자 안 [A] 상자처럼 말머리가 떠 있으면 예전 길로(코덱스 14R)
  if (label.position === 'static' && box.getPropertyValue('--pb-box-label-flow').trim() === '1') {
    const sides = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth']
      .reduce((sum, side) => sum + (parseFloat(box[side as 'paddingLeft']) || 0), 0);
    // 말머리 자신의 가로 여백도 — 내신형은 왼쪽으로 5px 당긴다(코덱스 20R)
    return sides + (parseFloat(label.marginLeft) || 0) + (parseFloat(label.marginRight) || 0);
  }
  return pulledLeft(label.transform) ? 0 : (parseFloat(label.left) || 0) * 2;
}

/** 계산된 변환이 가로로 옮기는가(`matrix(a, b, c, d, tx, ty)`·`matrix3d(… tx, ty, tz, 1)`) */
function pulledLeft(transform: string): boolean {
  const match = /^matrix(3d)?\(([^)]*)\)$/.exec(transform.trim());
  if (!match) return false;
  const values = match[2].split(',').map((v) => parseFloat(v));
  const tx = match[1] ? values[12] : values[4];
  return Number.isFinite(tx) && tx < 0;
}

/** 표 안 상자들(차례가 측정용 사본과 낱장에서 같다) */
function labelBoxes(table: HTMLTableElement): HTMLElement[] {
  return Array.from(table.querySelectorAll<HTMLElement>('blockquote[data-box]'));
}

/** 말머리 몫 최소 폭을 단다 */
function setLabel(box: HTMLElement, width: number): void {
  box.style.setProperty('min-width', `${width}px`);
  box.setAttribute(LABEL_RESERVED_ATTR, '');
}

/** 전에 단 말머리 몫 최소 폭을 걷는다 */
function clearLabel(box: HTMLElement): void {
  if (!box.hasAttribute(LABEL_RESERVED_ATTR)) return;
  box.style.removeProperty('min-width');
  box.removeAttribute(LABEL_RESERVED_ATTR);
}

/** 측정용 사본이 정한 말머리 최소 폭을 그대로 단다(낱장 — 줄여 보이는 화면에서 다시 재면 값이 갈린다, 코덱스 16R) */
function applyLabels(table: HTMLTableElement, labels: readonly number[]): void {
  labelBoxes(table).forEach((box, i) => {
    clearLabel(box);
    if ((labels[i] ?? 0) > 0) setLabel(box, labels[i]);
  });
}

/** 표 하나를 재어 줄이고 정한 것(배율·말머리 최소 폭)을 돌려준다 */
function fitOne(table: HTMLTableElement): MeasuredTable {
  table.style.removeProperty('zoom');
  const labels = reserveBoxLabels(table);
  return { zoom: fitZoom(table), labels };
}

/** 표 하나의 배율을 재어 건다(줄이지 않았으면 1) */
function fitZoom(table: HTMLTableElement): number {
  const parent = table.parentElement;
  if (!parent) return 1;
  const room = contentWidth(parent);
  if (room <= 0) return 1;
  let zoom = 1;
  let best = { zoom: 1, over: Infinity };
  for (let pass = 0; pass <= FIT_PASSES; pass += 1) {
    const over = Math.max(drawnWidth(table) / room, cellOverflow(table));
    if (over <= 1 + 0.5 / room) return zoom;
    // 가장 덜 넘친 배율을 기억한다 — 넘친 몫이 확실히 줄었을 때만 바꾼다(비슷하면 큰 배율을 지킨다)
    if (over - 1 < (best.over - 1) * FIT_PROGRESS) best = { zoom, over };
    if (pass === FIT_PASSES) break;
    zoom *= FIT_SLACK / over;
    table.style.setProperty('zoom', String(zoom));
  }
  // 다 들어가지 못했으면 가장 덜 넘친 배율로 — 줄여도 나아지지 않는 표(칸이 표와 함께 줄어드는 격자)가 끝없이 작아지지
  // 않고(코덱스 15R), 한 번 줄여 줄바꿈이 바뀌어 잠깐 덜 나아진 표도 끝까지 시도한다(17R)
  applyZoom(table, best.zoom);
  return best.zoom;
}

/** 배율을 건다(1 이면 걷는다) */
function applyZoom(table: HTMLTableElement, zoom: number): void {
  if (zoom >= 1) table.style.removeProperty('zoom');
  else table.style.setProperty('zoom', String(zoom));
}

/**
 * `root` 안의 가장 바깥 표마다 제 자리보다 넓으면 그 비율만큼 줄인다(안쪽 표는 바깥 표와 함께 줄어 따로 줄이지 않는다).
 *
 * **측정용 사본**(`.a4-measure` 안)이 재어 구한 배율·말머리 최소 폭을 `key`(조각 HTML)로 `store`(문서마다 하나 — `FitTableScope`)에
 * 기억하고, 낱장의 같은 조각은 그 배율을 그대로 쓴다 —
 * 중철 미리보기는 낱장을 줄여 보여 선의 픽셀 반올림이 달라, 따로 재면 측정과 다른 배율이 나왔다(코덱스 11R). 측정용 사본이
 * 인쇄 엔진에서 먼저 그려진다(같은 커밋에서 문서 앞쪽). 기억이 없으면(엔진 밖) 스스로 잰다.
 * 다시 부르면 처음부터 다시 잰다 — 글꼴이 늦게 와 폭이 바뀌어도 맞는다.
 * @param root - 해설 조각을 그린 요소
 * @param key - 같은 조각을 가리키는 열쇠(조각 HTML)
 * @param store - 문서의 배율 기억(없으면 스스로 잰다)
 */
export function fitWideTables(root: HTMLElement, key?: string, store?: MeasuredZooms): void {
  const tables = Array.from(root.querySelectorAll('table')).filter((t) => !t.parentElement?.closest('table'));
  if (tables.length === 0) return;
  const measuring = isMeasureCopy(root);
  // 자리 폭(제 좌표 — 조상 배율과 상관없다)도 열쇠에 넣는다: 같은 글이 다른 폭에 그려지면 배율이 다르다
  if (key !== undefined) key = `${Math.round(root.clientWidth)}|${key}`;
  const remembered = key !== undefined && store && !measuring ? store.get(key) : undefined;
  if (remembered && remembered.length === tables.length) {
    tables.forEach((table, i) => {
      applyLabels(table, remembered[i].labels);
      applyZoom(table, remembered[i].zoom);
    });
    return;
  }
  const measured = tables.map(fitOne);
  if (key === undefined || !store || !measuring) return;
  // 문서마다 하나라 문서를 닫으면 함께 사라진다 — 상한을 두면 표가 많은 문서에서 앞 조각의 배율이 밀려났다(코덱스 12·13R)
  store.set(key, measured);
}
