import type { PaperEditState } from './paper-edit';
import { sameInstant } from './same-instant';

/**
 * 마지막 고치기 상태 물음(sql/122 ⑤)이 받는 시험과 **같은 DB 스냅샷**에서 돌려준 카드 PDF 주소·문제지 판으로 '카드 PDF' 와
 * 인쇄를 마지막으로 가른다(코덱스 63·64R). `PaperOmrCardLink` 와 `usePaperOmrGuard` 가 같이 쓴다 — 훅 300줄 상한으로 뗐다.
 */

/** 문제지가 다른 곳에서 고쳐져 이 화면의 카드를 믿을 수 없을 때 */
export const PAPER_CARD_STALE_MESSAGE = '다른 곳에서 이 문제지가 고쳐졌어요 — 새로 고친 뒤 카드 PDF 를 열어 주세요.';

/** 문제지 판을 확인하지 못했을 때(조회 실패·기한) — 그대로라고 믿고 열지 않는다(코덱스 21R) */
export const PAPER_CARD_UNVERIFIED_MESSAGE = '문제지가 그대로인지 확인하지 못했어요. 잠시 뒤 다시 눌러 주세요.';

/** 카드를 받을 학원 성적 시험을 확인하지 못했을 때(sql/122 `card_unverified`, 코덱스 61R) — 인쇄는 되지만 카드 PDF 는 열지 않는다 */
export const PAPER_CARD_EXAM_UNVERIFIED_MESSAGE = '카드를 받을 학원 성적 시험을 확인하지 못했어요. 잠시 뒤 다시 눌러 주세요.';

/** 상태 물음에 이 문제지가 없었다 — 지워졌다(코덱스 64R, 옛 판으로 판단하던 것을 '반영됨' 으로 읽어 옛 카드를 열었다) */
export const PAPER_CARD_MISSING_MESSAGE = '이 문제지를 찾지 못했어요. 지워졌을 수 있어요 — 문제지 목록에서 다시 열어 주세요.';

/** 카드를 확인하는 사이 같은 카드의 파일이 바뀌었다(코덱스 64R) — 다시 누르면 새 주소로 다시 확인한다 */
export const PAPER_CARD_FILE_CHANGED_MESSAGE = 'OMR 카드 파일이 방금 바뀌었어요. 다시 눌러 주세요.';

/** 인쇄 직전 마지막 물음의 판이 이 화면과 다르다 — 다른 곳에서 고쳐졌다(코덱스 64R) */
export const PAPER_PRINT_STALE_MESSAGE = '다른 곳에서 이 문제지가 고쳐졌어요 — 새로 고친 뒤 인쇄해 주세요.';

/**
 * '카드 PDF' 가 열 주소 — 문제지 판이 이 화면과 같을 때만(코덱스 63R). 브라우저에서 카드·판·시험을 따로 읽으면 어느 차례든
 * 마지막 읽기 뒤에 바뀐 것이 남았다(옛 PDF 를 열었다).
 * @param snap - 마지막으로 반영한 상태
 * @param viewed - 이 화면의 판
 * @returns 열 주소, 거절(글이 없으면 말없이 — 뒤에서 '카드 파일을 찾지 못했어요'), 옛 RPC(키 없음)면 null — 카드 읽기의 주소로 떨어진다
 */
export function serverCard(
  snap: PaperEditState | undefined,
  viewed: string | undefined,
): { url: string } | { refusal: string | null } | null {
  if (!snap || snap.cardFileUrl === undefined) return null;
  if (!snap.cardRevision) return { refusal: PAPER_CARD_EXAM_UNVERIFIED_MESSAGE };
  if (viewed && !sameInstant(snap.cardRevision, viewed)) return { refusal: PAPER_CARD_STALE_MESSAGE };
  return snap.cardFileUrl ? { url: snap.cardFileUrl } : { refusal: null };
}

/**
 * 카드 문제지·교사용 인쇄 직전의 마지막 물음으로 멈출 까닭(코덱스 64R — 앞 물음이 받는 시험을 확인한 뒤 판 확인을 기다리는
 * 사이 관리자센터가 시험을 지우면 판도 카드도 그대로라 인쇄됐다). 반영 대기(받는 시험 없음 포함)는 부르는 쪽이 `holdStops` 로 본다.
 * 못 물음(`card_unverified`·판 null)은 막지 않는다 — 조회 실패로 인쇄를 영영 막지 않는다(예전과 같다).
 * @param snap - 마지막으로 반영한 상태
 * @param missing - 그 물음에 문제지가 없었다
 * @param viewed - 이 화면의 판(없으면 판은 견주지 않는다)
 * @returns 알릴 글(멈추지 않으면 null)
 */
export function printSnapshotStop(snap: PaperEditState | undefined, missing: boolean, viewed: string | undefined): string | null {
  if (missing) return PAPER_CARD_MISSING_MESSAGE;
  if (!snap?.cardRevision || !viewed) return null;
  return sameInstant(snap.cardRevision, viewed) ? null : PAPER_PRINT_STALE_MESSAGE;
}
