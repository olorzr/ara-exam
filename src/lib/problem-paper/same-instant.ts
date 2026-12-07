/**
 * 시각 글자(timestamptz) → 마이크로초. `Date.parse` 는 밀리초까지라 같은 밀리초 안의 두 판을 같다고 본다(코덱스 5·47R).
 * 날짜와 시각 사이는 `T`(PostgREST·jsonb) 와 띄어쓰기(Postgres 글자) 둘 다 받는다.
 * @param value - 시각 글자
 * @returns 마이크로초, 못 읽으면 null
 */
export function toMicros(value: string): number | null {
  const m = /^(.*[T ]\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(.*)$/.exec(value);
  if (!m) return null;
  const base = Date.parse(m[1] + m[3]);
  return Number.isFinite(base) ? base * 1000 + Number((m[2] ?? '').padEnd(6, '0')) : null;
}

/**
 * 두 판이 같은 시각인가 — 글자가 같으면 같고, 아니면 마이크로초까지 견준다(같은 값의 다른 표기).
 * @param a - 판 글자
 * @param b - 판 글자
 * @returns 같은 순간이면 true
 */
export function sameInstant(a: string, b: string): boolean {
  if (a === b) return true;
  const ta = toMicros(a);
  return ta !== null && ta === toMicros(b);
}
