/**
 * 읽기 견주기의 모양 — 글자와 **뜻 있는 꾸밈**(밑줄·굵게·기울임·위첨자·네모·색 글자·〈보기〉 상자)을 함께 본다(순수 함수, 코덱스 17R).
 *
 * 글자만 견주면 `<u>ㄱ</u>` 를 놓친 읽기와 같다고 보아 밑줄이 사라졌다 — 무엇을 묻는지 가리키는 표시다. 그래서 읽기를
 * '글자 + 꾸밈 구간(종류@시작-끝)' 으로 바꾸고(띄어쓰기는 무리를 한 칸으로 남긴다 — 낱말 경계가 바뀌면 다른 글이다, 코덱스 29R), 한 읽기가 다른 읽기를 품는다는 것은 **글자가 들어 있고 그 자리의
 * 꾸밈도 모두 있다**는 뜻이다. **표의 줄·칸 경계는 글자로 넣는다** — 표를 문단으로 읽은 읽기와 같은 글로 보면 표가 사라졌다(코덱스 18R).
 * **줄바꿈(`<br>`)과 문단 시작(`<p>`)도 글자로 넣는다** — 한 묶음이 시의 행을 둘로 읽었는데 주인이 한 줄로 읽은 것을 '들어 있다' 로
 * 보아 행이 사라졌다(코덱스 20R).
 * **그림 자리표시자도 그 자리에 글자로 넣는다**(`figureId` 를 주면 어느 그림인지까지, 코덱스 21R).
 * 서버(크론)에서도 돌아 DOM 없이 태그를 직접 읽는다.
 *
 * **태그·속성은 골라 보지 않는다**(코덱스 25R) — 남은 요소와 속성(값까지)을 **모두** 꾸밈으로 적는다. 그래서 정화 전·뒤를 같은
 * 모양으로 견주면 정화가 지운 요소·속성이 곧 드러난다(`photo-markup.markupLost`, 코덱스 26R).
 * **블록 요소는 연 자리·닫은 자리·깊이를 함께 적는다**(`종류^깊이@시작-끝`, 코덱스 26R) — 연 자리만 적으면 표 칸 안의 글과 표 뒤의 글,
 * 목록 둘과 겹친 목록이 같아 보였다. 빈 요소(br·hr·col)는 자리 하나(`종류^깊이@자리`).
 * **그 밖의 꾸밈도 겹친 깊이를 적는다**(`종류^겹@시작-끝` — 겹 = 그 요소를 열 때 열려 있던 블록 아닌 꾸밈 요소 수 —
 * 블록 깊이와 따로 센다, 코덱스 27R) — 같은 구간의
 * 빨간·흰 바탕 span 둘의 안팎이 뒤바뀐 읽기가 같아 보였다(안쪽이 그려진다).
 * **style 은 선언 전체를 차례대로 적는다**(대소문자·구두점 둘레 띄어쓰기만 걷고 `!important` 는 남긴다, 코덱스 27R —
 * 값 사이 띄어쓰기는 한 칸으로 남긴다: 다 걷으면 `rgb(25 50 0)` 과 `rgb(255 0 0)` 이 같았다, 28R) — 속성마다 마지막 선언만 견주면
 * `red !important; white` 를 정화기가 앞 선언만 지워 흰 바탕으로 바꾼 것이 같아 보였다. 같은 뜻의 다른 차례도 다르게 본다(막는 쪽).
 * 같게 보는 다름은 이 목록뿐이다: 속성 차례 · style 의 띄어쓰기·대소문자 · b=strong · i=em · del=s=strike · 속성 없는 span·tbody
 * (정화기가 표에 tbody 를 끼운다) · colspan·rowspan 의 1 · 그림 번호(`figureId` 로 따로 견준다) · 주석 · 글자 참조(`decodeEntities`).
 */
import { decodeEntities } from './field-fidelity';

const NAME_ALIAS: Readonly<Record<string, string>> = { strong: 'b', em: 'i', del: 's', strike: 's' };
/** 연 자리·닫은 자리·깊이를 적는 블록 요소 */
const BLOCK_TAGS: ReadonlySet<string> = new Set([
  'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'figure', 'div', 'blockquote',
  'table', 'caption', 'colgroup', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th',
]);
/**
 * 블록 요소인가 — 연 자리·닫은 자리·깊이를 적는 요소.
 * @param tag - 소문자 태그 이름
 * @returns 블록이면 true
 */
export function isBlockTag(tag: string): boolean {
  return BLOCK_TAGS.has(tag);
}

/** 닫는 태그가 없는 요소 — 자리 하나 */
const VOID_TAGS: ReadonlySet<string> = new Set(['br', 'hr', 'col', 'img', 'wbr']);
/** 속성이 없으면 뜻이 없는 요소 */
const BARE_SILENT: ReadonlySet<string> = new Set(['span', 'tbody']);
/** 그 값이면 없는 것과 같은 속성 */
const DEFAULT_ATTR: Readonly<Record<string, string>> = { colspan: '1', rowspan: '1' };
const ATTR_RE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const TOKEN_RE = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>|([^<]+)|</g;

/** 표 줄(tr)·칸(td·th) 경계 — 글자에 섞여 들어가 표 모양이 다르면 서로 품지 못한다. 머리 칸·합친 칸도 갈라 적는다(코덱스 19R) */
const TABLE_ROW = '\u0002';
const TABLE_CELL = '\u0001';
const TABLE_HEAD_CELL = '\u0003';
const ROW_SPAN = '\u0004';
const COL_SPAN = '\u0005';
/** 줄바꿈(br)·문단 시작(p) — 시의 행·문단 경계(코덱스 20R) */
const LINE_BREAK = '\u0006';
const PARA_START = '\u0007';
/** 그림 자리표시자(`<figure data-figure>`) — 뒤에 그림 이름 글자가 붙을 수 있다(코덱스 21R) */
const FIGURE_AT = '\u0008';
/** 띄어쓰기만 든 채 눈에 보이는 꾸밈(색칠한 빈칸·밑줄 빈칸) — 빈칸 하나로 적는다(코덱스 30R) */
const MARKED_BLANK = '\u000e';
/** 합친 칸 수를 적는 상한(그 이상은 같은 것으로) */
const SPAN_MAX = 50;

function spanOf(attrs: string, name: string): number {
  const n = Number(new RegExp(`${name}\\s*=\\s*["']?(\\d+)`, 'i').exec(attrs)?.[1] ?? 1);
  return Math.min(SPAN_MAX, Math.max(1, Number.isFinite(n) ? n : 1));
}

/** 칸 하나의 경계 글자 — 머리 칸·합친 줄 수·합친 칸 수까지 */
function cellToken(tag: string, attrs: string): string {
  return (tag === 'th' ? TABLE_HEAD_CELL : TABLE_CELL)
    + ROW_SPAN.repeat(spanOf(attrs, 'rowspan') - 1) + COL_SPAN.repeat(spanOf(attrs, 'colspan') - 1);
}

/** 견줄 모양 */
export interface Reading {
  /** 글자(NFC) — 띄어쓰기 무리는 한 칸, 블록·구조 경계의 띄어쓰기는 뺀다(코덱스 29R) */
  text: string;
  /** 꾸밈 — 블록 '종류^깊이@시작-끝', 빈 요소 '종류^깊이@자리', 그 밖 '종류^겹@시작-끝'(글자 자리) */
  marks: string[];
}

/** CSS 구두점(`:` `,` `(` `)` `!`) 둘레의 띄어쓰기 — 값 사이 띄어쓰기는 토큰 경계라 남긴다(`rgb(25 50 0)` ≠ `rgb(255 0 0)`, 코덱스 28R) */
const CSS_PUNCT_SPACE_RE = /\s*([:,()!])\s*/g;

/** style 값 — 선언 전체를 적힌 차례대로(겹친 선언·`!important` 그대로), 띄어쓰기 무리는 한 칸·구두점 둘레만 걷고 소문자로(빈 선언은 뺀다) */
function styleSig(value: string): string {
  return value.split(';')
    .map((d) => d.replace(/\s+/g, ' ').replace(CSS_PUNCT_SPACE_RE, '$1').trim().toLowerCase())
    .filter((d) => d !== '').join(';');
}

/** 요소의 속성 — 이름 차례로, 같게 보는 다름을 걷은 값 */
function attrSig(tag: string, attrs: string): string {
  const out: string[] = [];
  for (const m of attrs.matchAll(ATTR_RE)) {
    const name = m[1].toLowerCase();
    let value = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '').trim();
    if (name === 'style') value = styleSig(value);
    if ((name === 'style' && !value) || DEFAULT_ATTR[name] === value || (tag === 'figure' && name === 'data-figure')) continue;
    out.push(`${name}=${value}`);
  }
  return out.sort().join(',');
}

/** 요소의 꾸밈 종류 — 속성 없는 span·tbody 는 뜻이 없어 null */
function markKind(tag: string, attrs: string): string | null {
  const sig = attrSig(tag, attrs);
  if (BARE_SILENT.has(tag) && !sig) return null;
  return (NAME_ALIAS[tag] ?? tag) + (sig ? `[${sig}]` : '');
}

/** 글자에 섞어 넣는 구조 경계 — 문단 시작·줄바꿈·그림 자리·표 줄·칸 */
function structureToken(tag: string, attrs: string, figureId?: (n: number) => string): string {
  if (tag === 'br') return LINE_BREAK;
  if (tag === 'p') return PARA_START;
  if (tag === 'figure') return FIGURE_AT + (figureId?.(Number(/data-figure\s*=\s*["']?(\d+)/i.exec(attrs)?.[1] ?? 0)) ?? '');
  if (tag === 'tr') return TABLE_ROW;
  if (tag === 'td' || tag === 'th') return cellToken(tag, attrs);
  return '';
}

/** depth = 열려 있던 블록 수(블록 깊이), nest = 열려 있던 블록 아닌 꾸밈 요소 수(꾸밈 겹) */
interface OpenEl { tag: string; kind: string | null; block: boolean; depth: number; nest: number; start: number; before: Gap; spaced: boolean }
/**
 * 띄어쓰기 상태(코덱스 29R) — 'edge' 블록·구조 경계 뒤(띄어쓰기가 보이지 않는다) · 'space' 띄어쓰기를 지나왔는데 아직 안 적었다 · 'none'.
 * 한 칸은 다음 보이는 글자 앞에 적는다 — 그래서 블록 끝 앞의 띄어쓰기는 적히지 않는다.
 */
type Gap = 'edge' | 'space' | 'none';
interface Walk { text: string; marks: string[]; open: OpenEl[]; depth: number; nest: number; gap: Gap }

/**
 * 글 조각을 읽기에 더한다 — 띄어쓰기 무리는 한 칸으로 남기고(낱말 경계는 글자다: `아버지가방에` ≠ `아버지가 방에`, 코덱스 29R),
 * 블록·구조 경계에 닿은 띄어쓰기는 버린다. 한 칸을 적을 때 그 자리에서 막 연 꾸밈(아직 글자가 없다)은 한 칸 뒤에서 연 것으로 옮겨,
 * 꾸밈을 띄어쓰기 앞에서 열든 뒤에서 열든(`가 <u>나</u>` · `가<u> 나</u>`) 같게 읽는다. 닫기도 같다(한 칸은 닫은 뒤에 적힌다).
 */
function addText(w: Walk, raw: string): void {
  for (const part of raw.split(/(\s+)/)) {
    if (part === '') continue;
    if (/^\s+$/.test(part)) {
      for (const e of w.open) e.spaced = true;
      if (w.gap === 'none') w.gap = 'space';
      continue;
    }
    if (w.gap === 'space') {
      const at = w.text.length;
      w.text += ' ';
      for (const e of w.open) if (e.start === at && !e.block) e.start = at + 1;
    }
    w.gap = 'none';
    w.text += part;
  }
}

/** 띄어쓰기만 덮어도 보이는 꾸밈인가 — 속성(색·바탕)이 있거나 밑줄·취소선. 굵게·기울임은 빈칸에서 안 보인다 */
function showsOnBlank(kind: string): boolean {
  return kind.includes('[') || kind === 'u' || kind === 's';
}

/** 띄어쓰기만 든 보이는 꾸밈을 빈칸 글자로 적는다 — 적지 않으면 색칠한 빈칸이 보통 띄어쓰기와 같아 보였다(코덱스 30R) */
function markBlank(w: Walk, e: OpenEl): void {
  if (!e.kind || e.block || !e.spaced || w.text.length > e.start || !showsOnBlank(e.kind)) return;
  w.gap = e.before;
  addText(w, MARKED_BLANK);
  e.start = w.text.length - 1;
}

function closeEl(w: Walk, e: OpenEl): void {
  markBlank(w, e);
  if (BLOCK_TAGS.has(e.tag)) w.gap = 'edge';
  if (e.kind && !e.block) w.nest -= 1;
  if (e.block) {
    w.depth -= 1;
    w.marks.push(`${e.kind}^${e.depth}@${e.start}-${w.text.length}`);
  } else if (e.kind && w.text.length > e.start) {
    w.marks.push(`${e.kind}^${e.nest}@${e.start}-${w.text.length}`);
  }
}

function openEl(w: Walk, tag: string, attrs: string, figureId?: (n: number) => string): void {
  const token = structureToken(tag, attrs, figureId);
  if (token || BLOCK_TAGS.has(tag)) w.gap = 'edge';
  w.text += token;
  const kind = markKind(tag, attrs);
  if (VOID_TAGS.has(tag)) { if (kind) w.marks.push(`${kind}^${w.depth}@${w.text.length}`); return; }
  if (/\/\s*$/.test(attrs)) return;
  const block = kind !== null && BLOCK_TAGS.has(tag);
  w.open.push({ tag, kind, block, depth: w.depth, nest: w.nest, start: w.text.length, before: w.gap, spaced: false });
  if (block) w.depth += 1;
  else if (kind) w.nest += 1;
}

/**
 * HTML → 견줄 모양.
 * @param html - HTML(정화 전이든 뒤든 — 같은 규칙으로 읽는다)
 * @param figureId - 자리표시자 번호 → 그 그림의 이름 글자(없으면 자리만)
 * @returns 글자와 꾸밈
 */
export function toReading(html: string, figureId?: (n: number) => string): Reading {
  const w: Walk = { text: '', marks: [], open: [], depth: 0, nest: 0, gap: 'edge' };
  for (const m of html.normalize('NFC').replace(/<!--[\s\S]*?-->/g, '').matchAll(TOKEN_RE)) {
    if (m[2] === undefined) { addText(w, decodeEntities(m[4] ?? '<')); continue; }
    const tag = m[2].toLowerCase();
    if (!m[1]) { openEl(w, tag, m[3], figureId); continue; }
    const at = w.open.map((e) => e.tag).lastIndexOf(tag);
    if (at >= 0) for (const e of w.open.splice(at).reverse()) closeEl(w, e);
  }
  for (const e of w.open.reverse()) closeEl(w, e);
  return { text: w.text, marks: w.marks.sort() };
}

interface Mark { kind: string; start: number; end: number | null }

function parseMark(mark: string): Mark {
  const m = /^(.*)@(-?\d+)(?:-(-?\d+))?$/.exec(mark);
  return m ? { kind: m[1], start: Number(m[2]), end: m[3] === undefined ? null : Number(m[3]) } : { kind: mark, start: 0, end: null };
}

const markText = (m: Mark, by: number): string => `${m.kind}@${m.start + by}${m.end === null ? '' : `-${m.end + by}`}`;

/** 이어지는 조각의 끝 문단 — 속성 없는 맨 바깥 문단만 쪽 경계에서 열리거나 안 닫힐 수 있다 */
const LOOSE_PARAGRAPH = 'p^0';

/**
 * 큰 읽기가 작은 읽기를 품는가 — 작은 글자가 어딘가에 들어 있고, 그 자리로 옮긴 작은 쪽의 꾸밈이 모두 큰 쪽에 **같은 구간으로** 있다.
 * 이어지는 조각의 규칙(코덱스 26R): 작은 쪽 맨 앞의 문단 시작 글자는 빼고 견주며, **속성 없는 맨 바깥 문단 둘만** 느슨하다 —
 * 맨 앞 문단(시작 글자 바로 뒤에서 연 것)은 큰 쪽에서 더 앞에서 열려도 되고, 맨 끝 문단(작은 쪽 끝에서 닫힌 것)은 큰 쪽에서 더 뒤에서
 * 닫혀도 된다. 그 밖의 블록(표·목록·칸·상자)은 연 자리·닫은 자리·깊이가 모두 같아야 한다 — 쪽 끝에서 잘린 표·목록은 막힌다.
 * @param big - 품을 읽기
 * @param whole - 들어갈 읽기
 * @returns 품으면 true
 */
export function containsReading(big: Reading, whole: Reading): boolean {
  const lead = whole.text.length - whole.text.replace(new RegExp(`^${PARA_START}+`), '').length;
  const text = whole.text.slice(lead);
  const marks = whole.marks.map(parseMark).map((m) => ({ ...m, start: m.start - lead, end: m.end === null ? null : m.end - lead }));
  const head = lead > 0 ? marks.findIndex((m) => m.kind === LOOSE_PARAGRAPH && m.start === 0) : -1;
  const tail = marks.findLastIndex((m) => m.kind === LOOSE_PARAGRAPH && m.end === text.length);
  const have = new Set(big.marks);
  const paragraphs = big.marks.map(parseMark).filter((m) => m.kind === LOOSE_PARAGRAPH);
  const looseOk = (m: Mark, at: number, openStart: boolean, openEnd: boolean): boolean => paragraphs.some((p) =>
    (openStart ? p.start <= m.start + at : p.start === m.start + at)
    && (openEnd ? (p.end ?? 0) >= (m.end ?? 0) + at : p.end === (m.end ?? 0) + at));
  for (let at = big.text.indexOf(text); at >= 0; at = big.text.indexOf(text, at + 1)) {
    const fits = marks.every((m, i) => (i === head || i === tail
      ? looseOk(m, at, i === head, i === tail)
      : have.has(markText(m, at))));
    if (fits) return true;
    if (!text) return false;
  }
  return false;
}

/**
 * 두 읽기가 글자·꾸밈 자리까지 똑같은가(자리까지 견준다 — 같은 글이 앞에 한 번 더 있어도 맞다고 하지 않는다, 코덱스 20R).
 * @param a - 읽기
 * @param b - 읽기
 * @returns 같으면 true
 */
export function identicalReading(a: Reading, b: Reading): boolean {
  return a.text === b.text && a.marks.length === b.marks.length && a.marks.every((m, i) => m === b.marks[i]);
}
