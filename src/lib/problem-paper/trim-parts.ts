/**
 * '묻는 작품만 인쇄'(trim-works.ts)의 판정이 견주는 글 — 안 보이는 글자 걷기·전각 접기와, 남는 지문을 덩이(문단·줄·칸·상자
 * 경계)마다 끊은 글. trim-mentions.ts 가 300줄에 닿아 뗐다(trim-mentions 가 `INVISIBLE_RE`·`foldWidth` 를 다시 내보낸다).
 */

/** 화면에 안 보이는 글자 — 공백·폭 없는 글자·채움 글자(sql/138 mini_mock_html_visible 의 목록과 같은 갈래) */
export const INVISIBLE_RE = /[\t\n\v\f\r\u0020\u00a0\u00ad\u034f\u061c\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0]/gu;

/** 전각 영문·숫자·기호(U+FF01~FF5E) — 반각과 같은 글자로 본다(`［Ａ］`·`＜보기＞` 가 `[A]`·`<보기>` 와 같게, 코덱스 r48) */
const FULLWIDTH_RE = /[\uff01-\uff5e]/gu;
/** 전각 글자를 반각으로 접는 거리 */
const FULLWIDTH_OFFSET = 0xfee0;

/**
 * 전각 영문·숫자·기호를 반각으로 접는다 — 참조 글과 저장된 표시 양쪽에 같은 규칙을 건다. 원문자(㉠)·〈 〉 는 그대로다
 * @param text - 글
 * @returns 접은 글
 */
export function foldWidth(text: string): string {
  return text.replace(FULLWIDTH_RE, (ch) => String.fromCharCode(ch.charCodeAt(0) - FULLWIDTH_OFFSET));
}

/**
 * 견줄 글 — 안 보이는 글자를 걷고 전각을 접고 NFC 로 맞춘다
 * @param text - DOM 글자
 * @returns 견줄 글
 */
export function plainOf(text: string): string {
  // 조합형으로 적은 `(나)` 도 완성형과 같게 찍힌다 — NFC 로 맞춘다(코덱스 r53)
  return foldWidth(text.replace(INVISIBLE_RE, '')).normalize('NFC');
}

/** 본문 덩이를 가르는 요소 — 문단·줄바꿈·가로줄·칸·상자마다 끊는다(그 경계를 넘어 원문자와 구절을 잇지 않게, 코덱스 r51·r53) */
export const BLOCK_SELECTOR = 'p, br, hr, li, td, th, dt, dd, div, blockquote, h1, h2, h3, h4, h5, h6, tr, figure';
/** 덩이 경계 표시 — 안 보이는 글자 걷기(INVISIBLE_RE)에 안 걸리는 제어 글자 */
const PART_BREAK = String.fromCharCode(1);
/** 머리 끝 자리 표시 — 덩이 경계와 다른 제어 글자 */
const HEAD_END = String.fromCharCode(2);
/**
 * 범위를 잇는 줄표·물결 무리(글자 묶음 `[...]`) — 구역·원문자 범위와 머리 안내문이 같은 목록을 쓴다. sql/138
 * mini_mock_cites_number 의 `[~∼〜～－‐‑‒–—―−-]` 와 같은 글자다(코덱스 r75 — 빼기표 `−`·줄바꿈 금지 줄표 `‑` 가 빠졌었다)
 */
export const RANGE_DASH = '[~∼〜～－‐‑‒–—―−-]';
/** 구역 이름 — `(가)`·`[A]` */
const SECTION_LABEL = String.raw`(?:\([가-하]\)|\[[A-Z가-하]\])`;
/** 구역 이름 목록 — `(가)와 (나)`·`(가)~(다)`·`(가), (나)` */
const SECTION_LIST = `${SECTION_LABEL}(?:(?:와|과|및|,|·|${RANGE_DASH})${SECTION_LABEL})*`;
/**
 * 지문 맨 위 안내 **문장**(`(가)와 (나)를 읽고 물음에 답하시오.`) — 모든 구역을 부르지만 그 구역을 묻는 글이 아니다.
 * 문장만 걷는다 — 같은 문단의 뒷문장(`㉡의 표현을 먼저 확인하시오.`)은 그대로 본다(코덱스 r66).
 * 문장 끝은 `.?!` 와 마침표 `。`·`｡`(코덱스 r67) — 전각 `．？！` 는 견줄 글로 만들 때(`foldWidth`) 이미 반각이 된다.
 * 정해진 끝맺음(`답하시오`·`답하라` …) 바로 뒤가 문장 끝이어야 한다 — `답하되, (나)의 ㉡을 근거로 삼으시오.` 처럼 이어지는
 * 문장은 구역을 부르는 글이라 그대로 본다(코덱스 r68).
 * 문장 전체가 **정해진 낱말과 구역 이름 목록뿐**이어야 한다 — `다음 글을 읽고 (나)의 ㉡을 근거로 물음에 답하시오.` 처럼
 * 근거·비교·인용을 정한 문장은 구역을 부르는 글이다(코덱스 r69). 견줄 글은 띄어쓰기를 걷은 글이라 낱말을 붙여 쓴다.
 * 못 맞추면 걷지 않을 뿐이다(지문 전체를 찍는 안전한 쪽)
 */
export const HEAD_INSTRUCTION_RE = new RegExp(
  String.raw`(?<=^|[.?!。｡])(?:\[\d+(?:${RANGE_DASH}\d+)?\])?(?:(?:다음|아래|위)의?)?(?:${SECTION_LIST}의?)?`
    + String.raw`(?:(?:두|세|네)(?:편의?)?)?(?:글|작품|시|지문|자료|글들|작품들)?(?:을|를)?(?:읽고|보고),?`
    + String.raw`(?:(?:다음|아래|각)의?)?(?:물음|질문)에답(?:하시오|하십시오|하세요|하여라|하라)(?:[.?!。｡]|$)`,
  'gu',
);
/**
 * 머리(첫 작품 구역 앞) 끝을 표시하는 주석의 글 — trim-works 가 구역을 떼기 **전에** 첫 작품 상자 앞에 넣는다.
 * 앞 구역을 떼어 내도 머리 끝은 원래 자리다(떼어 낸 (가) 와 (나) 사이 지시문을 머리로 읽지 않게, 코덱스 r63)
 */
export const HEAD_END_MARK = 'ara-trim-head-end';

/**
 * 요소 안의 글을 덩이(문단·줄바꿈·칸·상자 경계)마다 끊어 견줄 글로 — 경계를 넘어 원문자와 구절을 잇지 않게(코덱스 r51·r52)
 * @param root - 가를 요소(복사본을 고친다)
 * @param drop - 덩이 경계만 남기고 걷을 하위 상자인가(남긴 본문의 딸린 상자)
 * @returns 빈 덩이를 뺀 글들
 */
export function partsOf(root: Element, drop: (el: Element) => boolean = () => false): string[] {
  const copy = root.cloneNode(true) as Element;
  copy.querySelectorAll('blockquote').forEach((el) => { if (drop(el)) el.replaceWith(PART_BREAK); });
  copy.querySelectorAll(BLOCK_SELECTOR).forEach((el) => {
    el.insertAdjacentText('beforebegin', PART_BREAK);
    el.insertAdjacentText('afterend', PART_BREAK);
  });
  return (copy.textContent ?? '').split(PART_BREAK).map(plainOf).filter((t) => t !== '');
}

/**
 * 상자 밖 본문 덩이들(작품 사이의 비교 지시·각주 등) — 문단마다 따로 든다(코덱스 r63: 이어 붙이면 원문자·제목 검사에 못 넘긴다).
 * `sections` 를 주면 **머리(첫 작품 구역 앞)의** 안내 문장 중 구역을 안 부르거나 원래 구역을 **모두** 부르는 것만 걷는다 —
 * 일부 구역만 부르는 `(나)를 읽고 물음에 답하시오.` 는 그 구역을 정한 글이라 그대로 본다(코덱스 r72). 작품 사이
 * '이어서 (나)를 읽고 답하시오' 도 그 구역을 부르는 글이다(코덱스 r63). 머리 끝 표시(`HEAD_END_MARK` 주석)가 없으면 모든 덩이를 머리로 본다
 * @param kept - 뺄 구역을 떼어 낸 지문 DOM
 * @param sections - 원래 지문의 (가)~(차) 구역 표시들(괄호 없는 `가`) — 없으면 머리 안내문도 그대로 본다
 * @returns 덩이 글들
 */
export function looseParts(kept: Element, sections: ReadonlySet<string> | null = null): string[] {
  const copy = kept.cloneNode(true) as Element;
  const walker = copy.ownerDocument.createTreeWalker(copy, NodeFilter.SHOW_COMMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeValue !== HEAD_END_MARK) continue;
    node.parentNode?.replaceChild(copy.ownerDocument.createTextNode(`${PART_BREAK}${HEAD_END}${PART_BREAK}`), node);
    break;
  }
  const parts = partsOf(copy, (el) => el.hasAttribute('data-box'));
  const at = parts.indexOf(HEAD_END);
  const headEnd = at < 0 ? parts.length : at;
  const skip = (sentence: string) => (sections && isSkippableInstruction(sentence, sections) ? '' : sentence);
  return parts
    .map((part, i) => (i < headEnd ? part.replace(HEAD_INSTRUCTION_RE, skip) : part))
    .filter((part, i) => i !== at && part !== '');
}

/** 구역 이름 하나라도 — 안내문이 구역을 부르는가 */
const NAMES_SECTION_RE = new RegExp(SECTION_LABEL, 'u');
/** (가)~(차) 차례 — 범위 `(가)~(다)` 를 풀 때 */
const SECTION_ORDER = '가나다라마바사아자차카타파하';
/** 안내문 안의 구역 이름(범위 포함) — `(가)~(다)` 는 m[1]·m[2], `(가)` 는 m[1], `[A]` 는 m[3] */
const SECTION_TOKEN_RE = new RegExp(String.raw`\(([가-하])\)(?:${RANGE_DASH}\(([가-하])\))?|\[([A-Z가-하])\]`, 'gu');

/**
 * 안내문이 부르는 (가)~(차) 구역들 — `[A]` 같은 대괄호 표시를 부르면 null(어느 구역인지 모른다)
 * @param sentence - 안내 문장(견줄 글)
 * @returns 구역 표시들
 */
function namedSections(sentence: string): Set<string> | null {
  const named = new Set<string>();
  for (const m of sentence.matchAll(SECTION_TOKEN_RE)) {
    if (m[3]) return null;
    const from = SECTION_ORDER.indexOf(m[1]);
    const to = m[2] ? SECTION_ORDER.indexOf(m[2]) : from;
    if (to < from) return null;
    for (let i = from; i <= to; i += 1) named.add(SECTION_ORDER[i]);
  }
  return named;
}

/**
 * 머리 안내 문장을 참조 검사·인쇄에서 걸러도 되는가 — 구역을 안 부르거나(`다음 글을 읽고 …`) 원래 지문의 구역을 **빠짐없이**
 * 부를 때만(`(가)와 (나)를 읽고 …`). 일부 구역만 부르면 그 구역을 정한 지시다(코덱스 r72)
 * @param sentence - 안내 문장
 * @param sections - 원래 지문의 구역 표시들
 * @returns 걸러도 되면 true
 */
function isSkippableInstruction(sentence: string, sections: ReadonlySet<string>): boolean {
  if (!NAMES_SECTION_RE.test(sentence)) return true;
  return isCoveringInstruction(sentence, sections);
}

/** 구역 이름 없이 편수로 부르는 안내문의 편수(`다음 두 시를 읽고 …`) */
const COUNTED_WORKS_RE = /([두세네])(?=편|글|작품|시|지문|자료)/u;
/** 편수 낱말 → 수 */
const WORK_COUNTS: Readonly<Record<string, number>> = { 두: 2, 세: 3, 네: 4 };

/**
 * 구역 이름 없이 편수로 부르는 안내문의 편수
 * @param sentence - 안내 문장
 * @returns 편수(구역 이름을 부르거나 편수가 없으면 null)
 */
function countedWorks(sentence: string): number | null {
  if (NAMES_SECTION_RE.test(sentence)) return null;
  const m = COUNTED_WORKS_RE.exec(sentence);
  return m ? WORK_COUNTS[m[1]] : null;
}

/**
 * 구역을 부르되 원래 구역을 빠짐없이 부르는 안내 문장인가 — 이름으로(`(가)와 (나)를`) 또는 편수로(`두 시를`, 코덱스 r129)
 * @param sentence - 안내 문장
 * @param sections - 원래 지문의 구역 표시들
 * @returns 그렇다면 true
 */
function isCoveringInstruction(sentence: string, sections: ReadonlySet<string>): boolean {
  if (countedWorks(sentence) === sections.size) return true;
  const named = namedSections(sentence);
  if (!named || named.size === 0 || named.size !== sections.size) return false;
  return [...sections].every((label) => named.has(label));
}

/**
 * 글이 원래 구역을 모두 부르는 머리 안내문을 담았는가(인쇄물에서 걷을 것)
 * @param text - 견줄 글
 * @param sections - 원래 지문의 구역 표시들
 * @returns 담았으면 true
 */
function hasCoveringInstruction(text: string, sections: ReadonlySet<string>): boolean {
  return Array.from(text.matchAll(HEAD_INSTRUCTION_RE), (m) => m[0]).some((s) => isCoveringInstruction(s, sections));
}

/**
 * 글이 편수가 원래 구역 수와 다른 안내문을 담았는가 — 어느 구역들인지 몰라 구역을 빼면 안내가 틀린다(코덱스 r129)
 * @param text - 견줄 글
 * @param sections - 원래 지문의 구역 표시들
 * @returns 담았으면 true
 */
function hasUnsureCount(text: string, sections: ReadonlySet<string>): boolean {
  return Array.from(text.matchAll(HEAD_INSTRUCTION_RE), (m) => countedWorks(m[0])).some((n) => n !== null && n !== sections.size);
}

/**
 * 노드들을 복사해 담은 상자의 덩이 글(`partsOf` — 판정 `looseParts` 와 같은 경계)
 * @param host - 문서를 얻을 요소
 * @param nodes - 담을 노드들
 * @returns 덩이 글들
 */
function partsOfNodes(host: Element, nodes: readonly Node[]): string[] {
  const box = host.ownerDocument.createElement('div');
  nodes.forEach((node) => box.appendChild(node.cloneNode(true)));
  return partsOf(box);
}

/** 머리를 덩이로 묶을 때 저 혼자 한 덩이인 요소 — 덩이 경계 요소에 표·목록 같은 블록을 더한다(코덱스 r72: 안내문과 이웃한 표를 한 덩이로 지웠다) */
const HEAD_BLOCK_SELECTOR = `${BLOCK_SELECTOR}, table, thead, tbody, ul, ol, dl, pre, section, article, aside, header, footer, details`;
/** 글자가 없어도 화면에 남는 요소 — 걷을 덩이에 있으면 걷지 않는다(코덱스 r72). 인쇄가 네모·밑줄로 그리는 `code`·`u`·`s`·`mark` 도(코덱스 r73) */
const VISIBLE_NON_TEXT = 'img, svg, table, hr, figure, picture, video, audio, iframe, object, embed, canvas, input, blockquote, code, u, s, mark, '
  + '[data-figure], [style*="background"]';

/**
 * 덩이에 글자 말고도 화면에 남는 것(그림·표·가로줄·상자·꾸밈 바탕)이 있는가
 * @param run - 덩이 노드들
 * @returns 있으면 true
 */
function holdsNonText(run: readonly ChildNode[]): boolean {
  return run.some((node) => node.nodeType === Node.ELEMENT_NODE
    && ((node as Element).matches(VISIBLE_NON_TEXT) || (node as Element).querySelector(VISIBLE_NON_TEXT) !== null));
}

/**
 * 머리의 맨 위 노드를 덩이로 묶는다 — 덩이 요소(`HEAD_BLOCK_SELECTOR` — 표·목록 포함)는 저 혼자, 그 사이 이어지는 글자·꾸밈 태그는 한 덩이
 * (`<strong>(가)</strong>와 (나)를 …` 이 한 덩이가 되게, 코덱스 r71)
 * @param nodes - 머리의 맨 위 노드들
 * @returns 덩이들
 */
function headRuns(nodes: readonly ChildNode[]): ChildNode[][] {
  const runs: ChildNode[][] = [];
  let inline: ChildNode[] = [];
  for (const node of nodes) {
    if (node.nodeType === Node.ELEMENT_NODE && (node as Element).matches(HEAD_BLOCK_SELECTOR)) {
      if (inline.length > 0) runs.push(inline);
      inline = [];
      runs.push([node]);
    } else {
      inline.push(node);
    }
  }
  if (inline.length > 0) runs.push(inline);
  return runs;
}

/**
 * 글 전체가 안내 문장 **하나**인가 — 같은 덩이의 다른 안내 문장·다른 문장까지 지우지 않게(코덱스 r71)
 * @param text - 견줄 글
 * @returns 한 문장이면 true
 */
function isWholeInstruction(text: string): boolean {
  const found = Array.from(text.matchAll(HEAD_INSTRUCTION_RE), (m) => m[0]);
  return found.length === 1 && found[0] === text;
}

/**
 * 구역을 뗀 뒤 머리의 **원래 구역을 모두 부르는** 안내문(`(가)와 (나)를 읽고 물음에 답하시오.`)을 인쇄할 HTML 에서도 걷는다 — 남기면
 * 학생이 인쇄물에 없는 (나)를 읽으라는 지시를 받는다(코덱스 r70. 인쇄기가 새 번호 범위로 머리글을 따로 붙인다). 구역을 안 부르는
 * 안내문(`다음 글을 읽고 …`)과 일부 구역만 부르는 지시(`(가)를 읽고 …` — 남긴 구역을 부르면 그대로 맞고, 뺀 구역을 부르면 참조
 * 검사가 이미 지문 전체로 돌렸다, 코덱스 r72)는 그대로 둔다. 걷기는 **머리의 덩이(문단 하나 또는 이어지는 글자·꾸밈 태그 묶음)가
 * 안내 문장 하나뿐이고 글자 말고 화면에 남는 것이 없을 때만** — 아니면 false(지문 전체를 찍는 안전한 쪽, 코덱스 r71·r72)
 * @param host - 구역을 떼어 낸 지문 DOM(고친다)
 * @param headMark - 머리 끝 표시(`HEAD_END_MARK` 주석)
 * @param sections - 원래 지문의 구역 표시들
 * @returns 걸었거나 걷을 것이 없으면 true
 */
export function stripNamedHeadInstructions(host: Element, headMark: Node, sections: ReadonlySet<string>): boolean {
  if (!headMark.parentNode) return true;
  const covers = (text: string) => hasCoveringInstruction(text, sections);
  if (headMark.parentNode !== host) {
    const range = host.ownerDocument.createRange();
    range.setStart(host, 0);
    range.setEndBefore(headMark);
    return !partsOfNodes(host, [range.cloneContents()]).some((text) => covers(text) || hasUnsureCount(text, sections));
  }
  const head: ChildNode[] = [];
  for (const node of Array.from(host.childNodes)) {
    if (node === headMark) break;
    head.push(node);
  }
  const drop: ChildNode[] = [];
  for (const run of headRuns(head)) {
    const parts = partsOfNodes(host, run);
    if (parts.some((text) => hasUnsureCount(text, sections))) return false;
    if (!parts.some(covers)) continue;
    if (parts.length !== 1 || !isWholeInstruction(parts[0]) || holdsNonText(run)) return false;
    drop.push(...run);
  }
  drop.forEach((node) => node.remove());
  return true;
}
