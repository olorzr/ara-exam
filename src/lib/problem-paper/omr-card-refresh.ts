/**
 * OMR 카드 거절 → 카드 목록 다시 읽기.
 *
 * 저장 RPC 의 카드 트리거(sql/122 `problem_papers_guard_omr_card`)는 고른 카드가 그사이 관리자센터에서 없어졌거나
 * 못 쓰게 됐으면 HINT `omr_card` 로 거절한다. 고르기 칸은 목록을 한 번만 읽으므로, 거절된 카드가 계속 고를 수
 * 있게·추천으로 남지 않게 저장 훅이 이 신호를 울리고 `useOmrCardChoice` 가 목록을 다시 읽는다(코덱스 14R).
 * 조합 상태(담은 문항·제목)는 건드리지 않는다.
 */

/** sql/122 카드 트리거의 HINT — 둘이 같은 글자여야 한다 */
export const OMR_CARD_REJECTED_HINT = 'omr_card';

/** 고치기 저장에서 카드가 거절됐다 */
export class PaperOmrCardRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PaperOmrCardRejectedError';
  }
}

/**
 * 오류가 카드 거절인가 — PostgREST 오류(`hint`) 또는 고치기 저장의 오류 클래스.
 * @param error - 저장이 던진 값
 * @returns 카드 거절이면 true
 */
export function isOmrCardRejection(error: unknown): boolean {
  if (error instanceof PaperOmrCardRejectedError) return true;
  if (typeof error !== 'object' || error === null || !('hint' in error)) return false;
  return (error as { hint?: unknown }).hint === OMR_CARD_REJECTED_HINT;
}

const listeners = new Set<() => void>();

/**
 * 카드 목록을 다시 읽게 한다(열린 고르기 칸 전부).
 */
export function requestOmrCardListReload(): void {
  for (const listener of [...listeners]) listener();
}

/**
 * 다시 읽기 신호를 듣는다.
 * @param listener - 신호가 오면 부를 함수
 * @returns 듣기를 그만두는 함수
 */
export function onOmrCardListReload(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
