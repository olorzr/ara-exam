/**
 * 사진 경로의 뜻 있는 표기 지키기(순수 함수, 코덱스 21R · 26R).
 *
 * 은행 정화기(`sanitize-problem.ts`)는 허용 목록 밖의 요소·속성·CSS 를 지운다. 같은 뜻의 허용 태그가 있는 `b·i·del·strike` 는 정화
 * 전에 바꿔 살린다(`photoEquivalentTags`). 그 밖에 정화가 지우거나 바꾼 것은 **골라 보지 않고 모두** 잃은 것으로 본다(`markupLost`) —
 * 정화 전·뒤를 같은 모양(`reading-marks.toReading` — 모든 요소·속성, 블록의 구간·깊이)으로 읽어 견주고, 다르면 자동 적재가 막는다.
 * 뽑아 둔 태그 목록만 보던 때 선지 안의 `<ol><li>갑</li><li>을</li></ol>` 이 '갑을' 로, 빨간 글자가 검은 글자로 바뀐 채 확인될 수
 * 있었다(코덱스 26R). 같게 보는 다름은 `toReading` 의 목록(속성 차례·style 띄어쓰기·b=strong·속성 없는 span·tbody·글자 참조 …)뿐이다.
 */
import { identicalReading, isBlockTag, toReading } from './reading-marks';

/** 같은 뜻의 허용 태그로 바꿀 것 */
const EQUIVALENT: Readonly<Record<string, string>> = { b: 'strong', i: 'em', del: 's', strike: 's' };

/**
 * 은행에 같은 뜻의 허용 태그가 있는 표기를 그 태그로 바꾼다(`b`→`strong`, `i`→`em`, `del`·`strike`→`s`).
 * @param html - 모델이 낸 HTML
 * @returns 바꾼 HTML
 */
export function photoEquivalentTags(html: string): string {
  return html.replace(/<(\/?)(b|i|del|strike)(?=[\s/>])/gi, (_all, slash: string, tag: string) => `<${slash}${EQUIVALENT[tag.toLowerCase()]}`);
}

/**
 * 두 칸이 같은 모양인가 — 글자·모든 요소·속성·블록 구간까지(`toReading` 의 같게 보는 다름만 빼고).
 * @param a - HTML
 * @param b - HTML
 * @returns 같으면 true
 */
export function sameMarkup(a: string, b: string): boolean {
  return identicalReading(toReading(a), toReading(b));
}

/**
 * 정화가 요소·속성·글을 지웠거나 바꿨는가(허용한 같게 보는 다름 밖에서).
 * @param before - 정화 전(같은 뜻 태그 바꾸기·다듬기 뒤) HTML
 * @param after - 정화한 HTML
 * @returns 잃었으면 true
 */
export function markupLost(before: string, after: string): boolean {
  return !sameMarkup(before, after);
}

/** 다듬기가 바꿔도 되는 것 — 상자 말머리 값(`normalizeBoxAttributes`·`defaultStemBoxes`, 바뀜은 `fieldChanged` 가 본다) */
const BOX_ATTR = /^data-box=/;

/**
 * 블록 종류^깊이별 개수(자리는 뺀다 — 다듬기는 배점 글자를 지울 수 있다). 꾸밈 글은 세지 않는다 — 다듬기는 블록(빈 문단·상자)만
 * 건드리고, 배점 글자만 든 굵게는 글과 함께 비어 사라진다(글 지우기는 `fieldChanged` 가 본다).
 */
function markKinds(html: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const mark of toReading(html).marks) {
    const m = /^([^[^]+)(?:\[(.*)\])?(\^\d+)$/.exec(mark.slice(0, mark.lastIndexOf('@')));
    if (!m || !isBlockTag(m[1])) continue;
    const attrs = (m[2] ?? '').split(',').filter((a) => a && !BOX_ATTR.test(a)).join(',');
    const kind = `${m[1]}${attrs ? `[${attrs}]` : ''}${m[3]}`;
    out.set(kind, (out.get(kind) ?? 0) + 1);
  }
  return out;
}

/**
 * 정화 전 다듬기(빈 문단 맞추기·상자 말머리)가 요소·속성을 지웠는가(코덱스 29R) — 자리는 견주지 않고 종류^깊이(속성 포함)의 개수만.
 * `<p style="background-color:yellow">&nbsp;</p>` 를 `<p></p>` 로 맞추면 속성이 사라진다 — 정화 전·뒤만 견주면 못 봤다.
 * @param input - 다듬기 전(같은 뜻 태그·그림 번호를 맞춘 것)
 * @param prepared - 다듬은 HTML
 * @returns 잃었으면 true
 */
export function preparedLost(input: string, prepared: string): boolean {
  const had = markKinds(input);
  const has = markKinds(prepared);
  return [...had].some(([kind, n]) => (has.get(kind) ?? 0) < n);
}
