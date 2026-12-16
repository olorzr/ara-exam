import { createHost } from '@/lib/print/table-dom';
import { holdsDrawnSpace } from '@/lib/problem-bank/blanks';

/**
 * 지문 맨 위의 날글자를 문단으로 감싼다 — 인쇄 쪼개기(`splitPassagePieces`)는 맨 위 **요소**만 읽어 날글자가 통째로 빠졌다.
 *
 * 2026-12-05 운영 지문 11,028개 가운데 2개(「미스터 방」·「사씨남정기」 줄거리 첫 문장)가 문단 밖 글자로 시작해 문제지에
 * 그 문장이 안 찍혔다. 문제 은행 화면은 그대로 보여 줘, 옛한글 글꼴 판정도 화면과 인쇄가 다른 글을 봤다(코덱스 11·12R).
 * 맨 위에 이어진 날글자·꾸밈 태그(`<strong>`·`<u>`·`<span>`)는 한 문단으로 감싼다 — 꾸밈 태그를 낱낱이 두면 쪼개기가 하나씩
 * 제 블록으로 찍어 판정(한 낱말)과 인쇄(낱말 둘)가 갈렸다(코덱스 13R). 같은 날 운영에서 맨 위 꾸밈 태그는 그 2개 지문의
 * `<strong>[앞부분의 줄거리]</strong>` 뿐이었다.
 * ⚠️ 꾸밈 태그가 **아닌** 요소(`<li>` 등)는 무리를 끊고 감싸지 않는다 — `<p>` 안에 넣으면 다시 읽을 때 문단이 그 앞에서
 *    닫혀 뒤 글자가 도로 날글자가 됐다(13R).
 * ⚠️ 정화한 **뒤에** 부르고 다시 정화하지 않는다(`markFootnotes` 와 같은 규약).
 */

/** 문단 안에 들 수 있는 꾸밈 요소 — 이것과 날글자만 한 무리가 된다 */
const PHRASING_TAGS = new Set([
  'A', 'ABBR', 'B', 'BDI', 'BDO', 'BR', 'CITE', 'CODE', 'DEL', 'DFN', 'EM', 'I', 'IMG', 'INS', 'KBD', 'MARK', 'Q',
  'S', 'SAMP', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U', 'VAR', 'WBR',
]);

/**
 * 꾸밈 무리에 들 수 있는 노드인가 — 날글자 또는 **안쪽까지 전부** 꾸밈 요소인 요소.
 * ⚠️ `<span><p>…</p>글</span>` 처럼 안에 문단 요소가 든 꾸밈 태그는 무리를 끊고 그대로 둔다 — `<p>` 로 감싸면 다시 읽을 때
 *    안쪽 `<p>` 가 겉 문단을 닫아 뒤 글자가 날글자로 떨어졌다(코덱스 14R). 그대로 두면 쪼개기가 통째 한 블록으로 찍는다.
 */
function isPhrasing(node: ChildNode): boolean {
  if (node instanceof Element) {
    return PHRASING_TAGS.has(node.tagName)
      && Array.from(node.querySelectorAll('*')).every((d) => PHRASING_TAGS.has(d.tagName));
  }
  return node.nodeType === Node.TEXT_NODE;
}

/** 무리에 화면에 보이는 것이 있는가 — 공백·줄바꿈뿐이면 감싸지 않는다 */
function hasContent(run: ChildNode[]): boolean {
  return run.some((n) => (n.textContent ?? '').trim() !== ''
    || (n instanceof Element && (n.tagName === 'IMG' || n.querySelector('img') !== null || holdsDrawnSpace(n))));
}

/**
 * 맨 위 날글자·꾸밈 태그 무리를 `<p>` 로 감싼다.
 * @param html - **정화가 끝난** 지문 HTML
 * @returns 감싼 HTML. 감쌀 무리가 없거나 브라우저가 아니면 들어온 글자 그대로
 */
export function wrapBareText(html: string): string {
  const host = createHost(html);
  if (!host) return html;
  const runs: ChildNode[][] = [[]];
  for (const node of Array.from(host.childNodes)) {
    if (isPhrasing(node)) runs[runs.length - 1].push(node);
    else if (node.nodeType !== Node.COMMENT_NODE) runs.push([]);
  }
  let changed = false;
  for (const run of runs) {
    if (!hasContent(run)) continue;
    const p = host.ownerDocument.createElement('p');
    run[0].before(p);
    for (const node of run) p.appendChild(node);
    changed = true;
  }
  return changed ? host.innerHTML : html;
}
