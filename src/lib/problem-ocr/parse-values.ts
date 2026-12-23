import type { QuestionType } from '@/types/problem-bank';
import { normalizeWorkTitle } from '@/lib/problem-bank/work-title';
import type { OcrBox, OcrFigure } from './schema';
import { figureNumbersIn } from '@/lib/problem-bank/figure-placeholders';

/**
 * OCR 응답의 **값 하나하나**를 검증·정규화하는 도구들 (순수 함수).
 *
 * 항목 조립(`parse.ts`)에서 떼어 둔 이유는 결이 달라서다 — 여기 있는 것들은
 * "이 값이 쓸 만한가"만 보고, 저기서는 "이 항목을 살릴까 버릴까"를 정한다.
 */

/**
 * 정답지에 인쇄된 선택지 글자 → 저장 형식('1'~'5').
 *
 * ⚠️ 이게 없으면 실제 시험지 대부분이 깨진다. 한국 시험지는 정답을 ①~⑤ 로 찍는데,
 *    그대로 두면 아래 객관식 검사가 "1~5 가 아니네" 하고 **주관식으로 강등**해 버린다.
 */
const CHOICE_GLYPHS: Record<string, string> = {
  '①': '1', '②': '2', '③': '3', '④': '4', '⑤': '5',
  '➀': '1', '➁': '2', '➂': '3', '➃': '4', '➄': '5',
  '⑴': '1', '⑵': '2', '⑶': '3', '⑷': '4', '⑸': '5',
  '１': '1', '２': '2', '３': '3', '４': '4', '５': '5',
};

/** 선지 본문 앞에 남은 번호 표시 — 렌더가 기호를 다시 붙이므로 지운다 */
export const LEADING_MARKER = /^\s*(?:[①-⑤➀-➄⑴-⑸]|\(\s*[1-5]\s*\)|[1-5１-５]\s*[.)]|[1-5]\s*번)\s*/;

/**
 * 선지 앞 번호 표시를 걷는다. **사진 경로는 걷지 않는다** — 전사 스키마가 선지 몸만 받는데, 칸 번호와 같은 표시를 걷는 규칙도
 * 1번 칸의 '(1) + (2)' 를 '+ (2)' 로 지웠다(코덱스 18R). PDF 경로는 예전 규칙 그대로.
 * @param text - 선지 원문
 * @param photo - 사진 경로인가
 * @returns 선지
 */
export function stripChoiceMarker(text: string, photo: boolean): string {
  return photo ? text : text.replace(LEADING_MARKER, '');
}

export const QUESTION_TYPES: readonly QuestionType[] = ['객관식', '주관식', '서술형'];

/** '①' / '(1)' / '1번' / '１' → '1'. 못 알아보면 원문 그대로 */
export function normalizeChoice(answer: string): string {
  const trimmed = answer.trim();
  const direct = CHOICE_GLYPHS[trimmed];
  if (direct) return direct;
  const m = trimmed.match(/^\(?\s*([1-5])\s*\)?\s*(?:번|\.)?$/);
  return m ? m[1] : trimmed;
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/**
 * 글 칸을 다듬고 상한에서 자른다 — 상한은 **유니코드 코드 포인트**로 센다(응답 스키마 maxLength 와 같은 단위, 코덱스 24R —
 * UTF-16 단위로 세면 확장 한자가 든 글이 스키마 안인데도 끝이 잘렸다).
 * @param v - 값
 * @param max - 상한(코드 포인트)
 * @returns 자른 글(글이 아니면 빈 글)
 */
export function str(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  const text = v.trim();
  return text.length <= max ? text : Array.from(text).slice(0, max).join('');
}

/**
 * 글의 길이(코드 포인트).
 * @param text - 글
 * @returns 코드 포인트 수
 */
export function codePointLength(text: string): number {
  return text.length <= 1 ? text.length : Array.from(text).length;
}

/**
 * 이 값이 상한을 넘어 **잘릴** 참인가.
 *
 * `str()` 은 조용히 `slice` 하므로, 호출부는 자르기 전에 이걸로 물어보고 경고를 남긴다.
 * 긴 지문의 뒷부분이 말없이 사라지던 경로가 여기였다.
 * @param v - 검사할 값
 * @param max - 상한(글자)
 * @returns 넘으면 true
 */
export function isOverLength(v: unknown, max: number): boolean {
  return typeof v === 'string' && codePointLength(v.trim()) > max;
}

export function nullableStr(v: unknown, max: number): string | null {
  const s = str(v, max);
  return s ? s : null;
}

/** 작품명·지은이를 표준 표기로 — 다듬고 나서 비면 null 로 되돌린다 */
export function normalizeWork(value: string | null): string | null {
  if (value === null) return null;
  const normalized = normalizeWorkTitle(value);
  return normalized ? normalized : null;
}

export function int(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && Number.isFinite(v) ? v : null;
}

/**
 * 좌표를 0~1 로 가두고 뒤집힌 값을 버린다.
 * 좌표가 없으면 크롭만 못 할 뿐 본문은 멀쩡하므로 항목을 버리지 않는다.
 */
/**
 * 그림 자리를 검증한다 — 좌표에 **쪽 번호**가 붙는다.
 *
 * 쪽이 없거나 이 묶음이 안 본 쪽이면 **항목의 쪽으로 떨어뜨린다**(대개 맞고, 틀려도
 * 잘라 낸 그림을 사람이 검수에서 보고 고칠 수 있다).
 * ⚠️ 사진 경로(`strictPage`)는 **안 본 쪽을 적은 그림을 버린다** — 다른 쪽에서 자르면 엉뚱한 그림이 그대로 확인될 수 있었다
 *    (코덱스 21R). 그 쪽은 `figureUnseen` 이 따로 적는다.
 * @param v - 모델이 낸 값
 * @param pages - 이 묶음이 실제로 본 쪽
 * @param fallbackPage - 쪽을 못 믿을 때 쓸 항목의 쪽
 * @param strictPage - 안 본 쪽을 적었으면 버린다(사진 경로)
 * @returns 검증된 자리. 좌표가 이상하면 null
 */
export function parseFigure(
  v: unknown,
  pages: ReadonlySet<number>,
  fallbackPage: number,
  strictPage = false,
): OcrFigure | null {
  const box = parseBox(v);
  if (!box) return null;
  const page = explicitPage(v);
  if (strictPage && page !== null && !pages.has(page)) return null;
  return { ...box, page: page !== null && pages.has(page) ? page : fallbackPage };
}

function explicitPage(v: unknown): number | null {
  return isRecord(v) ? int(v.page) : null;
}

/**
 * 이 묶음이 안 본 쪽을 적은 그림의 쪽(사진 경로 — 자동 적재는 늘 막는다, 코덱스 21·24R).
 * @param raw - 응답의 항목 원문
 * @param pages - 묶음이 본 쪽
 * @returns 안 본 쪽 번호(응답 차례, 겹침 없이)
 */
export function figureUnseen(raw: Record<string, unknown>, pages: ReadonlySet<number>): number[] {
  const entries = Array.isArray(raw.figures) ? raw.figures : [];
  return [...new Set(entries.map(explicitPage).filter((p): p is number => p !== null && !pages.has(p)))];
}

/**
 * 항목 하나가 기대하는 그림의 쪽들(사진 자동 적재의 완성도 근거, 코덱스 16R) — 좌표·자리표시자·has_figure 중 큰 수만큼.
 * 좌표를 읽은 그림은 그 쪽, 나머지(자리표시자만·좌표 깨짐·has_figure 만)는 항목 쪽. 그림 상한으로 자르기 **전** 원문을 센다.
 * @param raw - 응답의 항목 원문
 * @param pages - 묶음이 본 쪽
 * @param page - 항목 쪽
 * @returns 기대하는 그림마다 쪽 번호
 */
export function figureNeed(raw: Record<string, unknown>, pages: ReadonlySet<number>, page: number): number[] {
  const entries = Array.isArray(raw.figures) ? raw.figures : [];
  const body = `${typeof raw.html === 'string' ? raw.html : ''}${typeof raw.stem_html === 'string' ? raw.stem_html : ''}`;
  const demand = Math.max(entries.length, ...figureNumbersIn(body), raw.has_figure === true ? 1 : 0);
  // 안 본 쪽을 적은 그림은 **그 쪽**으로 센다 — 항목 쪽으로 떨어뜨린 자리를 근거로 세지 않는다(코덱스 21R)
  const placed = entries.flatMap((e) => {
    const asked = explicitPage(e);
    if (asked !== null && !pages.has(asked)) return [asked];
    const f = parseFigure(e, pages, page);
    return f ? [f.page] : [];
  });
  return [...placed, ...Array.from({ length: Math.max(0, demand - placed.length) }, () => page)];
}

export function parseBox(v: unknown): OcrBox | null {
  if (!isRecord(v)) return null;
  const column = v.column;
  if (column !== 0 && column !== 1 && column !== 2) return null;
  const top = typeof v.top === 'number' ? v.top : NaN;
  const bottom = typeof v.bottom === 'number' ? v.bottom : NaN;
  if (!Number.isFinite(top) || !Number.isFinite(bottom)) return null;
  const t = Math.min(Math.max(top, 0), 1);
  const b = Math.min(Math.max(bottom, 0), 1);
  if (b <= t) return null;
  return { column, top: t, bottom: b };
}
