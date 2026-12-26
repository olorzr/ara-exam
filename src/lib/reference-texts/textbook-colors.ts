import type { ReferenceTextListItem } from '@/types/reference-text';

/**
 * 교과서마다 정해 둔 교재 표지 색 — 원장님이 만든 내신 교재 표지의 바탕색에서 쟀다. 열쇠는 `<교과서>|<학년>`.
 * ⚠️ 인쇄 교재의 `자체교재/tools/naesin-colors.json` 과 같은 값이어야 책과 화면 색이 같다.
 */
const TEXTBOOK_COLORS: ReadonlyMap<string, string> = new Map([
  ['동아|2', '#BDCFE9'], ['미래엔(민병곤)|2', '#EADEC6'], ['미래엔(신유식)|2', '#D6B3D9'], ['비상(박영민)|2', '#ECEE9B'],
  ['비상(박현숙)|2', '#DCE2DE'], ['천재(노미숙)|2', '#F0B5D1'], ['천재(정호웅)|2', '#ADDDAA'], ['해냄|2', '#F5BFBE'],
  ['동아|3', '#8DA7D5'], ['미래엔(민병곤)|3', '#C7B99F'], ['미래엔(신유식)|3', '#BA7ABD'], ['비상(박영민)|3', '#EBE266'],
  ['비상(박현숙)|3', '#B1BDB9'], ['천재(노미숙)|3', '#E77AB4'], ['천재(정호웅)|3', '#7DC988'], ['해냄|3', '#F18B8C'],
]);

/**
 * 우리 교재 글의 표지 색. 적재 열쇠(`아라교재|<교과서>|중<학년>-<학기>-…`)에서 교과서와 학년을 읽는다.
 * @param row - 글 한 편
 * @returns 색. 우리 교재 글이 아니거나 표지가 없는 교과서면 undefined(화면은 기본 노랑)
 */
export function araTextbookColor(row: Pick<ReferenceTextListItem, 'source_key'>): string | undefined {
  const found = /^아라교재\|([^|]+)\|중([1-3])-/.exec(row.source_key ?? '');
  return found ? TEXTBOOK_COLORS.get(`${found[1]}|${found[2]}`) : undefined;
}
