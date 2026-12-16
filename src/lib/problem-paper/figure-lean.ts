import { isAuxiliaryBox } from '@/lib/box-labels';
import type { PaperItemSnapshot } from '@/types/problem-bank';

/** 그림 태그·자리표시자 — 그림 속 글은 읽을 수 없다 */
const FIGURE_MARK_RE = /<(?:figure|img)\b|data-figure/i;

/**
 * 발문·선지가 그림에 기대는가 — 그림(통째 그림 문항 포함) 속에서 `(나)` 를 물으면 글로는 못 잡으니, 판정할 수 없는 묶음은 뺄 구역을
 * 부르는 것으로 보고 지문 전체를 인쇄한다(코덱스 r58)
 * @param item - 문항 스냅샷
 * @returns 기대면 true
 */
export function leansOnFigure(item: PaperItemSnapshot): boolean {
  if (item.render_mode === 'image') return true;
  // 자리표시자 없이 저장된 문항 그림도 인쇄가 발문 뒤에 붙인다(`unplacedFigures`) — 글로는 못 읽는다(코덱스 r59)
  if ((item.figure_paths ?? []).some((path) => Boolean(path?.trim()))) return true;
  return [item.stem_html ?? '', ...(item.choices ?? [])].some((html) => FIGURE_MARK_RE.test(html));
}

/**
 * 남기는 글에 글로 못 읽는 그림이 찍히는가 — 남기는 딸린 상자(〈보기〉·이름 없는 상자) 안의 그림, 자리표시자가 없어 지문 끝에 붙는 그림,
 * 그리고 **남기는 작품 구역 밖**의 그림(두 작품 상자 사이에 따로 둔 공통 자료 그림 — 코덱스 r61).
 * 그 그림이 `(나)` 를 인용하면 글로는 못 잡으니 지문 전체를 인쇄한다(코덱스 r60). 경로가 빈 자리표시자는 '그림 없음' 안내만 찍혀 보지 않는다.
 * @param kept - 뺄 구역을 떼어 낸 지문 DOM
 * @param keptWorkBoxes - 남기는 작품의 구역 상자들(kept 안의 요소)
 * @param figures - 지문 그림 경로들 (1번이 index 0)
 * @param placed - 빼기 전 본문에 자리표시자가 있던 순번들
 * @param numbersIn - HTML 의 자리표시자 순번을 읽는 함수
 * @returns 찍히면 true
 */
export function keptLeansOnFigure(
  kept: Element, keptWorkBoxes: readonly Element[], figures: readonly string[], placed: ReadonlySet<number>,
  numbersIn: (html: string) => number[],
): boolean {
  const hasPath = (n: number) => Boolean(figures[n - 1]?.trim());
  const shows = (el: Element) => el.querySelector('img') !== null || numbersIn(el.innerHTML).some(hasPath);
  if (figures.some((path, i) => Boolean(path?.trim()) && !placed.has(i + 1))) return true;
  if (shows(outsideWorks(kept, keptWorkBoxes))) return true;
  return Array.from(kept.querySelectorAll('blockquote')).filter(isAuxiliaryBox).some(shows);
}

/**
 * 남기는 작품 구역을 걷어 낸 사본 — 남는 것은 작품 구역에 속한다고 확인할 수 없는 글·그림이다
 * @param kept - 지문 DOM
 * @param keptWorkBoxes - 남기는 작품 구역 상자들
 * @returns 사본
 */
function outsideWorks(kept: Element, keptWorkBoxes: readonly Element[]): Element {
  const marks = keptWorkBoxes.map((box) => {
    box.setAttribute('data-kept-work', '');
    return box;
  });
  const copy = kept.cloneNode(true) as Element;
  marks.forEach((box) => box.removeAttribute('data-kept-work'));
  copy.querySelectorAll('[data-kept-work]').forEach((box) => box.remove());
  return copy;
}
