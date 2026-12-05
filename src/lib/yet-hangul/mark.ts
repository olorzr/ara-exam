import { createHost } from '@/lib/print/table-dom';
import { hasYetHangul } from './detect';

/**
 * 옛한글 글꼴을 **옛 글자가 든 자리에만** 걸도록 HTML 에 표시를 붙인다.
 *
 * 원장님(2026-11-06): "글씨체가 다른 건 알겠는데 다 볼드체가 되어 있네. 어느 학교 기출인지 써 있는 거나 선지까지
 * 굵기 처리가 되어 있어서 너무 이상해." 예전에는 클래스를 문항 뿌리에 달아 출처 줄·번호·현대어 선지까지 나눔 옛한글로
 * 바뀌었다. 그 글꼴은 Regular 한 벌뿐인데 획이 Pretendard 400 보다 굵고, 700 을 청하는 자리는 가짜 굵게로 합성된다.
 * 넓은 글꼴이 된 긴 점선은 발문 상자를 옆 단까지 밀어내기도 했다(남신의주 41번).
 *
 * ⚠️ **데이터에 저장하지 않고 그릴 때 붙인다**(각주 `markFootnotes` 와 같은 규약). 정화기는 class 를 받지 않으므로
 *    **정화한 뒤에** 부르고 결과를 다시 정화하지 않는다. 옛 문제지·책 스냅샷에도 곧바로 적용된다.
 * ⚠️ 각주 표시 **뒤에** 부른다. 각주 표시는 문단을 새로 만들어 줄을 옮기므로, 먼저 표시하면 새 문단이 빠진다.
 * ⚠️ 지문은 쓰지 않는다 — 옛 글 지문은 통째로 명조(`yet-hangul-serif`, 교과서 관례), 옛 낱말을 예로 든 설명문 지문은
 *    옛 글자 덩이에만(`markYetHangulRuns`).
 */

/** globals.css 의 `.yet-hangul` 과 짝이다 */
export const YET_HANGUL_CLASS = 'yet-hangul';

/**
 * 글꼴을 거는 가장 작은 블록. 정화기가 받는 블록 태그 가운데 글을 직접 담는 것들이다.
 * `blockquote`·표·목록은 그릇이라 빠진다 — 그릇에 걸면 상자 말머리와 옆 문단까지 글꼴이 바뀐다.
 */
const LEAF_SELECTOR = 'p, li, td, th, h3, h4';

/** 옛 글자가 든 글자 노드들 — 고치는 동안 훑지 않으려고 먼저 모은다 */
function yetTextNodes(host: HTMLElement): Text[] {
  const walker = host.ownerDocument.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Text && hasYetHangul(node.data)) nodes.push(node);
  }
  return nodes;
}

/**
 * 글자 노드 하나를 표시한다 — 가장 안쪽 블록에, 블록이 없으면(옛 손입력 발문의 날글자) 그 글자만 span 으로.
 * @param node - 옛 글자가 든 글자 노드
 * @returns 손댔으면 true
 */
function markNode(node: Text): boolean {
  const parent = node.parentElement;
  if (!parent || parent.closest(`.${YET_HANGUL_CLASS}`)) return false;
  const leaf = parent.closest(LEAF_SELECTOR);
  if (leaf) {
    leaf.classList.add(YET_HANGUL_CLASS);
    return true;
  }
  const span = node.ownerDocument.createElement('span');
  span.className = YET_HANGUL_CLASS;
  parent.insertBefore(span, node);
  span.appendChild(node);
  return true;
}

/**
 * 정화한 발문·해설 HTML 에서 옛 글자가 든 블록에 글꼴 표시를 붙인다.
 * @param html - **정화가 끝난** HTML
 * @returns 표시가 붙은 HTML. 옛 글자가 없거나 브라우저가 아니면 들어온 글자 그대로
 */
export function markYetHangul(html: string): string {
  if (!hasYetHangul(html)) return html;
  const host = createHost(html);
  if (!host) return html;
  const changed = yetTextNodes(host).map(markNode).some(Boolean);
  return changed ? host.innerHTML : html;
}

/**
 * 음절 하나 — 완성형(뒤에 붙은 옛 중성·받침·방점까지 — '가ᆞᆫ' 은 한 글자다, 코덱스 5R), 첫가끝 초성·중성·종성 묶음, 초성 + 완성형('ᄇ사' = 옛 겹초성 음절),
 * 한양 PUA, 홀로 남은 방점. 옛 글자인지는 음절마다 가린다(`hasYetHangul` — NFC 로 접혀 현대 글자가 되면 아니다).
 * ⚠️ 덩이를 음절로 가르지 않고 자모 줄로 잡으면 자모로 갈린 현대 글자('ᄒᆞᆫ글' 의 '글')까지 옛 글꼴이 되고,
 *    'ᄇ사〮' 의 방점이 제 음절에서 떨어졌다(코덱스 3·4R).
 */
const SYLLABLE_RE = /[\u1100-\u115F\uA960-\uA97F]+[\uAC00-\uD7A3][\u1160-\u11A7\uD7B0-\uD7C6]*[\u11A8-\u11FF\uD7CB-\uD7FF]*[\u302E\u302F]*|[\u1100-\u115F\uA960-\uA97F]+[\u1160-\u11A7\uD7B0-\uD7C6]*[\u11A8-\u11FF\uD7CB-\uD7FF]*[\u302E\u302F]*|[\uAC00-\uD7A3][\u1160-\u11A7\uD7B0-\uD7C6]*[\u11A8-\u11FF\uD7CB-\uD7FF]*[\u302E\u302F]*|[\u1160-\u11A7\uD7B0-\uD7C6]+[\u11A8-\u11FF\uD7CB-\uD7FF]*[\u302E\u302F]*|[\u11A8-\u11FF\uD7CB-\uD7FF]+[\u302E\u302F]*|[\uE0BC-\uF8F7]+[\u302E\u302F]*|[\u302E\u302F]+/g;

/**
 * 화면에서 글자가 이어지는 자리를 끊는 요소 — 블록·줄바꿈·이미 표시한 자리. 꾸밈 태그(`<span>`·`<u>`)는 끊지 않는다.
 * ⚠️ 꾸밈 태그로 갈린 글자 노드를 따로 보면 `<span>가</span>ᆞᆫ` 의 '가' 가 빠지고 `<span>가</span>ᆫ` (화면엔 현대 '간')의
 *    받침만 옛 글꼴이 됐다(코덱스 6R) — 이어진 글자 노드를 한 줄로 이어 음절을 가른다.
 */
const RUN_BREAK_SELECTOR = `p, li, td, th, h1, h2, h3, h4, h5, h6, div, blockquote, figure, table, tr, ul, ol, br, hr, .${YET_HANGUL_CLASS}`;

/** 화면에서 이어지는 글자 노드 무리 */
function textGroups(host: HTMLElement): Text[][] {
  const walker = host.ownerDocument.createTreeWalker(host, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  const groups: Text[][] = [[]];
  let lastBlock: Element | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Element) {
      if (node.matches(RUN_BREAK_SELECTOR)) groups.push([]);
      continue;
    }
    if (!(node instanceof Text)) continue;
    // 이미 표시한 자리는 건드리지 않고 무리를 끊는다
    if (node.parentElement?.closest(`.${YET_HANGUL_CLASS}`)) {
      groups.push([]);
      lastBlock = null;
      continue;
    }
    // 블록을 닫고 나온 뒤의 글자도 끊는다(`<p>가</p>ᆞ` — 닫는 자리는 걷기에 안 보인다)
    const block = node.parentElement?.closest(RUN_BREAK_SELECTOR) ?? null;
    if (block !== lastBlock) groups.push([]);
    lastBlock = block;
    groups[groups.length - 1].push(node);
  }
  return groups.filter((g) => g.length > 0);
}

/**
 * 무리 하나에서 옛 음절이 이어진 자리를 찾아 글자 노드마다 span 으로 싼다.
 * @param group - 화면에서 이어지는 글자 노드들
 * @returns 손댔으면 true
 */
function wrapGroup(group: Text[]): boolean {
  const text = group.map((n) => n.data).join('');
  if (!hasYetHangul(text)) return false;
  const runs: Array<[number, number]> = [];
  for (const m of text.matchAll(SYLLABLE_RE)) {
    if (!hasYetHangul(m[0])) continue;
    const start = m.index ?? 0;
    const prev = runs[runs.length - 1];
    if (prev && prev[1] === start) prev[1] = start + m[0].length;
    else runs.push([start, start + m[0].length]);
  }
  if (runs.length === 0) return false;
  let offset = 0;
  for (const node of group) {
    const from = offset;
    offset += node.data.length;
    const local = runs
      .map(([a, b]): [number, number] => [Math.max(a, from) - from, Math.min(b, offset) - from])
      .filter(([a, b]) => a < b);
    if (local.length > 0) wrapRanges(node, local);
  }
  return true;
}

/** 글자 노드 하나의 몇 자리를 span 으로 싼다 */
function wrapRanges(node: Text, ranges: Array<[number, number]>): void {
  const doc = node.ownerDocument;
  const frag = doc.createDocumentFragment();
  let last = 0;
  for (const [start, end] of ranges) {
    if (start > last) frag.appendChild(doc.createTextNode(node.data.slice(last, start)));
    const span = doc.createElement('span');
    span.className = YET_HANGUL_CLASS;
    span.textContent = node.data.slice(start, end);
    frag.appendChild(span);
    last = end;
  }
  if (last < node.data.length) frag.appendChild(doc.createTextNode(node.data.slice(last)));
  node.replaceWith(frag);
}

/**
 * 옛 글자 덩이에만 글꼴 표시를 붙인다 — 옛 낱말을 예로 든 **설명문 지문**용(옛 글 지문은 통째로 명조, `isYetHangulText`).
 *
 * 문단째 거는 `markYetHangul` 을 지문에 쓰면 거의 모든 문단에 예가 있어 지문 전체가 나눔 옛한글(획이 굵다)로
 * 바뀐다(2026-12-05 신고 '굵기 설정이 되어 있는 보기').
 * ⚠️ 낱말째 싸지 말 것(코덱스 1R) — 문장 끝 마침표가 span 안에 들어가면 인쇄 쪽 나누기가 그 문장 끝에서 못 자른다
 *    (`cutCandidatesOf` 는 문단의 직계 글자 노드만 본다). 따옴표·조사는 앱 글꼴로 남는다.
 * ⚠️ 정화한 **뒤에** 부르고 다시 정화하지 않는다(`markYetHangul` 과 같은 규약).
 * @param html - **정화가 끝난** HTML
 * @returns 옛 글자 덩이가 `span.yet-hangul` 로 싸인 HTML. 옛 글자가 없거나 브라우저가 아니면 그대로
 */
export function markYetHangulRuns(html: string): string {
  if (!hasYetHangul(html)) return html;
  const host = createHost(html);
  if (!host) return html;
  const changed = textGroups(host).map(wrapGroup).some(Boolean);
  return changed ? host.innerHTML : html;
}

/**
 * 선지·표 칸·답처럼 React 가 그리는 자리의 글꼴 클래스.
 * @param text - 그 자리의 글(HTML 이어도 된다)
 * @returns 옛 글자가 있으면 `yet-hangul`, 없으면 undefined(`className` 에 그대로 넘긴다)
 */
export function yetHangulClass(text: string): string | undefined {
  return hasYetHangul(text) ? YET_HANGUL_CLASS : undefined;
}
