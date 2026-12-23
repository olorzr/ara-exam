/**
 * 두 읽기를 견줄 때 쓰는 느슨한 글(순수 함수) — **보이는 글자**만 남기고 적는 버릇의 차이는 같게 본다.
 *
 * 같게 보는 것: 띄어쓰기·줄바꿈·문단 나누기, 밑줄 글자(`____`)의 길이, 꺾쇠(〈보기〉·<보기>·&lt;보기&gt;·보기 상자), 따옴표·줄표·가운뎃점 모양,
 * 전각·반각, 굵게·색. 원장님 결정(2026-12-23): 표기만 다른 것은 선생님께 묻지 않는다.
 * 다르게 보는 것: 글자, 그리고 글자마다의 **밑줄·네모·취소선·위첨자·아래첨자**(무엇을 묻는지 가리키는 표시라서).
 */
import { decodeEntities } from '@/lib/problem-ocr/field-fidelity';

/** 글자에 걸린 표시 */
const MARK_BITS: Readonly<Record<string, number>> = { u: 1, sup: 2, sub: 4, code: 8, s: 16 };
const TOKEN_RE = /<!--[\s\S]*?-->|<(\/)?([a-z][a-z0-9]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)|</gi;
const BOX_RE = /\bdata-box\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
/** 화면에서 줄이 바뀌는 요소 — 발췌에서 띄어쓰기로 보인다 */
const LINE_TAGS: ReadonlySet<string> = new Set(['p', 'div', 'br', 'li', 'tr', 'td', 'th', 'blockquote', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

/** 견주는 글 */
export interface LooseText {
  /** 견주는 글자(코드 포인트마다 하나) */
  chars: string[];
  /** 글자마다의 표시(밑줄 1 · 위첨자 2 · 아래첨자 4 · 네모 8 · 취소선 16) */
  marks: number[];
  /** 글자마다 `visible` 에서의 자리 */
  at: number[];
  /** 띄어쓰기까지 있는 보이는 글(코드 포인트마다 하나) — 발췌용 */
  visible: string[];
  /** 글자마다 몇 번째 표 안인가(1부터, 표 밖은 0 — 표 안의 표는 바깥 표로) */
  tableAt: number[];
  /** 글자마다 몇 번째 칸 안인가(1부터, 칸 밖은 0) */
  cellAt: number[];
  /** 글자마다 상자(`<blockquote>`) 안인가 */
  boxed: boolean[];
  /** 표 수 */
  tables: number;
}

const SAME: ReadonlyArray<[RegExp, string]> = [
  [/[‘’‚‛′`´]/, "'"], [/[“”„‟″]/, '"'], [/[‐‑‒–—―−─~∼〜～]/, '-'], [/[·•・∙⋅ㆍ‧]/, '·'], [/[＿_]/, '_'], [/[…⋯]/, '…'],
];
/** 견주지 않는 글자 — 띄어쓰기·안 보이는 글자·이름 꺾쇠. `<`·`>` 는 부등호일 수 있어 짝일 때만 걷는다(dropBrackets) */
const SKIP_RE = /[\s\u200b-\u200f\u2060\ufeff〈〉《》]/u;
/** 짝으로 볼 꺾쇠 안의 글 — 앞뒤가 띄어 있지 않은 짧은 이름 */
const BRACKETED_RE = /^[^\s<>=]([^<>=]{0,18}[^\s<>=])?$/u;

/** 견줄 글자(빈 글이면 견주지 않는다) */
function looseChar(ch: string): string {
  if (SKIP_RE.test(ch)) return '';
  const hit = SAME.find(([re]) => re.test(ch));
  if (hit) return hit[1];
  const code = ch.codePointAt(0) ?? 0;
  return code >= 0xff01 && code <= 0xff5e ? String.fromCharCode(code - 0xfee0) : ch;
}

/** 이어지는 밑줄 글자·말줄임표는 하나로(빈칸 길이·점 수 차이) */
const COLLAPSE: ReadonlySet<string> = new Set(['_', '…']);

/** 밑줄 그은 빈칸(`<u>&nbsp;&nbsp;</u>`) — 채울 자리라 `____` 와 같게 본다 */
const BLANK_RE = /^(?:\s|&nbsp;|&#160;|&#xa0;)*$/i;
const NBSP_RE = /\u00a0|&nbsp;|&#160;|&#xa0;/i;

/** 글 토막(HTML 글자 그대로)의 보이는 글 — 밑줄 그은 빈칸은 `_` */
function tokenText(raw: string, mark: number): string {
  const blank = (mark & MARK_BITS.u) !== 0 && BLANK_RE.test(raw) && NBSP_RE.test(raw);
  return blank ? '_' : decodeEntities(raw);
}

function pushText(out: LooseText, text: string, mark: number, table: number, cell: number, boxed: boolean): void {
  for (const ch of text.normalize('NFC')) {
    const c = looseChar(ch);
    // '..'·'…..' 은 말줄임표다 — 마침표 하나와는 다르게 본다(말끝을 흐리는 대사)
    if (c === '.' && (out.chars.at(-1) === '.' || out.chars.at(-1) === '…')) out.chars[out.chars.length - 1] = '…';
    else if (c !== '' && !(COLLAPSE.has(c) && out.chars.at(-1) === c)) {
      out.chars.push(c);
      // 빈칸은 밑줄로 그었든 '____' 로 적었든 같다
      out.marks.push(c === '_' ? mark & ~MARK_BITS.u : mark);
      out.tableAt.push(table);
      out.cellAt.push(cell);
      out.boxed.push(boxed);
      out.at.push(out.visible.length);
    }
    out.visible.push(/\s/.test(ch) ? ' ' : ch);
  }
}

/** 이름을 감싼 `<보기>` 의 꺾쇠를 걷는다(〈보기〉 와 같게) — 짝이 없는 `a < b` 의 부등호는 남긴다 */
function dropBrackets(t: LooseText): void {
  const drop = new Set<number>();
  t.chars.forEach((c, i) => {
    if (c !== '<') return;
    const end = t.chars.findIndex((d, k) => k > i && (d === '<' || d === '>'));
    if (end < 0 || t.chars[end] !== '>') return;
    if (BRACKETED_RE.test(t.visible.slice(t.at[i] + 1, t.at[end]).join(''))) drop.add(i).add(end);
  });
  if (drop.size === 0) return;
  const keep = <T>(list: T[]): T[] => list.filter((_, i) => !drop.has(i));
  Object.assign(t, { chars: keep(t.chars), marks: keep(t.marks), at: keep(t.at), tableAt: keep(t.tableAt), cellAt: keep(t.cellAt), boxed: keep(t.boxed) });
}

/**
 * HTML → 견주는 글.
 * @param html - 본문
 * @returns 견주는 글
 */
export function looseText(html: string): LooseText {
  const out: LooseText = { chars: [], marks: [], at: [], visible: [], tableAt: [], cellAt: [], boxed: [], tables: 0 };
  const open: string[] = [];
  const mark = () => open.reduce((m, t) => m | MARK_BITS[t], 0);
  let depth = 0;
  let outer = 0;
  let cell = 0;
  let boxes = 0;
  const push = (text: string, bits = mark()) => pushText(out, text, bits, depth > 0 ? outer : 0, depth > 0 ? cell : 0, boxes > 0);
  for (const m of html.matchAll(TOKEN_RE)) {
    if (m[4] !== undefined) { push(tokenText(m[4], mark())); continue; }
    if (m[2] === undefined) { if (m[0] === '<') push('<'); continue; }
    const tag = m[2].toLowerCase();
    if (LINE_TAGS.has(tag)) out.visible.push(' ');
    if ((tag === 'td' || tag === 'th') && !m[1]) cell += 1;
    if (tag === 'table') {
      if (!m[1]) { out.tables += 1; if (depth === 0) outer += 1; }
      depth = Math.max(0, depth + (m[1] ? -1 : 1));
    }
    if (tag in MARK_BITS) {
      if (!m[1]) open.push(tag);
      else if (open.includes(tag)) open.splice(open.lastIndexOf(tag), 1);
    }
    if (tag === 'blockquote') boxes = Math.max(0, boxes + (m[1] ? -1 : 1));
    const box = tag === 'blockquote' && !m[1] ? BOX_RE.exec(m[3]) : null;
    if (box) push(`${decodeEntities(box[1] ?? box[2] ?? '')} `, 0);
  }
  dropBrackets(out);
  return out;
}

/**
 * 발췌 — 견주는 글자 [from, to) 를 둘레 몇 글자와 함께 보이는 글로.
 * @param t - 견주는 글
 * @param from - 시작
 * @param to - 끝(안 든다)
 * @param around - 둘레 글자 수
 * @param max - 글자 상한
 * @returns 발췌(띄어쓰기 무리는 한 칸)
 */
export function excerpt(t: LooseText, from: number, to: number, around: number, max: number): string {
  if (t.at.length === 0) return '';
  const last = t.at.length - 1;
  const a = t.at[Math.min(Math.max(0, from - around), last)];
  const b = t.at[Math.min(Math.max(0, to - 1 + around), last)] + 1;
  const text = t.visible.slice(a, b).join('').replace(/\s+/g, ' ').trim();
  const chars = [...text];
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('')}…`;
}
