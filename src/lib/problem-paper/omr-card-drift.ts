/**
 * 굳힌 OMR 카드와 지금 양식의 어긋남 — 순수 함수. `useOmrCardLive` 가 300줄 상한으로 뗐고 그 훅이 다시 내보낸다(코덱스 72R).
 */

import type { OmrCardLive } from '@/lib/problem-paper/omr-cards';
import type { PaperOmrCard } from '@/lib/problem-paper/omr-card-advice';

/** 굳힌 카드와 지금 양식이 어긋난 모양 — 없으면 null(맞거나, 아직 못 읽었거나, 읽지 못했다) */
export type OmrCardDrift =
  | { kind: 'missing' }
  | { kind: 'unusable' }
  | { kind: 'capacity'; from: number; to: number };

/**
 * 지금 양식 상태를 굳힌 카드와 견준다(순수 함수).
 * @param card - 문제지에 굳힌 카드
 * @param live - 지금 양식 상태(못 읽었으면 null)
 * @returns 어긋남, 맞거나 모르면 null
 */
export function omrCardDriftOf(card: PaperOmrCard, live: OmrCardLive | null): OmrCardDrift | null {
  if (!live) return null;
  if (live.missing) return { kind: 'missing' };
  if (live.perSheet === null) return { kind: 'unusable' };
  if (live.perSheet === card.perSheet) return null;
  return { kind: 'capacity', from: card.perSheet, to: live.perSheet };
}

/**
 * 어긋남 안내 문구 — 무엇을 하면 풀리는지까지.
 * @param drift - 어긋남
 * @param name - 카드 이름
 */
export function omrCardDriftMessage(drift: OmrCardDrift, name: string): string {
  if (drift.kind === 'missing') return `'${name}' 카드가 관리자센터에서 없어졌어요 — 문제지를 고쳐 카드를 다시 골라 주세요.`;
  if (drift.kind === 'unusable') return `'${name}' 카드를 스캔에 쓸 수 없게 됐어요 — 문제지를 고쳐 다른 카드를 골라 주세요.`;
  return `'${name}' 카드의 칸 수가 바뀌었어요(${drift.from}칸 → ${drift.to}칸). 지금 인쇄하면 답안지 장 안내가 스캔과 어긋나요 — 문제지를 고쳐 카드를 다시 골라 주세요.`;
}

/**
 * 반영 대기 안내가 카드 어긋남보다 먼저인가(코덱스 98R). 카드가 지워지면 상태 RPC 가 받는 시험에 그 카드가 없다고 `pending`
 * ('다시 보내 주세요')으로 답하는데, 카드 읽기도 없어짐 · 못 씀 · 칸 수 바뀜을 확인했으면 다시 보내도 성적 시스템이
 * 거절한다 — 채점 전(`pending`)이면 카드 문제(문제지를 고쳐 카드를 다시 고르기)를 먼저 보인다. 채점 뒤(`frozen`)는 원장님께 알리는
 * 안내가 그대로 먼저다(고치기가 막혀 카드를 다시 고를 수 없다).
 * @param hold - 반영 대기 까닭(없으면 null)
 * @param drift - 카드 어긋남(없으면 null)
 */
export function holdOutranksDrift(hold: 'pending' | 'frozen' | null, drift: OmrCardDrift | null): boolean {
  if (!hold) return false;
  return hold === 'frozen' || drift === null;
}

/** 한 번 읽은 결과 — 어긋남과 같은 읽기의 PDF 주소(어긋났거나 못 읽었으면 null) */
export interface OmrCardRead {
  drift: OmrCardDrift | null;
  fileUrl: string | null;
  /** 기한 안에 확인을 못 끝냈다 — 열지 말고 '아직 확인하는 중' 으로 멈춘다(코덱스 18R) */
  busy?: true;
  /**
   * `read` 만 — 누를 때의 읽기가 주소를 받았다. 열기는 이 표시로 허락하고 주소는 열기 바로 앞의 가장 새 결과를 쓴다
   * (코덱스 45R — 허락을 '돌려준 주소' 로 하면 그 뒤 끝난 읽기가 가져온 새 주소를 못 열었다)
   */
  ownHadFileUrl?: true;
}

/**
 * 한 읽기의 어긋남과 주소(어긋났거나 없어졌으면 주소 없음).
 * @param card - 굳힌 카드
 * @param live - 그 읽기의 양식 상태
 */
export function omrCardReadOf(card: PaperOmrCard, live: OmrCardLive): OmrCardRead {
  const drift = omrCardDriftOf(card, live);
  return { drift, fileUrl: drift || live.missing ? null : live.fileUrl };
}

/**
 * 두 읽기가 행동(인쇄 · '카드 PDF')에 쓰는 값이 같은가 — 어긋남과 주소(코덱스 72R — 버린 읽기가 반영된 값과 다르면 어느 쪽이
 * 새것인지 모른다).
 * @param card - 굳힌 카드
 * @param a - 한 읽기
 * @param b - 다른 읽기
 */
export function sameOmrCardRead(card: PaperOmrCard, a: OmrCardLive, b: OmrCardLive): boolean {
  return JSON.stringify(omrCardReadOf(card, a)) === JSON.stringify(omrCardReadOf(card, b));
}
