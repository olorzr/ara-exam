import type { OmrCardLiveState } from '@/hooks/useOmrCardLive';
import type { PaperPrintTicket } from '@/hooks/usePaperPrintSoon';
import type { PaperSyncHoldLink } from '@/hooks/usePaperSyncHold';
import type { PaperSyncHold } from '@/lib/problem-paper/paper-edit';

// `usePaperOmrGuard` 가 돌려주는 모양 — 훅 파일 300줄 상한으로 뗐다(코덱스 73R). 훅이 다시 내보낸다

/** 보기 화면의 OMR 카드 인쇄 지킴 */
export interface PaperOmrGuard {
  /** 카드 확인(툴바의 '카드 PDF' 가 같은 상태를 쓴다) */
  live: OmrCardLiveState;
  /** 문제지·교사용을 그리는데 카드가 어긋났거나 반영 대기가 남은 것을 이미 안다 — 문서 대신 인쇄되는 안내를 그리고 인쇄 단추를 잠근다 */
  blocked: boolean;
  /** 반영 대기(`pending`)·얼어붙음(`frozen`) — 아는 값(코덱스 23·25R) */
  hold: PaperSyncHold | null;
  /** OMR 문제지의 반영 대기나 읽은 판을 아직 처음 확인하는 중 — 그동안 문서 대신 '확인하는 중' 안내를 그린다(코덱스 26·28R) */
  checking: boolean;
  /** 굳힌 카드의 첫 읽기가 아직 안 끝났다(기한 8초) — 그동안 문서 대신 '카드를 확인하는 중' 안내를 그린다(코덱스 27R) */
  cardChecking: boolean;
  /** 툴바 확인 없이 찍는 Cmd/Ctrl+P — 카드를 고른 문제지·교사용은 그 인쇄에만 '툴바의 인쇄 단추로' 안내를 찍는다(코덱스 57R) */
  toolbarOnly: boolean;
  /** 툴바에 넘길 고치기 상태 묶음(인쇄 지킴과 같은 차례의 값 — '수정' 입구·반영 대기 경고·'카드 PDF') */
  holdLink: PaperSyncHoldLink;
  /** 인쇄 직전 확인(`useCheckedPrint` 에 넘긴다) — 멈춰야 하면 true */
  check: () => Promise<boolean>;
  /** `window.print()` 바로 앞의 동기 확인 — 확인이 끝난 뒤 도착한 더 새 결과가 어긋났으면 안내하고 true(코덱스 7R).
   *  false 면 바로 뒤의 `window.print()` 한 번을 창 복귀 인쇄 가림에서 뺀다 — 마지막 `check` 를 시작한 뒤 창으로 돌아온 적이
   *  없을 때만(코덱스 40·41R). 허락한 확인(`gen`)보다 더 새 확인이 시작됐거나 그 확인이 끝난 화면(`viewMode`)이 지금 화면과
   *  다르면 멈춘다(코덱스 82R) */
  stopsNow: (since?: number, gen?: number, viewMode?: string) => boolean;
  /**
   * 다음 작업에서 `stopsNow` 를 다시 보고 통과하면 `window.print()` — React 효과 안에서 인쇄하면 `beforeprint` 의 `flushSync` 가
   * 못 돌아 창 복귀 가림이 그 인쇄에 안 찍힌다(코덱스 42R, 번호 확인창 뒤의 미뤄진 인쇄). `pageBlocked` 는 페이지의 다른 잠금을
   * 그때의 값으로 본다(코덱스 49R). `ticket` 은 인쇄를 허락한 확인의 표(`printTicket`) — 안 주면 마지막으로 끝난 확인의 표
   */
  printSoon: (pageBlocked?: () => boolean, ticket?: PaperPrintTicket) => void;
  /** 마지막으로 끝난 확인의 표 — 확인 콜백 안에서 잡아 미뤄진 인쇄에 넘긴다(그 사이 새 확인이 시작되면 인쇄하지 않는다, 코덱스 56R) */
  printTicket: () => PaperPrintTicket;
}
