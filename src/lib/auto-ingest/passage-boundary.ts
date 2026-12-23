/**
 * 쪽 경계에서 같은 줄이 되풀이되는가(순수 함수, 코덱스 20R).
 *
 * 사진 경로는 한 묶음 안의 쪽 조각을 견주지 않고 그대로 이어 붙인다(merge `concatContinuations`). 그러면 앞 쪽 끝을 다음 쪽 머리에서
 * 한 번 더 읽은 경우 같은 줄이 두 번 들어간다. 그것이 실제로 되풀이해 인쇄된 줄인지(시의 후렴) OCR 이 겹쳐 읽은 것인지는 글만으로
 * 못 가른다 — 그래서 **다음 조각이 앞 조각의 마지막 줄이나 마지막 문장으로 시작하면** 막고 선생님이 시험지를 본다. 잘라 내지 않는다.
 */

/** 줄로 볼 끝 태그·줄바꿈 */
const LINE_END_RE = /<br\s*\/?>|<\/(?:p|div|li|tr|td|th|h[1-6]|blockquote|figure)>/gi;
const ENTITIES: Readonly<Record<string, string>> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'" };
/** 견줄 꼬리의 최소 글자 수(띄어쓰기 뺌) */
const TAIL_MIN = 2;

function plainLines(html: string): string[] {
  return html.normalize('NFC').replace(LINE_END_RE, '\n').replace(/<[^>]*>/g, '')
    .replace(/&(#?\w+);/g, (all, name: string) => ENTITIES[name] ?? all)
    .split('\n').map((line) => line.trim()).filter(Boolean);
}

const squash = (text: string): string => text.replace(/\s+/g, '');

/**
 * 조각의 꼬리 — 마지막 줄과 그 줄의 마지막 문장(띄어쓰기 뺌).
 * @param html - 조각 HTML
 * @returns 견줄 꼬리들(짧은 것은 뺀다)
 */
export function fragmentTails(html: string): string[] {
  const last = plainLines(html).at(-1) ?? '';
  const sentence = last.split(/(?<=[.?!。])\s+/).filter(Boolean).at(-1) ?? '';
  return [...new Set([squash(last), squash(sentence)])].filter((tail) => tail.length >= TAIL_MIN);
}

/**
 * 이어 붙인 조각 가운데 앞 조각의 마지막 줄·문장으로 시작하는 조각이 있는가.
 * @param fragments - 쪽 차례의 조각 HTML
 * @returns 있으면 true
 */
export function hasBoundaryRepeat(fragments: readonly string[]): boolean {
  return fragments.some((html, k) => {
    if (k === 0) return false;
    const head = squash(plainLines(html).join(''));
    return fragmentTails(fragments[k - 1]).some((tail) => head.startsWith(tail));
  });
}
