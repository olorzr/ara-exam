import { boxKind } from '@/lib/box-labels';
import { BLOCK_SELECTOR, HEAD_INSTRUCTION_RE, RANGE_DASH, partsOf, plainOf } from './trim-parts';

/** (가)~(차) 구역 상자인가 */
function isParenBox(el: Element): boolean {
  return el.matches('blockquote[data-box]') && boxKind(el.getAttribute('data-box') ?? '') === 'paren';
}

/**
 * 지문의 (가)~(차) 구역 표시 전부 — 등록 밖 구역·깊이와 상관없이, 그리고 상자 밖 덩이 첫머리에 적은 구역 표시도
 * (`<p>(다) 학생 감상문</p>` — 빠뜨리면 `(가)와 (나)를 읽고` 를 모든 구역을 부르는 안내로 읽는다, 코덱스 r73).
 * 상자 없이 적은 구역은 첫 구역 자리(`firstSectionStart`)와 **같은 판정**(`writtenSectionsOf`)으로 센다(코덱스 r75 —
 * 따로 세면 `(가)와 (나)를 읽고` 안내문을 (가) 구역으로 세거나, 꾸밈 태그 사이 띄어쓰기를 놓쳐 둘이 갈렸다)
 * @param host - 파싱한 지문(구역을 떼기 전)
 * @returns 구역 표시들(괄호 없는 `가`)
 */
export function parenSectionsOf(host: HTMLElement): Set<string> {
  const boxed = Array.from(host.querySelectorAll('blockquote[data-box]')).filter(isParenBox)
    .map((el) => el.getAttribute('data-box') ?? '');
  return new Set([...boxed, ...writtenSectionsOf(host).map((found) => found.label)]);
}

/**
 * 문서 차례로 첫 (가)~(차) 구역 상자(작품으로 등록됐든 아니든, **깊이와 상관없이**, 코덱스 r67).
 * 그 상자가 다른 상자 안이면 가장 바깥 상자다 — 덩이를 가를 때(`partsOf`) 상자는 통째로 걷혀 안쪽 표시가 사라진다
 * @param host - 파싱한 지문
 * @returns 상자(없으면 null)
 */
function firstParenBox(host: HTMLElement): Element | null {
  const first = Array.from(host.querySelectorAll('blockquote[data-box]')).find(isParenBox);
  return first ? outermostBox(host, first) ?? first : null;
}

/**
 * 노드를 담은 가장 바깥 상자(자기 자신 제외)
 * @param host - 파싱한 지문
 * @param node - 안쪽 노드
 * @returns 상자(상자 밖이면 null)
 */
function outermostBox(host: HTMLElement, node: Node): Element | null {
  let at: Element | null = null;
  for (let up = node.parentElement; up && up !== host; up = up.parentElement) {
    if (up.matches('blockquote[data-box]')) at = up;
  }
  return at;
}

/** 띄어쓰기 자리 표시 — 견줄 글(`plainOf`)이 띄어쓰기를 걷기 전에 바꿔 둔다(안 보이는 글자 걷기에 안 걸리는 제어 글자) */
const SPACE_MARK = String.fromCharCode(3);
/** 상자 없이 적은 구역의 표시 — 덩이 첫머리의 `(가)`, 괄호 안 띄어쓰기도(`( 다 )`, 코덱스 r83) */
const WRITTEN_LABEL_RE = new RegExp(`^\\(${SPACE_MARK}*([가-하])${SPACE_MARK}*\\)`, 'u');
/** 띄어쓰기 무리 */
const SPACE_RUN_RE = new RegExp(`^${SPACE_MARK}+`, 'u');
/** 구역 이름 목록을 잇는 말 — `(가) − (나)를 읽고`·`(가) 와 (나)` 의 가운데. trim-parts 의 SECTION_LIST 와 같은 목록 */
const LIST_JOIN_RE = new RegExp(`^(?:와|과|및|,|·|${RANGE_DASH})`, 'u');

/** 표시 바로 뒤에 붙어 그 표시를 가리키는 조사 — 뒤가 띄어쓰기(또는 덩이 끝)일 때만(`(다)도서관` 은 구역이다) */
const ATTACHED_PARTICLE_RE = new RegExp(`^(?:에서|으로|를|을|은|는|의|에|로|만|도)(?:${SPACE_MARK}|$)`, 'u');

/**
 * 덩이 글이 상자 없이 적은 구역의 머리인가 — `(가)` 뒤에 조사가 붙지 않았고(`(가)를 읽고` 는 안내문), 다음 글이 구역 이름 목록을
 * 잇는 말(`−`·`와`·`,` …) + 구역 표시(`(나)`)가 아니어야 한다. `(가)와 (나)를 읽고` 는 물론 `(가) − (나)를 읽고` 도 머리 안내문이다(코덱스 r76 —
 * `(가)` 뒤 띄어쓰기만 보고 구역으로 정하면 머리 끝 표시가 안내문 앞으로 와 안내문을 못 걷었다).
 * ⚠️ **덩이를 다 읽은 뒤 한 번만** 판정한다 — 읽는 도중에 정하면 꾸밈 태그 사이에서 갈린 조사(r80)·한글 자모(r84)마다 어긋났다
 * @param raw - 덩이 글 전부
 * @param loose - 덩이가 `(가)` 로 시작하기만 하면 구역으로 볼까(뒤 띄어쓰기·잇는 말을 안 본다 — 놓치면 글이 사라지는 쪽의 판정)
 * @returns 구역이면 그 표시(`가`), 아니면 null
 */
function writtenSectionHead(raw: string, loose: boolean): string | null {
  // 폭 없는 글자 U+FEFF 는 `\s` 에 들지만 띄어쓰기가 아니다 — 먼저 걷어야 그것으로 갈린 자모가 NFC 로 모인다(코덱스 r85)
  const text = plainOf(raw.replace(/\ufeff/gu, '').replace(/[\s\u00a0\u3000]+/gu, SPACE_MARK)).replace(SPACE_RUN_RE, '');
  const match = WRITTEN_LABEL_RE.exec(text);
  const label = match?.[1];
  if (!match || !label) return null;
  // 느슨하게(작품 상자 안 — 빼도 되는지 볼 때)는 `(다)` 로 시작하기만 하면 구역으로 친다(`<strong>(다)</strong>과학 기사`, 코덱스 r78)
  if (loose) return label;
  // 띄어쓰기 없이 붙은 글도 구역 머리다(`<p>(다)학생 감상문</p>`, 코덱스 r79) — 조사가 붙은 안내(`(가)를 읽고`)만 뺀다
  const rest = text.slice(match[0].length);
  if (ATTACHED_PARTICLE_RE.test(rest)) return null;
  const next = rest.replace(SPACE_RUN_RE, '');
  const join = LIST_JOIN_RE.exec(next)?.[0];
  // 잇는 말 뒤에 구역 표시가 와야 목록이다 — `(다) 과학 기사` 는 `과` 로 시작할 뿐 구역이다(코덱스 r77)
  return join && WRITTEN_LABEL_RE.test(next.slice(join.length).replace(SPACE_RUN_RE, '')) ? null : label;
}

/** 상자 없이 적은 구역 하나 — 그 덩이의 첫 글 노드와 표시 */
interface WrittenSection {
  node: ChildNode;
  label: string;
}

/**
 * 상자 없이 덩이 첫머리에 적은 구역(`<p>(가) 학생 감상문</p>`) 전부 — `partsOf` 와 같은 덩이 경계(문단·줄바꿈·칸·상자)로 본다.
 * 구역 상자 안은 보지 않는다. 꾸밈 태그로 나뉜 `(가)` 도 이어 읽고, 첫 글자 뒤의 띄어쓰기만 든 글 노드도 잇는다
 * (`<strong>(다)</strong> <em>학생</em>` 을 `(다)학생` 으로 읽지 않게, 코덱스 r75)
 * @param host - 파싱한 지문
 * @param loose - `writtenSectionHead` 의 느슨한 판정을 쓸까
 * @returns 문서 차례의 구역들
 */
function writtenSectionsOf(host: Element, loose = false): WrittenSection[] {
  const found: WrittenSection[] = [];
  let acc = '';
  let runStart: ChildNode | null = null;
  const boundary = () => {
    const label = runStart ? writtenSectionHead(acc, loose) : null;
    if (runStart && label) found.push({ node: runStart, label });
    acc = '';
    runStart = null;
  };
  const readText = (child: ChildNode) => {
    const raw = child.nodeValue ?? '';
    if (runStart === null && plainOf(raw) === '') return;
    runStart ??= child;
    acc += raw;
  };
  const visit = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        readText(child);
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as Element;
      const block = isParenBox(el) || el.matches(BLOCK_SELECTOR);
      if (block) boundary();
      if (isParenBox(el)) continue;
      visit(el);
      if (block) boundary();
    }
  };
  visit(host);
  boundary();
  return found;
}

/**
 * 이 상자 안에 상자 없이 적은 구역(`<p>(다) 학생 감상문</p>`)이 있는가 — 작품 상자 안이면 그 글이 어느 작품 것인지 모르고,
 * 그 상자를 빼면 등록 밖 구역이 함께 사라진다(코덱스 r76 — 구역 목록은 구역 상자 안을 안 봐 놓쳤다).
 * 놓치면 글이 사라지므로 느슨하게 센다 — `(다)` 뒤에 띄어쓰기가 없어도(`<strong>(다)</strong>과학 기사`), `(가)와 (나)를 읽고` 같은
 * 안내문이어도 구역으로 친다(그러면 지문 전체를 찍는다 — 안전한 쪽, 코덱스 r78)
 * @param box - 작품 상자
 * @returns 있으면 true
 */
export function hasWrittenSectionIn(box: Element): boolean {
  return writtenSectionsOf(box, true).length > 0;
}

/**
 * 상자 없이 덩이 첫머리에 적은 첫 구역의 글 노드
 * @param host - 파싱한 지문
 * @returns 그 덩이의 첫 글 노드(없으면 null)
 */
function firstWrittenSection(host: HTMLElement): ChildNode | null {
  return writtenSectionsOf(host)[0]?.node ?? null;
}

/** 견줄 글(띄어쓰기를 걷은 글) 첫머리의 구역 표시 */
const LEADING_LABEL_RE = /^\([가-하]\)/u;

/**
 * 안내 문장 바로 뒤에 줄바꿈 없이 구역 표시가 이어지는 덩이가 있는가(`…답하시오. (다) 학생 감상문`) — 덩이 첫머리가 아니라
 * 구역으로 세지 못하고 머리 끝도 어긋난다. 있으면 부르는 쪽이 지문 전체를 찍는다(코덱스 r131)
 * @param host - 파싱한 지문
 * @returns 있으면 true
 */
export function hasSectionAfterInstruction(host: Element): boolean {
  return partsOf(host).some((part) => Array.from(part.matchAll(HEAD_INSTRUCTION_RE))
    .some((m) => LEADING_LABEL_RE.test(part.slice(m.index + m[0].length))));
}

/**
 * 덩이 안에서 이 노드보다 먼저 나온 글이 있는가
 * @param block - 덩이 요소
 * @param node - 그 안의 노드
 * @returns 있으면 true
 */
function hasTextBefore(block: Element, node: ChildNode): boolean {
  const range = block.ownerDocument.createRange();
  range.setStart(block, 0);
  range.setEndBefore(node);
  return plainOf(range.cloneContents().textContent ?? '') !== '';
}

/**
 * 머리 끝 자리 — 상자든 상자 없이 적은 구역이든 **가장 먼저 시작하는 구역** 앞(코덱스 r74).
 * 상자만 보면 `<p>(가) 학생 감상문</p>` 뒤의 `(가)~(다)를 읽고` 지시문을 첫 상자 (나) 앞이라 머리 안내문으로 걷었다.
 * 상자 없이 적은 구역은 그 글을 담은 가장 가까운 덩이 요소(문단 등) 앞이고, 그 글이 〈보기〉 같은 상자 안이면 가장 바깥 상자
 * 앞이다 — 덩이를 가를 때 상자를 걷어도 표시가 남게(코덱스 r104)
 * @param host - 파싱한 지문(구역을 떼기 전)
 * @returns 표시를 넣을 노드(없으면 null)
 */
export function firstSectionStart(host: HTMLElement): ChildNode | null {
  const box = firstParenBox(host);
  const text = firstWrittenSection(host);
  const block = text?.parentElement?.closest(BLOCK_SELECTOR);
  // 같은 덩이에서 구역보다 먼저 나온 글(`…답하시오.<br>(가) …`)은 머리다 — 그때는 덩이 앞이 아니라 그 글 앞이다(코덱스 r130)
  const near = text && block && block !== host && host.contains(block) && !hasTextBefore(block, text) ? block : text;
  const written = text ? outermostBox(host, text) ?? near : null;
  if (!box) return written;
  if (!written) return box;
  return box.compareDocumentPosition(written) & Node.DOCUMENT_POSITION_PRECEDING ? written : box;
}
