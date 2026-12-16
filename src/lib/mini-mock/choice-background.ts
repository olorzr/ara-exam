/**
 * 선지 태그의 배경색 — 정화기(sanitize-problem)는 선지 꾸밈 태그의 `style` 중 `background-color` 를 남기므로, 배경색만 다른 두 선지는
 * 다르게 찍힌다(코덱스 r55). 견줄 글(choiceKey)이 이 표시를 꾸밈 하나(`bg`)로 적는다.
 * 색 값은 적지 않는다 — `#ff0` 과 `yellow` 처럼 같은 색을 다르게 적을 수 있어, 색만 다른 두 선지는 같은 글로 보고 받지 않는다(엄한 쪽).
 * 흰색·투명처럼 종이와 같아 보일 수 있는 값, 글자(#111)를 가리는 어두운 값(밝기 128 미만, 코덱스 r62), 정화기가 어떻게 다룰지 모르는 꼴은 견줄 수 없다(null). sql/138 mini_mock_bg_of 와 같은 식
 */

/** 배경을 말하는 태그인가 */
const BG_WORD_RE = /background/i;
/** style 이라는 이름의 속성(값 없음·따옴표 꼴 상관없이) — 둘 이상이면 브라우저는 첫 것만 남겨, 뒤의 배경이 인쇄에 안 찍힌다(코덱스 r57) */
const STYLE_NAME_RE = /[ \t\n\f\r/]style(?=[ \t\n\f\r/>=]|$)/gi;
/** 큰따옴표로 감싼 style 속성 하나 */
const STYLE_ATTR_RE = /[ \t\n\f\r]style="([^"]*)"/i;
/** 선언 앞뒤 공백 — CSS 공백 다섯 글자만(SQL btrim 과 같다. `trim()` 은 NBSP 까지 걷어 SQL 과 갈린다) */
const EDGE_SPACE_RE = /^[ \t\n\f\r]+|[ \t\n\f\r]+$/g;
/** 선언 이름 — 첫 `:` 앞(앞뒤 공백 걷은 뒤). 값은 첫 `:` 뒤 전부라 줄바꿈이 있어도 SQL 과 같이 나뉜다(코덱스 r58) */
const PROP_RE = /^[a-z-]+$/i;
/** 보이는 배경으로 받는 값 — 16진 3·6자리, 또는 rgb(정수 셋). `rgb` 는 소문자만 — 정화기(sanitize-css COLOR_VALUE_REGEXP)가
 *  소문자 `rgb(` 만 남겨 `RGB(…)` 배경은 인쇄에서 사라진다(코덱스 r56). 정화기가 남기는 값의 부분집합만 받는다 */
const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const RGB_RE = /^rgb\([ \t\n\f\r]*(\d{1,3})[ \t\n\f\r]*,[ \t\n\f\r]*(\d{1,3})[ \t\n\f\r]*,[ \t\n\f\r]*(\d{1,3})[ \t\n\f\r]*\)$/;
/** rgb 한 칸의 최댓값 — 세 칸 다 최댓값(흰색)이면 종이와 같아 보인다 */
const RGB_MAX = 255;
/** 밝기 가중치(정수) — 합이 MIN_BG_LUMA 이상이어야 #111 글자가 읽힌다(칸 평균 128 이상과 같다) */
const LUMA_R = 299;
const LUMA_G = 587;
const LUMA_B = 114;
const MIN_BG_LUMA = 128_000;

/**
 * 여는 태그의 배경색 표시
 * @param token - 여는 태그 조각
 * @returns 'bg'(보이는 배경) · 'none'(배경 없음) · null(견줄 수 없음)
 */
export function backgroundOf(token: string): 'bg' | 'none' | null {
  if (!BG_WORD_RE.test(token)) return 'none';
  if ((token.match(STYLE_NAME_RE) ?? []).length !== 1) return null;
  const style = STYLE_ATTR_RE.exec(token);
  if (!style) return null;
  const values: string[] = [];
  for (const raw of style[1].split(';')) {
    const decl = cssTrim(raw);
    if (decl === '') continue;
    const colon = decl.indexOf(':');
    if (colon < 0) return null;
    const prop = cssTrim(decl.slice(0, colon));
    if (!PROP_RE.test(prop)) return null;
    if (prop.toLowerCase() === 'background-color') values.push(cssTrim(decl.slice(colon + 1)));
    else if (BG_WORD_RE.test(raw)) return null;
  }
  if (values.length !== 1) return null;
  return visibleColor(values[0]) ? 'bg' : null;
}

/**
 * CSS 공백만 앞뒤에서 걷는다
 * @param text - 글
 * @returns 걷은 글
 */
function cssTrim(text: string): string {
  return text.replace(EDGE_SPACE_RE, '');
}

/**
 * 종이와 구별되고 글자(#111)도 읽히는 색인가 — 어두운 배경은 글자를 가려 두 선지가 다르게 적혀도 인쇄에서 못 읽는다(코덱스 r62).
 * 밝기는 정수로만 센다(299·587·114 가중 합) — SQL mini_mock_bg_of 와 글자 그대로 같은 답
 * @param value - 색 값
 * @returns 보이고 읽히면 true
 */
function visibleColor(value: string): boolean {
  const rgb = rgbOf(value);
  if (!rgb || rgb.some((n) => n > RGB_MAX) || rgb.every((n) => n === RGB_MAX)) return false;
  return rgb[0] * LUMA_R + rgb[1] * LUMA_G + rgb[2] * LUMA_B >= MIN_BG_LUMA;
}

/**
 * 받는 꼴의 색 값 → rgb 세 칸(16진 3자리는 칸마다 ×17)
 * @param value - 색 값
 * @returns rgb, 모르는 꼴이면 null
 */
function rgbOf(value: string): number[] | null {
  if (HEX_RE.test(value)) {
    const hex = value.slice(1);
    const short = hex.length === 3;
    return [0, 1, 2].map((i) => (short ? parseInt(hex[i], 16) * 17 : parseInt(hex.slice(i * 2, i * 2 + 2), 16)));
  }
  const rgb = RGB_RE.exec(value);
  return rgb ? rgb.slice(1, 4).map(Number) : null;
}
