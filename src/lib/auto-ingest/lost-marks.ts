/**
 * 편집기를 거치며 사라진 표시 찾기(순수 함수) — 편집기(TipTap)는 모르는 표시를 말없이 버린다(글자 배경색, 네모 안 밑줄 …).
 * 표시가 걸린 글자 수가 줄었으면 이름을 돌려주고, 화면이 반영 전에 선생님께 묻는다.
 */

const TOKEN_RE = /<(\/)?([a-z][a-z0-9]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)/gi;
const VOID_TAGS: ReadonlySet<string> = new Set(['br', 'hr', 'img', 'col']);
const NAMES = { u: '밑줄', code: '네모', strong: '굵게', em: '기울임', s: '취소선', color: '배경색', border: '칸 테두리색', align: '정렬' } as const;
type MarkName = keyof typeof NAMES;
const isMark = (tag: string): tag is MarkName => tag in NAMES && !['color', 'border', 'align'].includes(tag);
/** 칸·문단에 걸리는 표시 — 글자가 없는 칸에도 뜻이 있어 글자 수가 아니라 자리 수로 센다 */
const BLOCK_STYLES: ReadonlyArray<[MarkName, RegExp]> = [
  ['border', /border-(?:top|right|bottom|left)-color\s*:/gi], ['align', /text-align\s*:\s*(?:center|right|justify)/gi],
  ['color', /background-color\s*:/gi],
];

/** 스타일 표시마다 걸린 자리 수 */
function styledPlaces(html: string): Map<MarkName, number> {
  const cells = [...html.matchAll(TOKEN_RE)].filter((m) => m[2] !== undefined && !m[1]);
  return new Map(BLOCK_STYLES.map(([name, re]) => {
    const own = name === 'color' ? cells.filter((m) => /^(?:t[dh]|p|h[34]|li|blockquote)$/i.test(m[2])) : cells;
    return [name, own.reduce((n, m) => n + (m[3].match(re)?.length ?? 0), 0)];
  }));
}

/** 표시마다 걸린 글자 수 */
function markedLengths(html: string): Map<MarkName, number> {
  const open: Array<{ tag: string; marks: MarkName[] }> = [];
  const out = new Map<MarkName, number>();
  for (const m of html.matchAll(TOKEN_RE)) {
    if (m[4] !== undefined) {
      const size = m[4].replace(/&[a-z0-9#]+;/gi, '_').replace(/\s/g, '').length;
      for (const mark of new Set(open.flatMap((o) => o.marks))) out.set(mark, (out.get(mark) ?? 0) + size);
      continue;
    }
    const tag = m[2].toLowerCase();
    if (VOID_TAGS.has(tag)) continue;
    if (m[1]) {
      const at = open.findLastIndex((o) => o.tag === tag);
      if (at >= 0) open.splice(at, 1);
      continue;
    }
    open.push({ tag, marks: [...(isMark(tag) ? [tag] : []), ...(/background-color\s*:/i.test(m[3]) ? ['color' as const] : [])] });
  }
  return out;
}

/**
 * 고친 뒤 줄어든 표시.
 * @param before - 고치기 전 본문
 * @param after - 고친 본문
 * @returns 줄어든 표시 이름(없으면 빈 목록)
 */
export function lostMarks(before: string, after: string): string[] {
  const fewer = (count: (html: string) => Map<MarkName, number>): MarkName[] => {
    const now = count(after);
    return [...count(before)].filter(([mark, n]) => (now.get(mark) ?? 0) < n).map(([mark]) => mark);
  };
  return [...new Set([...fewer(markedLengths), ...fewer(styledPlaces)])].map((mark) => NAMES[mark]);
}
