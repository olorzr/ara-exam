import type { PaperItemSnapshot } from '@/types/problem-bank';

/**
 * 이미지로 출제한 문항의 규칙 (순수 함수) — 이미지 한 장으로 인쇄하는가, 번호가 원본과 어긋났는가.
 * [blocks.ts](./blocks.ts) 에서 갈라냈다(그 파일이 300줄에 닿았다). 이름은 거기서도 그대로 내보낸다.
 */

/**
 * 이 문항을 **잘라 둔 이미지 한 장으로** 인쇄하는가.
 *
 * ⚠️ 블록 만들기·번호 어긋남 판정·인쇄 준비 확인(`imagePathsOf`)이 **모두 이 함수**를 쓴다.
 *    갈리면 이미지로 인쇄하는 문항의 본문 삽화(인쇄에 안 나가는 그림)가 깨졌다고 인쇄 단추가
 *    잠긴다(2026-10-15 리뷰 10번). `image_path` 가 비면 글 문항으로 떨어지고 그때는 삽화가 필요하다.
 * @param item - 문제지 항목
 * @returns 이미지 블록 하나로 그리면 true
 */
export function problemPrintsAsImage(item: PaperItemSnapshot): boolean {
  return item.render_mode === 'image' && Boolean(item.image_path);
}

/**
 * 이미지로 출제한 문항 중 **인쇄 번호와 원본 번호가 다른** 것들.
 *
 * ⚠️ 잘라 둔 이미지에는 원본 시험지의 문항 번호가 그대로 찍혀 있다(그래야 선지까지
 *    안 잘린다). 문제지에서 자리가 바뀌면 이미지의 '17' 과 우리가 찍는 '01' 이 함께
 *    보여 학생이 답안지와 맞추기 어렵다. 자동으로 지울 방법이 없으므로
 *    화면에서 알려 선생님이 판단하게 한다(코덱스 리뷰 20R).
 * @param items - 문제지 항목
 * @returns `{ printed, original }` 목록
 */
export function renumberedImageItems(
  items: readonly PaperItemSnapshot[],
): { printed: number; original: number }[] {
  const out: { printed: number; original: number }[] = [];
  items.forEach((item, i) => {
    if (!problemPrintsAsImage(item)) return;
    if (item.number === null || item.number === i + 1) return;
    out.push({ printed: i + 1, original: item.number });
  });
  return out;
}

/**
 * 번호가 어긋난 채로 인쇄하기 전에 한 번 묻는 말 — 없으면 null.
 *
 * ⚠️ 화면 경고만으로는 모자랐다(코덱스 리뷰). 경고는 `data-no-print` 라 **인쇄물에는
 *    안 나가고**, 아래로 스크롤해 인쇄 버튼을 누르면 그대로 찍힌다 — 학생은 '01' 이라고
 *    적힌 문항 안에서 '17' 을 보고 답안지의 1번과 맞추지 못한다. 자동으로 지울 방법은
 *    여전히 없으므로(잘라 둔 이미지에 번호가 찍혀 있다) **누를 때 한 번 더 묻는다.**
 * @param renumbered - `renumberedImageItems` 의 결과
 * @returns 확인창 문구 또는 null(물을 것이 없다)
 */
export function renumberedPrintConfirmMessage(
  renumbered: readonly { printed: number; original: number }[],
): string | null {
  if (renumbered.length === 0) return null;
  const some = renumbered.slice(0, 5)
    .map((r) => `${r.printed}번(원본 ${r.original}번)`).join(', ');
  const rest = renumbered.length > 5 ? ` 외 ${renumbered.length - 5}개` : '';
  return [
    `이미지로 출제한 ${renumbered.length}개 문항의 번호가 원본과 달라요: ${some}${rest}.`,
    '잘라 둔 이미지에는 원본 번호가 찍혀 있어 인쇄물에 두 번호가 함께 보이고,',
    '학생이 답안지와 맞추기 어렵습니다.',
    '',
    '그대로 인쇄할까요?',
  ].join('\n');
}
