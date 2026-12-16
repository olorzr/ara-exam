import { INLINE_ALLOWED_TAGS, PROBLEM_ALLOWED_TAGS } from '@/lib/sanitize-problem';
import type { PaperItemSnapshot } from '@/types/problem-bank';
import { hasDuplicateChoices } from './choice-key';
import { choiceCellsMatchHeader, stemBody } from './choice-table';
import { hasVisibleText } from './visible-text';

export { choiceKey, hasDuplicateChoices, hasUnknownEntity } from './choice-key';
export { choiceCellsMatchHeader, stemBody } from './choice-table';
export { hasVisibleText } from './visible-text';

/**
 * 그림 빈자리 세기 (순수, 2026-12-15) — 미리보기가 [확인 완료]를 잠글지 정하는 데 쓴다.
 *
 * 받은 그림만 세면(`imagePathsOf` 는 빈 경로를 건너뛴다) 자리표시자가 부르는 그림의 경로가 비었을 때 인쇄물엔 '그림 없음'
 * 이 찍히는데 확인이 열린다. sql/138 `mini_mock_figures_ok`·`mini_mock_choices_filled` 와 같은 규칙 — 경로 배열의 빈 자리,
 * 발문·지문 HTML 의 자리표시자 번호마다 경로가 있는가, 그리고 선지에 그림이 없고 인라인 정화기가 남기는 태그만 쓰는가(인쇄기는
 * 선지를 인라인 정화기로 찍어 `<figure>` 를 버리고 `<script>` 는 안의 글째 버린다).
 *
 * 자리표시자는 **표준 꼴 한 가지**만 읽는다 — 여는 태그 전체가 `<figure` + 큰따옴표 속성들(값에 `" < >` 없음) 중
 * `data-figure="n"` 이 꼭 하나 + `>`. 그 밖의 `<figure`(따옴표 없는 값 `data-figure=1/` — 브라우저는 '1/' 로 읽고 정화기가
 * 버린다, 작은따옴표·엔티티 값, 속성값 속 `>`, 겹친 data-figure, `/>`)는 원본 글자와 브라우저가 다르게 읽을 수 있어 그 자체를
 * 빈자리로 센다. `data-figure` 글자 수도 표준 꼴 수와 같아야 한다(속성값 속 `title="data-figure=2"`·`<p data-figure>` — 옛 그림
 * 파서는 날 글자에서 읽는다). 발문·지문은 그림이 없어도 단순한 태그만 써야 한다(`isPlainMarkup` — 정화기가 `<script>` 등을 안의 글째
 * 버려 미리보기와 인쇄가 갈린다, 코덱스 13R, 아니면 빈자리 하나).
 */

/**
 * 선생님이 지울 수 있는 문제 은행 경로(학교 프린트) — 확정 문제지 그림으로 받지 않는다
 * (sql/138 mini_mock_figures_ok 의 `LIKE 'print-scans/%'` · 저장소 정책 ⑧ 과 같은 경계, 코덱스 28R)
 */
export const TEACHER_REMOVABLE_PREFIX = 'print-scans/';

/** 그림 태그 전부(sql/138 과 같은 꼴) */
export const ANY_FIGURE_RE = /<figure\b/gi;
/** `data-figure` 글자 전부 — 속성값 속까지(sql/138 mini_mock_figures_ok 와 같은 식) */
export const DATA_FIGURE_RE = /data-figure/gi;
/** 표준 꼴 자리표시자 — 번호는 첫 묶음(sql/138 mini_mock_figure_numbers 와 같은 식) */
export const STRICT_FIGURE_RE =
  /<figure(?:[ \t\n\f\r]+(?!data-figure\b)[a-z][a-z0-9-]*="[^"<>&]*")*[ \t\n\f\r]+data-figure="([1-9])"(?:[ \t\n\f\r]+(?!data-figure\b)[a-z][a-z0-9-]*="[^"<>&]*")*[ \t\n\f\r]*>/gi;

/**
 * 단순한 태그 하나 — 이름 + (값이 큰따옴표이고 그 안에 " < > & 가 없는 — 엔티티는 정화기가 풀어 다른 글자가 된다, 코덱스 29R) 속성들. 그림이 든 HTML 은 이것을 다 지운 나머지에
 * `<`·`>` 가 없어야 한다 — 주석(`<!-- <figure …> -->`)·작은따옴표·따옴표 없는 값·속성값 속 태그처럼 원본 글자의 태그와
 * 브라우저·정화기가 읽는 태그가 갈릴 수 있는 꼴을 통째로 받지 않는다(sql/138 mini_mock_markup_plain 과 같은 식)
 */
export const SIMPLE_TAG_RE = /<\/?[a-z][a-z0-9]*(?:[ \t\n\f\r]+[a-z][a-z0-9-]*(?:="[^"<>&]*")?)*[ \t\n\f\r]*\/?>/gi;
/** 안의 글을 태그로 읽지 않거나(원문 글 요소) HTML 이 아닌(svg·math) 요소 — 발문·지문에 있으면 받지 않는다 */
export const RAW_ELEMENT_RE =
  /<(?:script|style|template|textarea|title|xmp|iframe|noembed|noframes|noscript|plaintext|svg|math|object|select|option)\b/i;

/** 태그 이름 하나(여는·닫는 태그 모두) — sql/138 의 `<\/?([a-z][a-z0-9]*)` 와 같은 식 */
const TAG_NAME_RE = /<\/?([a-z][a-z0-9]*)/gi;

/**
 * 태그 이름이 모두 허용 목록 안인가
 * @param html - HTML
 * @param allowed - 허용 태그 이름들(소문자)
 * @returns 모두 안이면 true
 */
function tagsWithin(html: string, allowed: readonly string[]): boolean {
  return [...html.matchAll(TAG_NAME_RE)].every((m) => allowed.includes(m[1].toLowerCase()));
}

/**
 * 발문·지문 HTML 이 단순한 꼴인가 — 그림이 없어도 본다(sql/138 mini_mock_markup_plain). 태그 이름도 모두 문항 정화기 허용
 * 목록 안이어야 한다(`<audio>`·`<script>` 는 정화기가 안의 글·그림째 버린다)
 * @param html - 본문 HTML
 * @returns 단순하면 true
 */
export function isPlainMarkup(html: string): boolean {
  return !/[<>]/.test(html.replace(SIMPLE_TAG_RE, '')) && !RAW_ELEMENT_RE.test(html)
    && tagsWithin(html, PROBLEM_ALLOWED_TAGS);
}

/**
 * 선지 HTML 이 인라인 정화기를 거쳐도 그대로인 단순한 꼴인가 — `<script>정답</script>` 처럼 글자는 보이는데 인쇄에서
 * 사라지는 선지를 걸러 낸다(sql/138 mini_mock_inline_plain 과 같은 식)
 * @param html - 선지 HTML
 * @returns 단순하면 true
 */
export function isPlainInlineMarkup(html: string): boolean {
  return !/[<>]/.test(html.replace(SIMPLE_TAG_RE, '')) && tagsWithin(html, INLINE_ALLOWED_TAGS);
}

/** 칸 경계 — 인쇄기가 표 선지를 가르는 `<br>`(어떤 꼴이든) · sql/138 mini_mock_cells_filled 와 같은 식 */
const CELL_BREAK_RE = /<br[^>]*>/i;
/** 짝 선지의 열 표지 — 인쇄기는 떼고 칸만 찍는다 */
const PAIR_MARK_RE = /<u>[㉮㉯]<\/u>/giu;

/**
 * 선지를 `<br>` 마다 가른 칸 중 빈 칸이 있나 — 인쇄기는 발문 끝 열 머리글(㉮ ㉯ · ㉠ ㉡ · A B …)을 보면 선지를 `<br>` 에서
 * 갈라 표 칸으로 찍는다(problem-bank/paired-choices.ts — 짝 선지는 ㉮·㉯ 표지를 떼고). 그 판정(머리글 꼴·공백 글자)을 흉내 내면
 * 정규식 방언 차이로 SQL 과 갈려(코덱스 15R) 머리글과 상관없이 **모든 선지의 모든 칸**을 본다(sql/138 mini_mock_cells_filled)
 * @param choice - 선지 HTML
 * @returns 보이는 글자가 없는 칸이 있으면 true
 */
export function hasEmptyChoiceCell(choice: string): boolean {
  return choice.split(CELL_BREAK_RE).some((cell) => !hasVisibleText(cell.replace(PAIR_MARK_RE, '')));
}

/** 선지 기호 ①~⑤ — sql/138 mini_mock_choices_filled 의 `[①②③④⑤]` 와 같은 식 */
const CHOICE_GLYPH_RE = /[①②③④⑤]/gu;

/**
 * 선지가 기호(①~⑤)만인가 — 내용이 발문 표에 있다는 뜻인데 표 칸이 비었는지 가릴 수 없어 받지 않는다(코덱스 16R)
 * @param choice - 선지 HTML
 * @returns 기호만이면 true
 */
export function isSymbolOnlyChoice(choice: string): boolean {
  // ①~⑤ 를 걷으면 보이는 글자가 없다 — 엔티티·폭 없는 글자도 보이지 않는 것으로 보는 hasVisibleText 를 그대로 쓴다(코덱스 17R)
  return hasVisibleText(choice) && !hasVisibleText(choice.replace(CHOICE_GLYPH_RE, ''));
}

/** 상자 여는 태그의 표준 꼴 — 큰따옴표 값 속성들 + `>`(sql/138 mini_mock_boxes_filled 와 같은 식) */
const BOX_OPEN_RE = /^<blockquote(?:[ \t\n\f\r]+[a-z][a-z0-9-]*="[^"<>&]*")*[ \t\n\f\r]*>/i;
const BOX_TAG = '<blockquote';
const BOX_CLOSE = '</blockquote';

/**
 * 여는 태그 바로 뒤부터 짝이 맞는 닫는 태그의 자리
 * @param lower - 소문자로 바꾼 HTML
 * @param from - 상자 본문이 시작하는 자리
 * @returns 닫는 태그 자리(못 찾으면 -1)
 */
function boxCloseAt(lower: string, from: number): number {
  let depth = 1;
  let at = from;
  while (depth > 0) {
    const open = lower.indexOf(BOX_TAG, at);
    const close = lower.indexOf(BOX_CLOSE, at);
    if (close < 0) return -1;
    if (open >= 0 && open < close) {
      depth += 1;
      at = open + BOX_TAG.length;
      continue;
    }
    depth -= 1;
    if (depth === 0) return close;
    at = close + BOX_CLOSE.length;
  }
  return -1;
}

/**
 * ASCII 글자만 소문자로 — 길이가 그대로라 원문과 자리가 맞는다(`toLowerCase` 는 'İ' 를 두 단위로 늘린다, 코덱스 r46 · SQL translate)
 * @param s - 원문
 * @returns ASCII 대문자만 바꾼 글
 */
function asciiLower(s: string): string {
  return s.replace(/[A-Z]/g, (c) => c.toLowerCase());
}

/**
 * 모든 상자(〈보기〉·[A]·(가)·자료 …)에 인쇄할 본문이 있는가 — 보이는 글 또는 경로가 있는 그림 자리표시자(sql/138
 * mini_mock_boxes_filled). 표준 꼴이 아닌 여는 태그·안 닫힌 상자는 빈 것으로 본다. 표 선지 머리글을 뗀 발문(`stemBody`)에 쓴다
 * @param html - 발문 HTML
 * @param paths - 그림 경로들(1번이 index 0)
 * @returns 모두 차 있으면 true
 */
export function boxesFilled(html: string, paths: readonly string[]): boolean {
  const lower = asciiLower(html);
  for (let at = lower.indexOf(BOX_TAG); at >= 0; at = lower.indexOf(BOX_TAG, at + 1)) {
    const open = BOX_OPEN_RE.exec(html.slice(at));
    if (!open) return false;
    const start = at + open[0].length;
    const close = boxCloseAt(lower, start);
    if (close < 0) return false;
    const inner = html.slice(start, close);
    const figured = [...inner.matchAll(STRICT_FIGURE_RE)].some((m) => (paths[Number(m[1]) - 1] ?? '').trim() !== '');
    if (!hasVisibleText(inner) && !figured) return false;
  }
  return true;
}

/**
 * 표준 꼴 자리표시자 번호들과, 표준 꼴이 아닌 그림 태그·`data-figure` 글자 수(둘 중 큰 쪽)
 * @param html - 본문 HTML
 * @returns 번호들 · 못 읽는 자리 수
 */
function placeholdersIn(html: string): { numbers: number[]; unreadable: number } {
  const numbers = [...html.matchAll(STRICT_FIGURE_RE)].map((m) => Number(m[1]));
  const tags = html.match(ANY_FIGURE_RE)?.length ?? 0;
  const marks = html.match(DATA_FIGURE_RE)?.length ?? 0;
  return { numbers, unreadable: Math.max(0, tags - numbers.length, marks - numbers.length) };
}

/**
 * 인쇄할 수 있는 그림 경로인가 — 비었거나 선생님이 지울 수 있는 자리(학교 프린트)면 아니다
 * @param path - 버킷 기준 경로
 * @returns 쓸 수 있으면 참
 */
export function isMiniMockFigurePath(path: string | undefined): path is string {
  return path !== undefined && path !== null && path.trim() !== '' && !path.startsWith(TEACHER_REMOVABLE_PREFIX);
}

/**
 * 한 본문의 빈자리 수
 * @param html - 자리표시자를 찾을 HTML
 * @param paths - 그림 경로들(1번이 index 0)
 * @returns 쓸 수 없거나 두 번 놓인 그림 번호 수(빈 경로와 그것을 부르는 자리표시자는 하나로) + 읽을 수 없는 자리표시자 수
 */
function gapsIn(html: string, paths: readonly string[]): number {
  const { numbers, unreadable } = placeholdersIn(html);
  // 그림 번호로 모은다 — 빈 경로와 그 경로를 부르는 자리표시자는 같은 한 곳이다(코덱스 r110)
  // 같은 번호가 두 번 놓여도 그 번호가 잘못이다 — 한 그림이 두 자리에 찍힌다(sql/138 mini_mock_figures_ok 와 같은 판정, 코덱스 r111)
  const bad = new Set(numbers.filter((n, i) => numbers.indexOf(n) !== i || !isMiniMockFigurePath(paths[n - 1])));
  paths.forEach((path, index) => { if (!isMiniMockFigurePath(path)) bad.add(index + 1); });
  return bad.size + unreadable;
}

/**
 * 문항들의 그림 빈자리 수 — 같은 지문은 한 번만 센다. 쪽 그림으로 찍는 문항·지문은 보지 않는다(그림 경로를 안 쓴다)
 * @param items - 문항 스냅샷들
 * @returns 빈자리 수(0 이면 그림이 다 있다)
 */
export function figureGapCount(items: readonly PaperItemSnapshot[]): number {
  const seenPassages = new Set<string>();
  let gaps = 0;
  for (const item of items) {
    if (item.render_mode === 'text') {
      const choices = item.choices.filter((choice): choice is string => typeof choice === 'string');
      gaps += gapsIn([item.stem_html, ...choices].join(' '), item.figure_paths ?? []);
      // 선지는 아래 인라인 검사가 더 좁게 본다(인라인 허용 목록 ⊂ 문항 허용 목록) — 발문만 본다
      if (!isPlainMarkup(item.stem_html)) gaps += 1;
      // 머리글만 남은 발문 — 인쇄기가 머리글을 떼면 번호와 표만 찍힌다. 물음이 상자·표 밖에 있는지(sql/138 mini_mock_asks)는 서버가 더
      //   엄하게 보고 그 자리의 `fresh` 를 거짓으로 준다 — 그러면 확인이 잠긴다
      if (!hasVisibleText(stemBody(item.stem_html)) && (item.figure_paths ?? []).length === 0) gaps += 1;
      gaps += choices.filter((choice) => (choice.match(ANY_FIGURE_RE)?.length ?? 0) > 0 || !isPlainInlineMarkup(choice)
        || hasEmptyChoiceCell(choice) || isSymbolOnlyChoice(choice)).length;
      if (hasDuplicateChoices(choices)) gaps += 1;
      if (!choiceCellsMatchHeader(item.stem_html, choices)) gaps += 1;
    }
    const passage = item.passage;
    if (!passage || passage.render_mode !== 'text' || seenPassages.has(passage.id)) continue;
    seenPassages.add(passage.id);
    gaps += gapsIn(passage.html, passage.figure_paths ?? []) + (isPlainMarkup(passage.html) ? 0 : 1);
  }
  return gaps;
}

/**
 * 빈 상자 수 — 발문(머리글을 뗀 뒤)·지문 속 상자(〈보기〉·[A]·(가) …)마다 인쇄할 본문(보이는 글 또는 경로 있는 그림)이 있어야 한다.
 * sql/138 후보 조건 `mini_mock_boxes_filled` 를 발문과 **지문 모두**에 건 것과 같다(코덱스 r44·r45·r66). 그림 빈자리와 따로 세는 것은
 * 안내가 달라서다 — 빈 상자는 다시 받아도 안 고쳐지고 그 묶음을 바꿔 뽑아야 한다. 쪽 그림으로 찍는 문항·지문은 보지 않는다
 * @param items - 문항 스냅샷들
 * @returns 빈 상자가 든 발문·지문 수(같은 지문은 한 번)
 */
export function boxGapCount(items: readonly PaperItemSnapshot[]): number {
  const seenPassages = new Set<string>();
  let gaps = 0;
  for (const item of items) {
    if (item.render_mode === 'text' && !boxesFilled(stemBody(item.stem_html), item.figure_paths ?? [])) gaps += 1;
    const passage = item.passage;
    if (!passage || passage.render_mode !== 'text' || seenPassages.has(passage.id)) continue;
    seenPassages.add(passage.id);
    if (!boxesFilled(passage.html, passage.figure_paths ?? [])) gaps += 1;
  }
  return gaps;
}
