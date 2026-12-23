/**
 * 사진 경로의 글 지키기 — 모델이 낸 **날 칸**과 저장할 칸의 글자·구조가 같은가(순수 함수, 코덱스 22R).
 *
 * 21R 까지는 정화 전후의 '뜻 있는 표기' 만 견줘, 다듬기(`normalize-html`)가 지운 글(`철수의 점수는 [3점]<br>` 의 `[3점]`)이나
 * 정화기가 통째로 지운 수식(MathML)은 그대로 확인될 수 있었다. 이제 날 칸에서 **허용한 다듬기만** 거친 글과 저장할 칸의 글을 견준다.
 * 견주는 것: 글자(NFC, 글자 참조를 푼 것 — 띄어쓰기 무리는 한 칸으로 남긴다, 코덱스 29R) + 구조 글자(문단 시작·줄바꿈·표 줄·칸). 그림 자리표시자는 빼고 견준다
 * (자리·짝은 `figurePairingBroken`·그림 관문이 따로 본다). 허용한 다듬기(이것 말고는 모두 '바뀜'):
 *  - 꾸밈 태그 바꾸기(b→strong · i→em · del/strike→s) · 글자 참조 풀기 · 띄어쓰기 무리의 크기(한 칸으로)·블록 둘레 띄어쓰기 · 주석 지우기 · 옛한글 대체 표기 풀기
 *  - 빈 문단 하나로 맞추기(`<p><br></p>` → `<p></p>`)
 *  - 발문의 배점 표기 지우기 — **줄 끝**(뒤에 글 없이 줄이 끝난다)이고 물음이 끝난 뒤(`?`·`.`·`)` 다음)이거나 그 줄에 배점만 있을 때만.
 *    그 밖의 자리(줄 가운데·꾸밈 글 앞)는 글로 본다(코덱스 23R — `<p>[3점]<strong>을 받은 학생</strong>은?</p>` 의 배점이 지워졌다)
 *  - 선지 안의 문단 시작(정화기가 선지의 `<p>` 를 걷는다 — 글은 남는다)
 *  - 상자 말머리 다듬기(`normalizeBoxLabel` — '〈보기〉'→'보기')와 발문의 말머리 없는 상자를 〈보기〉로(`defaultStemBoxes`). 상자 말머리는
 *    구조 글자로 견준다 — 허용 목록 밖 말머리('활동지')가 지워지거나 〈보기〉로 바뀌면 바뀐 것이다(코덱스 23R)
 */
import { normalizeBoxLabel } from '@/lib/box-labels';
import { finalizeYetHangul } from '@/lib/yet-hangul';
import { defaultStemBoxes, normalizeBlankParagraphs, PRINTED_SCORE_RE } from './normalize-html';

/** 칸 종류 — 다듬기가 칸마다 다르다 */
export type FidelityField = 'passage' | 'stem' | 'choice';

const TABLE_ROW = '\u0002';
const TABLE_CELL = '\u0001';
const TABLE_HEAD_CELL = '\u0003';
const LINE_BREAK = '\u0006';
const PARA_START = '\u0007';
const BOX_OPEN = '\u000e';
const BOX_CLOSE = '\u000f';
/** 상자 말머리 속성(따옴표 있든 없든) */
const DATA_BOX_RE = /\sdata-box(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]*)))?(?=[\s/>])/i;
/** 그림 자리표시자 번호 속성 */
const DATA_FIGURE_RE = /\sdata-figure(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]*)))?(?=[\s/>])/i;

/** 은행 정화기(DOMPurify)가 푸는 글자 참조 가운데 모델이 흔히 내는 것 — 모르는 이름은 글자 그대로(= 다르면 막힌다) */
const NAMED: Readonly<Record<string, string>> = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", middot: '·', hellip: '…', ldquo: '“', rdquo: '”',
  lsquo: '‘', rsquo: '’', ndash: '–', mdash: '—', times: '×', divide: '÷', deg: '°', plusmn: '±', le: '≤', ge: '≥', ne: '≠',
  rarr: '→', larr: '←', harr: '↔', uarr: '↑', darr: '↓', bull: '•', laquo: '«', raquo: '»',
};

/**
 * 글자 참조를 푼다 — 정화기(DOMPurify)가 푸는 것 가운데 숫자 참조 전부와 모델이 흔히 내는 이름(모르는 이름은 그대로 = 다르면 막힌다).
 * @param text - HTML 글 조각
 * @returns 푼 글
 */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, name: string) => {
    if (name[0] !== '#') return NAMED[name.toLowerCase()] ?? all;
    const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}

function attrValue(attrs: string, re: RegExp): string | null {
  const m = re.exec(` ${attrs}>`);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : null;
}

function structureOf(tag: string, attrs: string): string {
  if (tag === 'blockquote') {
    const label = attrValue(attrs, DATA_BOX_RE);
    return label === null ? `${BOX_OPEN}${BOX_CLOSE}` : `${BOX_OPEN}${label}${BOX_CLOSE}`;
  }
  if (tag === 'br') return LINE_BREAK;
  if (tag === 'p') return PARA_START;
  if (tag === 'tr') return TABLE_ROW;
  if (tag === 'td') return TABLE_CELL;
  return tag === 'th' ? TABLE_HEAD_CELL : '';
}

/** 블록 경계 — 그 둘레의 띄어쓰기는 보이지 않는다(견줄 글에서 뺀다) */
const BLOCK_EDGE = '\u0000';
const BLOCK_EDGE_TAGS: ReadonlySet<string> = new Set([
  'p', 'div', 'li', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'figure',
  'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'br',
]);

/**
 * 띄어쓰기 무리를 한 칸으로 — 구조 글자(제어 글자) 둘레와 앞뒤의 띄어쓰기는 뺀다. 낱말 경계는 남는다(`아버지가방에` ≠ `아버지가 방에`, 코덱스 29R).
 * @param text - 구조 글자가 섞인 글
 * @returns 견줄 글
 */
export function collapseSpaces(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/ ?([\u0000-\u001f]) ?/g, '$1').trim();
}

/**
 * 견줄 글 — 글자(띄어쓰기 무리는 한 칸, 블록 경계 둘레는 뺌) + 구조 글자(그림 자리표시자는 뺀다). 태그가 아닌 `<` 도 글자로 센다.
 * @param html - HTML
 * @param field - 칸 종류(선지는 문단 시작을 세지 않는다)
 * @returns 견줄 글
 */
export function fidelityText(html: string, field: FidelityField): string {
  let out = '';
  for (const m of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>|([^<]+)|</g)) {
    if (m[4] !== undefined) { out += decodeEntities(m[4]); continue; }
    if (m[2] === undefined) { out += '<'; continue; }
    const tag = m[2].toLowerCase();
    if (BLOCK_EDGE_TAGS.has(tag)) out += BLOCK_EDGE;
    if (m[1]) continue;
    const token = structureOf(tag, m[3]);
    if (field !== 'choice' || token !== PARA_START) out += token;
  }
  return collapseSpaces(out.normalize('NFC')).replaceAll(BLOCK_EDGE, '');
}

/** 꾸밈 태그 여닫기 */
const INLINE_OPEN = String.raw`<(?:strong|em|u|s|b|i|span)\b[^>]*>`;
const INLINE_CLOSE = String.raw`<\/(?:strong|em|u|s|b|i|span)>`;
/** 배점 뒤가 줄 끝인가 — 꾸밈 태그 닫기만 지나 칸 끝·줄 닫기·줄바꿈 */
const SCORE_LINE_END_RE = new RegExp(String.raw`^\s*(?:${INLINE_CLOSE}\s*)*(?:$|<\/(?:p|td|th|li|div)>|<br\b)`, 'i');
/** 배점 앞이 줄머리인가 — 칸 처음이거나 줄 열기·줄바꿈 뒤(꾸밈 태그 열기만 지나) */
const SCORE_LINE_START_RE = new RegExp(String.raw`(?:^|<(?:p|br|td|th|li|div)\b[^>]*>)(?:\s*${INLINE_OPEN})*\s*$`, 'i');

/**
 * 배점 표기를 지워도 되는 자리인가 — 줄 끝이고, 바로 앞이 물음표(?·？)이거나 그 줄에 배점만 있을 때.
 * 그 밖(닫는 괄호·마침표·글 가운데)은 지우면 글이 바뀐 것이다(코덱스 24R).
 */
function scoreRemovable(before: string, after: string): boolean {
  if (!SCORE_LINE_END_RE.test(after)) return false;
  if (SCORE_LINE_START_RE.test(before)) return true;
  const visible = before.replace(/<[^>]*>/g, '').replace(/\s+$/, '');
  return /[?？]$/.test(visible);
}

/** 상자 말머리를 은행이 받는 꼴로 — 못 받는 말머리는 그 글자를 그대로 남긴다(저장 칸에서 사라지면 다르다) */
function normalizeBoxLabels(html: string): string {
  return html.replace(/<blockquote\b[^>]*>/gi, (tag) => tag.replace(new RegExp(DATA_BOX_RE.source, 'gi'), (_m, dq, sq, bare) => {
    const raw = decodeEntities(dq ?? sq ?? bare ?? '');
    if (!raw.trim()) return '';
    return ` data-box="${normalizeBoxLabel(raw) ?? `?${raw.replace(/"/g, '')}`}"`;
  }));
}

/**
 * 날 칸에 허용한 다듬기만 한 HTML.
 * @param raw - 모델이 낸 칸(자르기만 한 것)
 * @param field - 칸 종류
 * @returns 허용한 다듬기를 마친 HTML
 */
export function allowedNormalization(raw: string, field: FidelityField): string {
  let html = finalizeYetHangul(raw.replace(/<!--[\s\S]*?-->/g, ''));
  if (field === 'choice') return html;
  html = normalizeBoxLabels(normalizeBlankParagraphs(html, true));
  if (field !== 'stem') return html;
  html = html.replace(PRINTED_SCORE_RE, (score: string, at: number, whole: string) =>
    (scoreRemovable(whole.slice(0, at), whole.slice(at + score.length)) ? '' : score));
  return defaultStemBoxes(html);
}

/**
 * 날 칸과 저장할 칸의 글이 허용한 다듬기 밖에서 달라졌는가.
 * @param raw - 모델이 낸 칸
 * @param stored - 다듬고 정화한 칸
 * @param field - 칸 종류
 * @returns 달라졌으면 true
 */
export function fieldChanged(raw: string, stored: string, field: FidelityField): boolean {
  return fidelityText(allowedNormalization(raw, field), field) !== fidelityText(stored, field);
}

/**
 * 날 칸의 그림 자리표시자 짝이 깨졌는가 — 같은 번호가 두 자리에 있거나 없는 그림을 가리킨다(코덱스 22R).
 * 맞추기(`reconcileFigurePlaceholders`)는 뒤엣것을 말없이 지우거나 맨 뒤로 옮긴다 — 어느 자리가 맞는지 모른다.
 * @param raw - 모델이 낸 칸
 * @param figures - 모델이 낸 그림 좌표 수
 * @returns 깨졌으면 true
 */
export function figurePairingBroken(raw: string, figures: number): boolean {
  const numbers = figurePlaceholders(raw).map((f) => f.n);
  return numbers.some((n, i) => n === null || numbers.indexOf(n) !== i || n < 1 || n > figures || n > FIGURE_INDEX_MAX);
}

/** 정화기가 남기는 그림 번호의 끝(`sanitize-problem` 의 data-figure 검사 `^[1-9]$` 와 짝) — 넘으면 번호가 지워져 자리를 잃는다 */
const FIGURE_INDEX_MAX = 9;

/**
 * 날 칸의 그림 번호를 **제자리에서** 정수 표기로 바꾼다(`01`·`&#48;1`·` 1 ` → `1`, 코덱스 28R) — 정화기는 `^[1-9]$` 만 남겨,
 * 그대로 넘기면 번호를 지우고 맞추기가 그 그림을 맨 뒤(표 밖)로 옮겼다. 숫자가 아닌 값은 건드리지 않는다(짝 검사가 막는다).
 * @param raw - 모델이 낸 칸
 * @returns 번호를 고친 칸
 */
export function canonicalFigureIndices(raw: string): string {
  return raw.replace(/<figure\b([^>]*)>/gi, (tag: string, attrs: string) => {
    const value = attrValue(attrs, DATA_FIGURE_RE)?.trim() ?? '';
    if (!/^\d{1,3}$/.test(value)) return tag;
    return `<figure${`${attrs}>`.replace(DATA_FIGURE_RE, ` data-figure="${Number(value)}"`)}`;
  });
}

/** 날 칸의 그림 자리표시자 — 글자 참조를 푼 번호(`&#49;` = 1, 정수가 아니면 null)와 태그 자리 */
export interface RawPlaceholder { n: number | null; at: number; end: number }

/**
 * 날 칸의 그림 자리표시자를 차례대로(코덱스 23R — 글자 참조로 적은 번호를 못 읽어 짝 검사를 비켜 갔다).
 * @param raw - 모델이 낸 칸
 * @returns 자리표시자
 */
export function figurePlaceholders(raw: string): RawPlaceholder[] {
  return [...raw.matchAll(/<figure\b([^>]*)>/gi)].map((m) => {
    const value = attrValue(m[1], DATA_FIGURE_RE)?.trim() ?? '';
    const at = m.index ?? 0;
    return { n: /^\d{1,3}$/.test(value) ? Number(value) : null, at, end: at + m[0].length };
  });
}
