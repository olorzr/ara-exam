import { trimStemTail } from '@/lib/problem-bank/stem-tail';
import { INVISIBLE_CLASS } from './invisible';

/** 발문 끝의 열 머리글과 표 선지 (순수) — 인쇄기 `paired-choices.ts` 가 표로 찍는 선지의 판정. sql/138 과 같은 식이다 */

const INVISIBLE_ALL_RE = new RegExp(`[${INVISIBLE_CLASS}]`, 'gu');
/** 인쇄기가 표 칸으로 가르는 자리(sql/138 mini_mock_cells_filled 와 같은 식) */
const CELL_BREAK_RE = /<br[^>]*>/i;
/** 한 줄 선지가 칸을 잇는 줄표 */
const CELL_DASH_RE = /[—–]/u;
/** 태그·엔티티 — visible-text.ts 와 같은 식 */
const TAG_OR_ENTITY_RE = /<[^>]*>|&[A-Za-z][A-Za-z0-9]*;?|&#[0-9]+;?|&#[xX][0-9A-Fa-f]+;?/g;

/** 발문 맨 끝 문단(안에 꾸밈 태그뿐 — `<u>㉠</u>　<u>㉡</u>`, 코덱스 r116) + 뒤따르는 `</blockquote>`. 문단 뒤에 글이 있으면
 * 머리글이 아니다(인쇄기도 같다, 코덱스 r121) — sql/138 mini_mock_header_marks 와 같은 식 */
const TRAILING_PARAGRAPH_RE = /<p[^>]*>((?:[^<]|<\/?(?:strong|em|u|s|code|span)(?=[ \t\n\f\r/>])[^>]*>)*)<\/p>(<\/blockquote>)?\s*$/i;
/** 머리글에서 걷는 것 — 꾸밈 태그와 띄어쓰기 엔티티(`&gt;` 같은 글자 엔티티는 남긴다) */
const HEADER_NOISE_RE = /<[^>]*>|&(?:nbsp|ensp|emsp|thinsp|#160|#12288);/gi;
/** 찍히는 칸 — 밑줄·취소선과 배경색 친 꾸밈 태그의 안쪽. 겹쳐 있을 수 있어 하나씩 따로 찾는다 */
const DRAWN_RES = [
  ...['u', 's'].map((tag) => ({ tag, open: '(?=[ \\t\\n\\f\\r/>])[^>]*' })),
  ...['span', 'strong', 'em'].map((tag) => ({ tag, open: ' [^>]*background[^>]*' })),
].map(({ tag, open }) => new RegExp(`<${tag}${open}>((?:(?!</${tag}>)[\\s\\S])*)</${tag}>`, 'gi'));
/** 폭이 남는 띄어쓰기 — 전각 공백·nbsp */
const WIDE_SPACE_RE = /[\u3000\u00a0]|&(?:nbsp|#160|#12288);/i;
/** 표 선지의 열 머리글 글자들(인쇄기 MATRIX_HEADER·INTERVIEW_HEADER·짝 HEADER 의 낱말을 띄어쓰기 없이). 기호 하나는 머리글이 아니라 빈칸 표시다(`㉮ ____`) */
const HEADER_TOKENS_RE = /^(?:[㉠㉡㉢㉮㉯㉰ⓐⓑⓒⓓABCD]{2,}|질문분석답변전략)$/u;

/**
 * 인쇄기가 표 선지의 열 머리글을 떼고 남기는 발문 — 끝 문단이 머리글 글자만이면 그 문단을 뗀다. 인쇄기보다 넓게 머리글로 본다
 * (보이지 않는 글자를 다 걷고 보므로) — 그래서 '뗀 나머지가 비었나' 판정은 인쇄기보다 엄하다(코덱스 15R, sql/138 mini_mock_stem_body).
 * 글자 엔티티는 걷지 않는다 — 인쇄기도 날 글자로 보므로 `&gt;` 를 걷어 'A &gt; B' 를 머리글로 읽으면 안 된다.
 * 머리글 뒤의 상자 닫는 태그는 남긴다 — 인쇄기(paired-choices MATRIX_HEADER)도 남기고, 상자 본문 검사가 닫는 태그를 찾는다(코덱스 r45)
 * @param html - 발문 HTML
 * @returns 머리글과 끝의 빈 문단을 뗀 발문
 */
export function stemBody(html: string): string {
  const stem = trimStemTail(html);
  // 머리글 표만 남은 발문에는 물음이 없다 — 표의 열 이름을 발문 글로 세지 않는다(코덱스 r114)
  const table = tableHeaderNames(stem).length > 0 ? HEADER_TABLE_RE.exec(stem) : null;
  if (table) return stem.slice(0, table.index) + (table[2] ?? '');
  const m = TRAILING_PARAGRAPH_RE.exec(stem);
  return m && headerMarks(stem) ? stem.slice(0, m.index) + (m[2] ?? '') : stem;
}

/**
 * 발문 끝 머리글 문단의 열 기호 — 띄어쓰기·꾸밈 태그를 걷은 글(sql/138 mini_mock_header_marks)
 * @param stem - 끝의 빈 문단을 걷은 발문(trimStemTail)
 * @returns 열 기호를 이은 글(머리글 문단이 아니면 빈 글)
 */
function headerMarks(stem: string): string {
  const paragraph = TRAILING_PARAGRAPH_RE.exec(stem)?.[1] ?? '';
  const marks = paragraph.replace(HEADER_NOISE_RE, '').replace(INVISIBLE_ALL_RE, '').normalize('NFC');
  return HEADER_TOKENS_RE.test(marks) && !holdsAnswerBlank(paragraph) ? marks : '';
}

/**
 * 머리글 기호 옆에 답칸이 있는가 — 찍히는 칸(밑줄·네모·취소선·배경색)이 띄어쓰기뿐이거나, 기호 하나와 폭이 남는 띄어쓰기를 함께
 * 담았다(`<u>　㉠　</u>`·`<code>㉠&nbsp;&nbsp;</code>`, blanks.ts, 코덱스 r117~r119). 기호가 둘이면(`<u>㉠　㉡</u>`) 머리글 전체에 친
 * 밑줄이다. sql/138 mini_mock_answer_blank 와 같은 식
 * @param paragraph - 머리글 문단의 안쪽 HTML(글자가 머리글 기호뿐인 것)
 * @returns 있으면 true
 */
function holdsAnswerBlank(paragraph: string): boolean {
  // 네모는 테두리째 찍히는 자료다 — 비었든 기호가 들었든, 닫는 태그가 빠졌든 열 이름이 아니다(problem-paper.css, 코덱스 r121~r123)
  if (/<code(?=[ \t\n\f\r/>])/i.test(paragraph)) return true;
  return DRAWN_RES.some((re) => [...paragraph.matchAll(re)].some(([, inner]) => {
    const text = textOf(inner);
    const marks = [...bareText(inner)].length;
    return marks === 0 ? text !== '' : marks === 1 && WIDE_SPACE_RE.test(text);
  }));
}

/** 발문 끝의 머리글뿐인 표(`<td>` 없음) — 은행의 표 선지는 열 이름을 거의 이렇게 적는다 */
const HEADER_TABLE_RE = /<table[^>]*>((?:(?!<td|<\/table>)[\s\S])*)<\/table>(<\/blockquote>)?\s*$/i;
/** 머리글 칸 하나 — 속성 · 글 */
const HEADER_CELL_RE = /<th(?=[ \t\n\f\r>])([^>]*)>((?:(?!<\/th>)[\s\S])*)/gi;

/**
 * 글자만 남긴 글 — 태그·엔티티·안 보이는 글자(띄어쓰기도)를 걷고 NFC 로 모은다(자모로 풀어 적혔거나 한 음절 사이에 태그가
 * 끼었어도 같은 글이다, 코덱스 r159~r161). sql/138 mini_mock_bare_text 와 같은 식
 * @param html - HTML 조각
 * @returns 글
 */
export function bareText(html: string): string {
  return html.replace(TAG_OR_ENTITY_RE, '').replace(INVISIBLE_ALL_RE, '').normalize('NFC');
}

/**
 * 발문 끝 머리글 표의 열 이름(차례대로) — 길이가 곧 열 수다. 첫 줄의 칸을 `colspan` 만큼 센다. 이름 묶음이 통째로
 * 되풀이되면(Ⓐ Ⓑ Ⓐ Ⓑ — 두 짝씩 나란히 찍은 표) 가장 짧은 묶음만(`가 나 나 가 나 나` 는 세 열) — 이름 몇 개가
 * 겹칠 뿐이거나(`가 나 나`) 모두 같으면 줄이지 않는다. 합친 칸이 있으면 이름을 모르니 빈 글로 채운다. sql/138 mini_mock_header_names 와 같은 식
 * @param stem - 끝의 빈 문단을 걷은 발문(trimStemTail)
 * @returns 열 이름(머리글 표가 없거나 열이 하나면 빈 배열)
 */
function tableHeaderNames(stem: string): string[] {
  const firstRow = (HEADER_TABLE_RE.exec(stem)?.[1] ?? '').split(/<\/tr>/i)[0];
  const cells = [...firstRow.matchAll(HEADER_CELL_RE)];
  const columns = cells.reduce((sum, [, attrs]) => sum + Number(/colspan="([1-9])"/i.exec(attrs)?.[1] ?? 1), 0);
  if (columns < 2) return [];
  if (columns !== cells.length) return Array<string>(columns).fill('');
  const names = cells.map(([, , text]) => bareText(text).replace(/^[[(（［]+|[\])）］]+$/gu, ''));
  // 되풀이되는 가장 짧은 묶음의 길이 — 되풀이가 없으면 열 수 그대로다
  const period = names.findIndex((_, i) => names.length % (i + 1) === 0 && names.every((name, k) => name === names[k % (i + 1)])) + 1;
  return period > 1 && !names.includes('') ? names.slice(0, period) : names;
}

/** 면담 표의 머리글 — 인쇄기가 앞에 '구간' 열을 더한다 */
const INTERVIEW = '질문분석답변전략';
/** 면담 표의 열 이름 — 이름만 남은 칸(`답변 전략:`)은 빈 칸이다(코덱스 r158) */
const INTERVIEW_NAMES = ['구간', '질문분석', '답변전략'];
/** ㉮·㉯ 짝 선지 — 칸마다 표지가 있다 */
const PAIR_ROW_RE = /^<u>㉮<\/u>[\s\S]*<br[^>]*>\s*<u>㉯<\/u>/iu;

/**
 * 태그를 걷은 글
 * @param html - 선지 HTML
 * @returns 글
 */
function textOf(html: string): string {
  return html.replace(/<[^>]*>/g, '');
}

/**
 * 칸에 내용이 있는가 — 제 열의 이름(표지)과 그 괄호·쌍점을 떼고도 글이 남아야 한다(`㉮ 설명 — ㉯`·`가<br>[B]:` 의 뒤 칸은 빈 칸,
 * 코덱스 r114). sql/138 mini_mock_cell_has_text 와 같은 식
 * @param cell - 칸 HTML
 * @param name - 그 열의 이름(모르면 빈 글)
 * @returns 내용이 있으면 true
 */
function cellHasText(cell: string, name: string): boolean {
  const text = bareText(cell).replace(/^[[(（［]+/u, '');
  return (name && text.startsWith(name) ? text.slice(name.length).replace(/^[\])）］:：.]+/u, '') : text) !== '';
}

/**
 * 나뉜 칸이 열 수와 꼭 같고 모두 찼는가 — 줄바꿈 칸과 줄표 칸이 함께 쓴다(sql/138 mini_mock_split_cells_ok)
 * @param cells - 칸 HTML
 * @param names - 열 이름(차례대로)
 * @returns 모두 찼으면 true
 */
function cellsFilled(cells: readonly string[], names: readonly string[]): boolean {
  return cells.length === names.length && cells.every((cell, i) => cellHasText(cell, names[i]));
}

/**
 * 줄바꿈으로 나뉜 칸이 모두 찼는가
 * @param choice - 선지 HTML
 * @param names - 열 이름
 * @returns 모두 찼으면 true
 */
function breakCellsFilled(choice: string, names: readonly string[]): boolean {
  return cellsFilled(choice.split(CELL_BREAK_RE), names);
}

/**
 * ` — ` 로 이은 칸이 모두 찼는가 — 속성값의 줄표는 글이 아니라 태그부터 걷는다
 * @param choice - 선지 HTML
 * @param names - 열 이름
 * @returns 모두 찼으면 true
 */
function dashCellsFilled(choice: string, names: readonly string[]): boolean {
  return cellsFilled(textOf(choice).split(CELL_DASH_RE), names);
}

/**
 * 글이 열 기호를 부르는가 — A~D 는 영문 낱말 속 글자(`ABO식`)가 아니라 홀로 선 글자여야 한다(`[A]`·`A는`, 코덱스 r115).
 * sql/138 mini_mock_mentions 와 같은 식
 * @param text - 태그를 걷은 선지 글
 * @param mark - 열 기호 한 글자
 * @returns 부르면 true
 */
function mentions(text: string, mark: string): boolean {
  return new RegExp(/[A-D]/.test(mark) ? `(?:^|[^A-Za-z0-9_])${mark}(?:$|[^A-Za-z0-9_])` : mark, 'u').test(text);
}

/**
 * 줄로 안 나뉜 선지가 머리글의 열을 다 담았는가 — 칸을 ` — ` 로 이었거나(`비탄력적 — 사치재 — 탄력적`), 줄글이 머리글 기호를 부른다
 * (선지마다 하나 이상, 다섯을 합쳐 모두). 둘 다 아니면 다섯 선지에서 같은 열이 통째로 빠진 것이다
 * @param names - 열 이름(면담 표는 INTERVIEW_NAMES)
 * @param choices - 선지 다섯
 * @returns 다 담았으면 true
 */
function plainChoicesCover(names: readonly string[], choices: readonly string[]): boolean {
  if (choices.every((choice) => dashCellsFilled(choice, names))) return true;
  // 줄글 — 줄표로 나뉜 선지가 하나도 없고, 태그를 걷은 글(속성값의 `#ABC` 는 글이 아니다)이 기호를 부른다
  const texts = choices.map(textOf);
  return names !== INTERVIEW_NAMES && names.every((name) => texts.some((text) => mentions(text, name)))
    && texts.every((text) => !CELL_DASH_RE.test(text) && names.some((name) => mentions(text, name)));
}

/**
 * 표 선지의 칸이 열 머리글과 맞는가 — 머리글 표면 선지마다 줄바꿈이나 ` — ` 로, 머리글 문단이면 나뉜 선지가 하나라도 있을 때 모두
 * 줄바꿈으로 열 수만큼 나뉘고 칸마다 내용이 있어야 한다. 한 칸이 통째로 빠지면 인쇄기(paired-choices.ts)가 표를 포기하고 빠진 채
 * 찍는다(sql/138 mini_mock_choice_cells_ok, 코덱스 r113)
 * @param html - 발문 HTML
 * @param choices - 선지 다섯
 * @returns 맞거나 표 선지가 아니면 true
 */
export function choiceCellsMatchHeader(html: string, choices: readonly string[]): boolean {
  const stem = trimStemTail(html);
  const table = tableHeaderNames(stem);
  // 줄바꿈이 든 선지도 줄표로 센다 — 칸 안에서 줄을 바꾼 선지가 실제로 있다(`살아가다 — 받아 가다<br>또는<br>받아가다 — 닮아 가다`)
  if (table.length > 0) return choices.every((choice) => breakCellsFilled(choice, table) || dashCellsFilled(choice, table));
  const header = headerMarks(stem);
  if (!header) return true;
  const names = header === INTERVIEW ? INTERVIEW_NAMES : [...header];
  if (!choices.some((choice) => CELL_BREAK_RE.test(choice))) return plainChoicesCover(names, choices);
  return choices.every((choice) => breakCellsFilled(choice, names) && (header !== '㉮㉯' || PAIR_ROW_RE.test(choice)));
}
