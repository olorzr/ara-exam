/**
 * 정확한 십진수 — OMR 좌표 판정을 PostgreSQL numeric 과 같은 답으로 내려고 쓴다(코덱스 8·9R).
 *
 * 관리자센터 mig639 `problem_paper_omr_layout_usable` 는 jsonb 숫자를 numeric(정확한 십진수)으로 계산한다. 앱 거울을
 * 부동소수로 계산하면 122.8 − 1.4 가 121.39999… 가 되어 맞닿은 묶음을 겹침으로 읽고, 반올림으로 덮으면 반올림 경계
 * (0.9999995 − 1)에서 다시 갈린다. 그래서 값을 **소수 표기 그대로** 정수 계수 × 10^지수 로 바꿔 더하기·빼기·곱하기만
 * 한다(나누기는 없다 — 절반은 × 0.5). 좌표 판정에는 그 셋이면 된다.
 *
 * ⚠️ 입력은 JSON 이 준 double 이고 `String(n)` 으로 소수 표기를 얻는다 — 관리자센터는 좌표를 JS `JSON.stringify` 로
 *    저장하므로 jsonb 글자와 그 표기가 같다. 17자리를 넘는 손 입력 jsonb 만 SQL 과 갈릴 수 있다(받아들인 한계).
 */

/** 계수 × 10^지수 */
export interface Dec {
  c: bigint;
  e: number;
}

/**
 * double → 정확한 십진수(`String(n)` 의 소수 표기 그대로).
 * @param n - 유한한 수
 */
export function dec(n: number): Dec {
  const [mantissa, expPart] = String(n).toLowerCase().split('e');
  const exp = expPart ? Number(expPart) : 0;
  const negative = mantissa.startsWith('-');
  const body = negative ? mantissa.slice(1) : mantissa;
  const [whole, frac = ''] = body.split('.');
  const c = BigInt(`${whole}${frac}`);
  return { c: negative ? -c : c, e: exp - frac.length };
}

/** BigInt 10 — 빌드 대상이 ES2020 아래라 `10n` 글자를 못 쓴다 */
const TEN = BigInt(10);

function align(a: Dec, b: Dec): [bigint, bigint, number] {
  const e = Math.min(a.e, b.e);
  return [a.c * TEN ** BigInt(a.e - e), b.c * TEN ** BigInt(b.e - e), e];
}

/** a + b */
export function add(a: Dec, b: Dec): Dec {
  const [x, y, e] = align(a, b);
  return { c: x + y, e };
}

/** a − b */
export function sub(a: Dec, b: Dec): Dec {
  const [x, y, e] = align(a, b);
  return { c: x - y, e };
}

/** a × b */
export function mul(a: Dec, b: Dec): Dec {
  return { c: a.c * b.c, e: a.e + b.e };
}

/** a 와 b 를 견준다 — 작으면 음수, 같으면 0, 크면 양수 */
export function cmp(a: Dec, b: Dec): number {
  const [x, y] = align(a, b);
  if (x === y) return 0;
  return x < y ? -1 : 1;
}

/** 0 */
export const ZERO: Dec = { c: BigInt(0), e: 0 };
/** 0.5 — 표식 크기의 절반(중심) */
export const HALF: Dec = { c: BigInt(5), e: -1 };
