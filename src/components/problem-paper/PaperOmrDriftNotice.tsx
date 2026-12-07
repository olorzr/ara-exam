'use client';

import { omrCardDriftMessage, type OmrCardDrift } from '@/hooks/useOmrCardLive';
import { holdOutranksDrift } from '@/lib/problem-paper/omr-card-drift';
import { OMR_CARD_CHECKING_MESSAGE, OMR_CARD_TOOLBAR_PRINT_MESSAGE } from '@/lib/problem-paper/omr-card-settle';
import { PAPER_SYNC_CHECKING_MESSAGE, paperSyncHoldMessage, type PaperSyncHold } from '@/lib/problem-paper/paper-edit';

interface PaperOmrDriftNoticeProps {
  /** 카드 어긋남(없으면 null) */
  drift: OmrCardDrift | null;
  /** 고친 내용이 아직 성적에 반영되지 않았다(반영 대기 · 얼어붙음, 코덱스 23·25R) — 어긋남보다 먼저 알린다 */
  hold?: PaperSyncHold | null;
  /** 반영 대기를 아직 처음 묻는 중(코덱스 26R) — 답을 받을 때까지(기한 8초) 문서 대신 이 안내 */
  checking?: boolean;
  /** 굳힌 카드를 아직 처음 읽는 중(코덱스 27R) — 기한 8초 */
  cardChecking?: boolean;
  /** 툴바 확인 없이 찍는 인쇄(코덱스 57R) — 그 인쇄에만 툴바 단추로 인쇄하라는 안내 */
  toolbarOnly?: boolean;
  cardName: string;
}

/**
 * 문제지에 고른 OMR 카드가 관리자센터에서 바뀌었다는 안내 — **문서 대신 그리고 인쇄물에도 찍힌다**(코덱스 6R).
 *
 * 인쇄 단추는 잠기지만 Cmd/Ctrl+P 는 단추를 건너뛴다. 문서를 그대로 두면 옛 칸 수의 장 안내('61번부터 둘째 장')가
 * 조용히 인쇄돼 스캐너와 어긋난다 — 다른 곳에서 고쳐진 문제지(`PaperStaleNotice`)와 같은 규약으로 문서를 이 안내로 바꾼다.
 * 정답표 반영 대기일 때(`hold`)도 같은 자리에 그린다 — 인쇄물이 성적의 정답표·카드와 맞지 않을 수 있다. 채점 전 반영 대기인데 카드 문제가
 * 확인됐으면 카드 문제가 먼저다(`holdOutranksDrift`, 코덱스 98R — 다시 보내도 지워진 카드라 거절된다).
 * 처음 반영 대기를 묻는 동안(`checking`)도 문서 대신 그린다 — 그 사이 Cmd/Ctrl+P 로 반영 대기인 문제지가 찍혔다(코덱스 26R).
 * 카드를 처음 읽는 동안(`cardChecking`)도 같다 — 없어진 카드의 장 안내가 찍혔다(코덱스 27R).
 * 툴바 확인 없이 찍는 인쇄(`toolbarOnly`)는 그 인쇄물에 툴바 단추로 인쇄하라고 적는다(코덱스 57R).
 * @param props - 어긋남 · 반영 대기 · 확인 중(반영 대기 · 카드) · 카드 이름
 * @returns 안내(알릴 것이 없으면 null)
 */
export default function PaperOmrDriftNotice({
  drift, hold = null, checking = false, cardChecking = false, toolbarOnly = false, cardName,
}: PaperOmrDriftNoticeProps) {
  if (hold && holdOutranksDrift(hold, drift)) {
    return (
      <div role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800">
        <p className="break-keep [overflow-wrap:anywhere]"><strong>{paperSyncHoldMessage(hold)}</strong></p>
      </div>
    );
  }
  if (!drift && (checking || cardChecking)) {
    return (
      <div role="status" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        <p className="break-keep [overflow-wrap:anywhere]">{checking ? PAPER_SYNC_CHECKING_MESSAGE : OMR_CARD_CHECKING_MESSAGE}</p>
      </div>
    );
  }
  if (!drift && toolbarOnly) {
    return (
      <div role="status" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        <p className="break-keep [overflow-wrap:anywhere]">{OMR_CARD_TOOLBAR_PRINT_MESSAGE}</p>
      </div>
    );
  }
  if (!drift) return null;
  return (
    <div role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800">
      <p className="break-keep [overflow-wrap:anywhere]">
        <strong>OMR 카드가 바뀌어 이 문제지를 지금 인쇄할 수 없어요.</strong> {omrCardDriftMessage(drift, cardName)}
      </p>
    </div>
  );
}
