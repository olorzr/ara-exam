import { boxKind, isAuxiliaryBox } from '@/lib/box-labels';
import { createHost } from '@/lib/print/table-dom';
import { sanitizeProblemHTML } from '@/lib/sanitize-problem';
import type { PaperItemSnapshot } from '@/types/problem-bank';
import { leansOnFigure } from './figure-lean';
import { RANGE_DASH, looseParts, partsOf, plainOf } from './trim-parts';

/**
 * '묻는 작품만 인쇄'(trim-works.ts)가 뺄 구역을 발문·선지가 글로 부르는지 보는 판정 — 300줄 상한으로 뗐다.
 * 부르면 작품 태그가 덜 붙은 것이라 지문 전체를 인쇄한다.
 */

export { INVISIBLE_RE, foldWidth } from './trim-parts';

/**
 * 표시를 감싸는 괄호 — 종류마다 따로 본다(`(가)` 와 `[가]` 는 다른 표시다, 코덱스 r47). 전각은 `foldWidth` 로 먼저 접는다.
 * 이름만 있는 상자(`보기`·`자료 1`)는 〈 〉 로 찍히므로 홑화살 갈래다
 */
const BRACKETS = {
  round: ['[(]', '[)]'],
  square: ['[\\[]', '[\\]]'],
  angle: ['[〈<《「]', '[〉>》」]'],
} as const;
type BracketKind = keyof typeof BRACKETS;
/** 괄호 없이 저장된 상자 이름이 찍히는 괄호 — box-labels 규약: 구역 `가`→(가), 구간 `A`→[A], 상자 `보기`→〈보기〉 */
const BARE_KIND = { paren: 'round', bracket: 'square', box: 'angle' } as const satisfies Record<string, BracketKind>;
/** 종류를 가리지 않는 괄호 — 표시를 벗길 때만 쓴다 */
const ANY_OPEN = '[\\[(〈<《「]';
const ANY_CLOSE = '[\\])〉>》」]';
/** 원문자 표시(㉠·㉮·Ⓐ·ⓐ …) */
const CIRCLED_RE = /[\u3260-\u327f\u24b6-\u24e9]/gu;
/** 글로 적힌 대괄호 표시([A] — 전각 ［가］ 는 접은 뒤 이 꼴이 된다) */
const BRACKET_TEXT_RE = /\[([^\]]{1,2})\]/gu;
/** 구역 표시 차례 — 범위 `(가)~(다)` 의 가운데를 셀 때 */
const PAREN_ORDER = '가나다라마바사아자차';
/** 범위를 잇는 글 — 줄표·물결(`RANGE_DASH`, 머리 안내문·sql/138 과 같은 목록, 코덱스 r75)·`부터`·`에서`·`에서부터`(`㉠에서 ㉢까지`, 코덱스 r56·r57) */
const RANGE_SEP = `(?:${RANGE_DASH}|에서부터|부터|에서)`;
/** 원문자 한 글자 */
const CIRCLED_ONE = '([\u3260-\u327f\u24b6-\u24e9])';
/** 원문자 범위 `㉠~㉣` — 공백을 걷은 글에서 찾는다 */
const CIRCLED_RANGE_RE = new RegExp(`${CIRCLED_ONE}${RANGE_SEP}${CIRCLED_ONE}`, 'gu');
/** 원문자 묶음(㉠~㉭·㉮~㉻·Ⓐ~Ⓩ·ⓐ~ⓩ) — 범위는 같은 묶음 안에서만 센다 */
const CIRCLED_BLOCKS: readonly (readonly [number, number])[] = [[0x3260, 0x326d], [0x326e, 0x327b], [0x24b6, 0x24cf], [0x24d0, 0x24e9]];

/**
 * 화면에 찍히는 글 — 정화한 DOM 의 글자에서 안 보이는 글자를 걷는다(엔티티 `&nbsp;` 도 풀려 걷힌다, 코덱스 r45)
 * @param html - 발문·선지 HTML
 * @returns 보이는 글자만
 */
function visibleText(html: string): string {
  const host = createHost(sanitizeProblemHTML(html));
  return plainOf(host ? host.textContent ?? '' : html.replace(/<[^>]*>/g, ''));
}

/**
 * 요소들의 견줄 글
 * @param elements - DOM 요소들
 * @returns 이은 글
 */
function textOf(elements: readonly Element[]): string {
  return elements.map((el) => plainOf(el.textContent ?? '')).join(' ');
}

/** 남는 지문의 글들 — 본문·이름 상자 글은 덩이(문단·줄)마다 따로 든다(이어 붙이면 다른 구역의 끝과 시작이 한 글로 붙는다,
 *  코덱스 r51·r52) */
interface KeptTexts {
  boxes: string;
  /** 상자 밖 본문 덩이들(작품 사이의 비교 지시 등) — 머리의 안내문만 뺀다(코덱스 r62·r63) */
  loose: string[];
  noteParts: string[];
  bodyParts: string[];
  /** 남기는 등록 작품 구역의 덩이들 — 원문자 **범위**만 본다(낱 원문자는 그 작품 제 것일 수 있다, 코덱스 r99) */
  works: string[];
  /** 등록 밖 구역 상자(작품 태그가 없는 (다) 학생 감상문 등 — 깊이 무관)의 덩이들 — 원문자를 부르면 뺄 구역을 묻는 글이다(코덱스 r65·r66) */
  stray: string[];
}

/**
 * 남는 지문을 가른다 — 남긴 상자 전부의 글(뺄 구역을 부르는지 볼 글)과, 그중 이름 상자(〈보기〉 갈래)의 글, 이름 상자를 뺀
 * 본문 덩이들(문단·줄바꿈·칸·상자 경계마다 끊는다). 원문자는 본문에 제 것이 없을 때만
 * 이름 상자가 부르는 것으로 본다(코덱스 r48)
 * @param kept - 뺄 구역을 떼어 낸 지문 DOM
 * @returns 글들
 */
function keptTexts(kept: Element, registered: readonly Element[], sections: ReadonlySet<string>): KeptTexts {
  const boxEls = Array.from(kept.querySelectorAll('blockquote[data-box]'));
  const notes = Array.from(kept.querySelectorAll('blockquote')).filter(isAuxiliaryBox);
  // 이름 상자를 걷은 자리도 덩이 경계다 — `㉣<상자/>까마득한` 을 `㉣까마득한` 으로 잇지 않게(코덱스 r52)
  const bodyParts = partsOf(kept, isAuxiliaryBox);
  // 깊이와 상관없이 — 목록·표 안에 든 (다) 감상문도 인쇄에 남는다(코덱스 r66). 남기는 등록 작품 안의 상자는 그 작품의 글이다
  const stray = boxEls
    .filter((el) => !isAuxiliaryBox(el) && !registered.some((work) => work.contains(el)))
    .flatMap((el) => partsOf(el));
  return {
    boxes: textOf(boxEls), loose: looseParts(kept, sections), noteParts: notes.flatMap((note) => partsOf(note)), bodyParts, stray,
    works: registered.flatMap((box) => partsOf(box)),
  };
}

/**
 * 묶음의 발문·선지가 뺄 구역을 글로 부르는가 — 구역 표시 `(나)`, 그 안의 상자 표시 `[A]`·〈보기〉, 그 안에만 있는
 * 원문자 ㉠·대괄호 글 표시. 작품 태그가 덜 붙어 (나)를 안 묻는 것처럼 보여도 그 글을 부르면 빼면 안 된다(코덱스 r44·r45).
 * 남기는 상자(`kept` 안)가 뺄 구역·그 안의 상자를 부르는 것도 본다 — 남긴 〈보기〉가 (나)를 인용하면 참조가 끊긴다(코덱스 r47).
 * 원문자는 남긴 이름 상자(〈보기〉)가 부르고 남긴 본문에는 그 원문자가 없을 때 뺄 구역 것으로 본다(코덱스 r48). 남긴 작품 본문에
 * 같은 원문자가 있으면 상자가 부를 때마다 뒤에 인용한 구절이 남긴 본문에 있어야 그 작품 것이다(`noteQuotesKept`, 코덱스 r49)
 * @param group - 같은 지문에 딸린 문항 스냅샷들
 * @param labels - 빼려는 구역 표시들(괄호 없는 `나`)
 * @param boxes - 빼려는 구역 상자들
 * @param kept - 뺄 구역을 떼어 낸 지문 DOM(없으면 남는 글은 안 본다)
 * @param registered - 남기는 등록 작품 구역 상자들 — 그 밖의 최상위 구역 상자는 등록 밖 구역이다
 * @param sections - 원래 지문의 (가)~(차) 구역 표시들 — 이것을 모두 부르는 머리 안내문만 안내로 본다(코덱스 r72)
 * @returns 하나라도 부르면 true
 */
export function mentionsDropped(
  group: readonly PaperItemSnapshot[], labels: readonly string[], boxes: readonly Element[], kept: Element | null = null,
  registered: readonly Element[] = [], sections: ReadonlySet<string> = new Set(),
): boolean {
  if (group.some(leansOnFigure)) return true;
  // 해설도 본다 — 교사용 인쇄에 해설이 찍힌다(코덱스 r71)
  const asked = group.flatMap((item) => [item.stem_html ?? '', ...(item.choices ?? []), item.explanation_html ?? ''])
    .map(visibleText).join(' ');
  const keptText: KeptTexts = kept
    ? keptTexts(kept, registered, sections) : { boxes: '', loose: [], noteParts: [], bodyParts: [], works: [], stray: [] };
  const text = `${asked} ${keptText.boxes} ${keptText.loose.join(' ')}`;
  const inner = boxes.flatMap((box) => Array.from(box.querySelectorAll('blockquote[data-box]'))
    .map((el) => {
      const name = el.getAttribute('data-box') ?? '';
      return markOf(name, BARE_KIND[boxKind(name) ?? 'box']);
    }));
  const boxText = textOf(boxes);
  const written = [...boxText.matchAll(BRACKET_TEXT_RE)].map((m) => markOf(m[1], 'square'));
  // 상자 이름도 발문과 같이 공백을 걷고 괄호 종류는 지킨다(코덱스 r46·r47)
  const named = [...labels.map((label) => markOf(label, 'round')), ...inner, ...written]
    .filter((mark) => mark.core !== '');
  if (named.some(({ kind, core }) => markPattern(kind, core).test(text))) return true;
  const circled = [...new Set(boxText.match(CIRCLED_RE) ?? [])];
  // 범위는 같은 종류의 표시끼리 — `(가)~(다)`·`[A]~[C]`·`㉠~㉣` 가 뺄 표시를 가운데에 품으면 그 글을 묻는다(코덱스 r46·r54).
  // 남긴 이름 상자(〈보기〉)의 원문자 범위도 문단마다 본다 — 인용 없이 범위로 부르면 어느 작품 것인지 확인할 수 없어 빼지 않는다(코덱스 r55).
  // 상자 밖 문단도 발문처럼 본다 — '㉠과 ㉡을 비교해 보자' 가 뺄 구역의 ㉡ 을 부른다(코덱스 r63).
  //   등록 밖 구역((다) 학생 감상문)도 같다 — 제 원문자가 같은 표시면 지문 전체를 찍는 쪽으로 기운다(코덱스 r65)
  // 남기는 작품 상자 안 해설의 범위(`㉢~㉤을 비교해 보자`)도 뺄 구역의 원문자를 품으면 그 글을 부른다(코덱스 r99)
  const circledRange = (part: string) => circledRangeCovers(part, circled);
  const loose = [...keptText.loose, ...keptText.stray];
  if (rangeCovers(text, named) || circledRange(asked) || [...loose, ...keptText.noteParts, ...keptText.works].some(circledRange)) return true;
  return circled
    .some((mark) => asked.includes(mark) || loose.some((part) => part.includes(mark))
      || (keptText.noteParts.some((part) => part.includes(mark)) && !noteQuotesKept(mark, keptText, boxText)));
}

/** 원문자 바로 뒤 따옴표로 인용한 구절(`㉣ ‘까마득한 날에’` — 공백은 이미 걷혔다) */
const QUOTE_OPEN = '[‘\'“"「『]';
const QUOTE_BODY = '([^’\'”"」』]+)';

/**
 * 남긴 이름 상자(〈보기〉)가 부르는 원문자가 남긴 본문 것으로 확인되는가 — 본문에 그 원문자가 없으면 뺄 구역 것이다. 있어도
 * 뺄 구역에도 같은 원문자가 있으므로, 상자가 그 원문자를 부를 때마다 뒤에 인용한 구절이 남긴 본문에 있어야 남긴 작품 것으로
 * 본다. 인용 없이 부르거나 인용이 남긴 본문에 없으면 확인할 수 없어 빼지 않는다(코덱스 r49 — 〈보기〉가 (나)의 ㉣ 을 인용하는데
 * (가)에도 ㉣ 이 있다는 이유로 (나)를 뺐다). 인용 구절은 그 원문자 **바로 뒤에 붙은** 글이어야 하고(원문자와 구절을 따로 찾으면
 * (가)의 다른 줄에 같은 구절이 있을 때 (나)의 ㉣ 인용을 (가) 것으로 읽었다, 코덱스 r50), **같은 본문 덩이(문단·줄) 안에서** 붙어야 한다
 * (남긴 (가) 끝의 ㉣ 과 남긴 (다) 첫 구절을 이어 읽으면 안 된다, 코덱스 r51). 뺄 구역에도 같은 원문자 + 구절이 있으면(사이에
 * 여는 따옴표가 있어도) 어느 쪽인지 모르므로 빼지 않는다
 * @param mark - 원문자
 * @param kept - 남긴 글들
 * @param dropped - 뺄 구역의 글(공백을 걷은 꼴)
 * @returns 남긴 본문 것으로 확인되면 true
 */
function noteQuotesKept(mark: string, kept: KeptTexts, dropped: string): boolean {
  if (!kept.bodyParts.some((part) => part.includes(mark))) return false;
  const pattern = new RegExp(`${escapeRegExp(mark)}(?:${QUOTE_OPEN}${QUOTE_BODY})?`, 'gu');
  // 인용 구절은 상자 글의 같은 덩이 안에서만 원문자에 붙는다(다음 문단 첫머리 인용구를 잇지 않는다, 코덱스 r52)
  return kept.noteParts.flatMap((part) => [...part.matchAll(pattern)]).every((m) => {
    if (m[1] === undefined) return false;
    const cited = new RegExp(`${escapeRegExp(mark)}${QUOTE_OPEN}?${escapeRegExp(m[1])}`, 'u');
    return kept.bodyParts.some((part) => cited.test(part)) && !cited.test(dropped);
  });
}

/** 괄호 종류 + 속 글자 */
interface Mark {
  kind: BracketKind;
  core: string;
}

/**
 * 표시의 종류와 속 — 안 보이는 글자를 걷고, 바깥 괄호 한 겹이 있으면 그 종류로, 없으면 `bare` 종류로 본다
 * @param label - 상자·구역 표시
 * @param bare - 괄호 없이 적힌 표시가 찍히는 괄호 종류
 * @returns 종류와 속 글자
 */
function markOf(label: string, bare: BracketKind): Mark {
  const core = plainOf(label);
  const wrapped = new RegExp(`^(${ANY_OPEN})(.+)${ANY_CLOSE}$`, 'u').exec(core);
  if (!wrapped) return { kind: bare, core };
  const kind = (Object.keys(BRACKETS) as BracketKind[])
    .find((k) => new RegExp(`^${BRACKETS[k][0]}$`, 'u').test(wrapped[1])) ?? bare;
  return { kind, core: wrapped[2] };
}

/**
 * 그 종류의 괄호로 감싼 표시를 찾는 식
 * @param kind - 괄호 종류
 * @param core - 속 글자
 * @returns 정규식
 */
function markPattern(kind: BracketKind, core: string): RegExp {
  return new RegExp(`${BRACKETS[kind][0]}${escapeRegExp(core)}${BRACKETS[kind][1]}`, 'u');
}

/**
 * 표시 속 글자의 차례 — 같은 차례 묶음끼리만 견준다(구역 가~차, 영문 대문자, 영문 소문자, 숫자)
 * @param core - 괄호 속 글자
 * @returns 묶음 이름과 자리, 차례가 없으면 null
 */
function orderOf(core: string): { seq: string; at: number } | null {
  if (core.length === 1 && PAREN_ORDER.includes(core)) return { seq: 'ko', at: PAREN_ORDER.indexOf(core) };
  if (/^[A-Z]$/u.test(core)) return { seq: 'AZ', at: core.charCodeAt(0) };
  if (/^[a-z]$/u.test(core)) return { seq: 'az', at: core.charCodeAt(0) };
  if (/^\d{1,2}$/u.test(core)) return { seq: 'num', at: Number(core) };
  return null;
}

/**
 * 발문·선지의 범위가 뺄 표시를 가운데에 품는가 — 괄호 종류와 차례 묶음이 같은 것끼리(`(가)~(다)` 는 (나)를, `[A]~[C]` 는
 * [B] 를 품는다). 글로 안 적혀도 그 표시를 묻는다(코덱스 r46·r54)
 * @param text - 공백을 걷은 발문·선지(와 남긴 상자) 글
 * @param dropped - 뺄 표시들
 * @returns 품으면 true
 */
function rangeCovers(text: string, dropped: readonly Mark[]): boolean {
  return (Object.keys(BRACKETS) as BracketKind[]).some((kind) => {
    const [open, close] = BRACKETS[kind];
    const re = new RegExp(`${open}(.{1,2}?)${close}${RANGE_SEP}${open}(.{1,2}?)${close}`, 'gu');
    return [...text.matchAll(re)].some((m) => {
      const [a, b] = [orderOf(m[1]), orderOf(m[2])];
      if (!a || !b || a.seq !== b.seq) return false;
      const [lo, hi] = [a.at, b.at].sort((x, y) => x - y);
      return dropped.some((mark) => {
        const at = mark.kind === kind ? orderOf(mark.core) : null;
        return at !== null && at.seq === a.seq && at.at >= lo && at.at <= hi;
      });
    });
  });
}

/**
 * 발문·선지의 원문자 범위 `㉠~㉣` 가 뺄 구역의 원문자를 품는가 — 같은 원문자 묶음 안에서만(코덱스 r54)
 * @param asked - 공백을 걷은 발문·선지 글
 * @param circled - 뺄 구역에 있는 원문자들
 * @returns 품으면 true
 */
function circledRangeCovers(asked: string, circled: readonly string[]): boolean {
  const blockOf = (code: number) => CIRCLED_BLOCKS.findIndex(([lo, hi]) => code >= lo && code <= hi);
  return [...asked.matchAll(CIRCLED_RANGE_RE)].some((m) => {
    const [a, b] = [m[1].codePointAt(0) ?? 0, m[2].codePointAt(0) ?? 0];
    const block = blockOf(a);
    if (block < 0 || block !== blockOf(b)) return false;
    const [lo, hi] = [a, b].sort((x, y) => x - y);
    return circled.some((mark) => {
      const code = mark.codePointAt(0) ?? 0;
      return blockOf(code) === block && code >= lo && code <= hi;
    });
  });
}

/**
 * 정규식 특수 문자 걷기
 * @param value - 글
 * @returns 글자 그대로 찾는 식
 */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
