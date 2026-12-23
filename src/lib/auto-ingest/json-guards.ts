/**
 * JSON 값 검사 조각 — sql/145 의 auto_ingest_keys_ok·num·str·strs·figures_ok 와 1:1 거울.
 * 전부 어떤 값이 와도 던지지 않고 참·거짓만 낸다.
 */
import { DRAFT_LIMITS, type DraftFigure } from './types';

/** 소문자 uuid(SQL auto_ingest_uuid_re 와 같다) */
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 배열이 아닌 객체인가 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 필요한 열쇠가 다 있고, 허용 목록 밖의 열쇠가 없는가(null 이 될 수 있는 칸도 열쇠는 있어야 한다) */
export function keysOk(
  value: unknown,
  allowed: readonly string[],
  required: readonly string[] = allowed,
): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  if (!required.every((k) => Object.prototype.hasOwnProperty.call(value, k))) return false;
  return Object.keys(value).every((k) => allowed.includes(k));
}

/** lo..hi 안의 수(int 면 정수만) */
export function numIn(value: unknown, lo: number, hi: number, int: boolean): value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  if (int && !Number.isInteger(value)) return false;
  return value >= lo && value <= hi;
}

/** 배점 소수 자리 상한 — 은행 칸 NUMERIC(5,2) */
export const POINTS_DECIMALS = 2;

/**
 * 배점으로 받는 수인가 — lo..hi 안이고 소수 둘째 자리까지(넘으면 저장 때 반올림돼 검수에서 본 값과 달라진다, 코덱스 24R).
 * @param value - 값
 * @param hi - 상한
 * @returns 받으면 true
 */
export function pointsIn(value: unknown, hi: number): value is number {
  return numIn(value, 0, hi, false) && Number(value.toFixed(POINTS_DECIMALS)) === value;
}

/** 글자 수(코드 포인트 — SQL char_length 와 같다) */
export function charLength(text: string): number {
  return [...text].length;
}

/** min..max 글자인 글(re 가 있으면 그 꼴까지) */
export function strIn(value: unknown, min: number, max: number, re?: RegExp): value is string {
  if (typeof value !== 'string') return false;
  const n = charLength(value);
  if (n < min || n > max) return false;
  return re === undefined || re.test(value);
}

/** 글 목록 — items 개까지, 각 min..max 글자 */
export function strsIn(value: unknown, items: number, min: number, max: number): value is string[] {
  return Array.isArray(value) && value.length <= items && value.every((v) => strIn(v, min, max));
}

/** null 이거나 조건을 지키는 값 */
export function nullOr<T>(value: unknown, check: (v: unknown) => v is T): value is T | null {
  return value === null || check(value);
}

/** 그림 자리 [{page,x,y,w,h}] — 20개까지, 쪽 1..pages, 좌표 0~1(가로·세로 0.001 이상) */
export function figuresOk(value: unknown, pages: number): value is DraftFigure[] {
  if (!Array.isArray(value) || value.length > DRAFT_LIMITS.figures) return false;
  const min = DRAFT_LIMITS.figureMin;
  return value.every((f) => keysOk(f, ['page', 'x', 'y', 'w', 'h'])
    && numIn(f.page, 1, pages, true)
    && numIn(f.x, 0, 1, false) && numIn(f.y, 0, 1, false)
    && numIn(f.w, min, 1, false) && numIn(f.h, min, 1, false));
}
