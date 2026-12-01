import { splitHtmlBlocks } from '@/lib/print/split-html-blocks';
import { createHost } from '@/lib/print/table-dom';
import { isEmptyParagraph } from './html-trim';

/**
 * 해설을 **문단 조각**으로 가른다 — 인쇄 블록 하나는 쪽·단을 넘겨 쪼갤 수 없어서, 긴 해설을 통째로 두면
 * 한 단을 넘기는 순간 `transform: scale()` 로 줄어 찍히거나 단 끝에 큰 빈자리가 남는다.
 *
 * 교사용의 긴 해설(`blocks.ts`)과 답지의 해설(`AnswerKeyBlocks`, 2026-12-02 2단)이 **같은 함수**를 쓴다 —
 * 두 벌로 두면 한쪽만 고쳐진다.
 */

/** 문단처럼 제 줄을 차지하는 요소 — 이것들만 최상위에 있으면 갈라도 모양이 그대로다 */
const BLOCK_TAGS = new Set([
  'P', 'DIV', 'TABLE', 'UL', 'OL', 'DL', 'BLOCKQUOTE', 'FIGURE', 'HR', 'PRE',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'SECTION',
]);

/**
 * HTML 이 접어 없애는 공백뿐인가 — `&nbsp;`·전각 공백은 화면에 빈자리를 남기므로 여기 들지 않는다
 * (`trim()` 은 그것까지 걷어, 문단 사이의 `&nbsp;` 빈 줄이 갈 때 사라졌다 — 코덱스 1R).
 */
const HTML_COLLAPSIBLE = /^[ \t\n\f\r]*$/;

/**
 * 최상위가 전부 문단 같은 요소인가.
 *
 * ⚠️ `splitHtmlBlocks` 는 최상위 **요소**만 돌려준다 — 태그로 감싸이지 않은 글자가 문단 사이에 끼어 있으면
 *    그 글자가 말없이 사라진다. 꾸밈 태그(`<strong>`·`<u>`)가 최상위에 있으면 한 줄이던 글이 조각마다 줄을 바꾼다.
 *    둘 다 갈지 않고 통째로 둔다.
 */
function splitsCleanly(host: HTMLElement): boolean {
  return Array.from(host.childNodes).every((node) => {
    if (node.nodeType === Node.TEXT_NODE) return HTML_COLLAPSIBLE.test(node.textContent ?? '');
    if (node.nodeType === Node.COMMENT_NODE) return true;
    return node instanceof Element && BLOCK_TAGS.has(node.tagName);
  });
}

/**
 * 정화한 해설 HTML 을 최상위 문단 조각으로 가른다. 가장자리 빈 문단은 걷는다.
 * @param clean - `explanationHtml` 이 돌려준 값(다시 정화하지 않는다)
 * @returns 조각 목록 — 비었으면 빈 배열, 갈 수 없으면 통째로 한 조각
 */
export function explanationParts(clean: string): string[] {
  if (!clean.trim()) return [];
  const host = createHost(clean);
  if (!host || !splitsCleanly(host)) return [clean];
  const parts = keepHeadingsWithNext(trimPlainEdges(splitHtmlBlocks(clean)));
  return parts.length > 0 ? parts : [clean];
}

/** 서식(배경색 등)이 붙은 문단 — 글자가 없어도 색 띠로 찍힌다 */
const STYLED_PARAGRAPH = /^\s*<p\s[^>]*\bstyle=/i;

/**
 * 가장자리의 **꾸밈 없는** 빈 문단을 걷는다(편집기가 표 뒤에 붙이는 빈 줄 — html-trim.ts). 배경색이 붙은 빈 문단은
 * 색 띠로 찍히므로 남긴다 — 한 덩어리로 찍던 예전 답지에서 보이던 것이다(코덱스 10R).
 */
function trimPlainEdges(parts: string[]): string[] {
  const plainEmpty = (part: string) => isEmptyParagraph(part) && !STYLED_PARAGRAPH.test(part);
  let start = 0;
  let end = parts.length;
  while (start < end && plainEmpty(parts[start])) start += 1;
  while (end > start && plainEmpty(parts[end - 1])) end -= 1;
  return parts.slice(start, end);
}

/** 줄 안에 보이는 것이 있는 요소 — 글자가 없어도 이것이 있으면 빈 줄이 아니다(밑줄·네모 빈칸은 선, 9R · 배경색 글자는 색 띠, 16R) */
const VISIBLE_INLINE = 'img, table, hr, figure, svg, video, input, u, code, s, del, ins, mark, [style]';

/**
 * 보이는 글자가 없는 문단 하나인가 — `<p><br></p>` 뿐 아니라 서식만 남은 `<p><strong>&nbsp;</strong></p>` 도(코덱스 8R).
 * HTML 은 그대로 두고 판정에만 쓴다(빈 줄은 원문의 빈 줄이라 지우지 않는다).
 */
function isBlankLine(part: string): boolean {
  if (STYLED_PARAGRAPH.test(part)) return false;
  if (isEmptyParagraph(part)) return true;
  const host = createHost(part);
  const only = host?.firstElementChild;
  if (!host || !only || host.children.length !== 1 || only.tagName !== 'P') return false;
  return (only.textContent ?? '').replace(/[\s 　​]/g, '') === '' && !only.querySelector(VISIBLE_INLINE);
}

/** 소제목(`<h1>`~`<h6>`)으로 시작하는 조각 */
const HEADING_PART = /^\s*<h[1-6][\s>]/i;

/**
 * 소제목은 뒤 조각과 한 조각으로 묶는다 — 따로 두면 단·쪽 끝에 '오답 풀이' 제목만 남고 본문은 다음 단에서 시작한다
 * (코덱스 6R, 답지 띠를 첫 해설과 한 블록에 두는 것과 같은 까닭). 소제목·빈 줄이 이어지면 다 같이 첫 본문에 붙는다.
 */
function keepHeadingsWithNext(parts: readonly string[]): string[] {
  const out: string[] = [];
  let pending = '';
  for (const part of parts) {
    // 소제목 뒤 빈 줄도 기다린다 — 빈 줄에만 붙이면 제목과 빈 줄만 단 끝에 남는다(코덱스 7R)
    if (HEADING_PART.test(part) || (pending && isBlankLine(part))) { pending += part; continue; }
    out.push(pending + part);
    pending = '';
  }
  if (pending) out.push(pending);
  return out;
}
