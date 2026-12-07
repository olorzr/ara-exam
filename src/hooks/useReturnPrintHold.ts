'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

/** 창 복귀 인쇄 가림 */
export interface ReturnPrintHold {
  /** 지금 인쇄를 '확인하는 중' 으로 가린다 */
  holding: boolean;
  /** 지금 인쇄를 '툴바의 인쇄 단추로' 안내로 가린다 — 확인 없이 찍으면 안 되는 문서(`needsTicket`)의 Cmd/Ctrl+P(코덱스 57R) */
  toolbarOnly: boolean;
  /** 지금까지 창으로 돌아온 횟수 — 툴바 인쇄가 제 확인을 **시작할 때** 잡아 둔다 */
  returnMark: () => number;
  /**
   * 바로 뒤의 `window.print()` 한 번을 가림에서 뺀다 — 툴바 인쇄가 제 확인을 마친 뒤 부른다(같은 작업 안에서만 산다).
   * `since`(확인을 시작할 때의 `returnMark`) 뒤에 창으로 돌아온 적이 있으면 빼지 않는다 — 그 확인이 기다리지 않은 창 복귀다(41R).
   * 그때도 '툴바를 거친 인쇄' 라는 표(`needsTicket` 의 답)는 준다 — 그 창 복귀 확인이 끝나 그려졌으면 가리지 않는다(58R)
   */
  exemptNextPrint: (since: number) => void;
}

/**
 * 창으로 돌아온 뒤 다시 확인하는 동안 Cmd/Ctrl+P 로 찍는 인쇄를 '확인하는 중' 으로 가린다(코덱스 39·40R).
 *
 * 열 때·반영 대기가 풀릴 때는 판 확인이 끝날 때까지 문서를 가리지만(`useInitialRevisionGate`), 한 번 연 뒤 창으로 돌아오면
 * 문서가 그대로 열려 있다. 그 사이 다른 탭이 판 B 를 저장 · 반영했으면, 판 감시가 B 를 알기 전에 Cmd/Ctrl+P 로 판 A 가 찍혔다.
 * 돌아올 때마다 문서를 가리면 창을 오갈 때마다 화면이 깜빡이므로, **인쇄하는 순간에만** 가린다: 돌아오면 `check` 를 돌리고
 * (기다리기 전체에 기한이 있다 — `revisionAfterReads`), 그 결과가 **화면에 그려지기 전에** `beforeprint` 가 오면 `flushSync` 로
 * 가림을 켜 그 인쇄에 안내가 찍히게 하고 `afterprint` 에 끈다. ⚠️ 확인이 끝난 순간이 아니라 그 뒤의 **커밋**에서 가림을
 * 푼다(40R — 확인이 '바뀜' 을 알아낸 뒤에도 옛 문서가 아직 그려져 있는 틈에 찍혔다). 같은 기본 우선순위의 갱신이라 확인이
 * 일으킨 상태(바뀜 · 반영 대기 · 어긋남)는 끝났다는 표시와 같은 렌더나 그 앞 렌더에 들어간다.
 * 툴바 인쇄는 제 확인(같은 창 복귀 읽기까지 기다린다)을 마친 뒤 `exemptNextPrint` 로 그 한 번을 뺀다(40R — 느린 창 복귀
 * 확인 때문에 이미 확인한 문서 대신 안내가 찍혔다). 단 그 확인을 **시작한 뒤** 창으로 돌아온 적이 있으면 빼지 않는다(41R —
 * 번호 확인창 뒤의 미뤄진 인쇄가, 두 번째 확인이 끝난 뒤 시작된 창 복귀 확인을 건너뛰었다). 면제는 다음 작업으로 넘어가면 사라진다(취소된 인쇄의 면제가 뒤의
 * Cmd/Ctrl+P 에 남지 않게 — `window.print()`·`beforeprint` 는 같은 작업 안에서 돈다).
 * `check` 는 같은 창 복귀 이벤트로 다른 훅이 시작한 읽기를 기다려야 하므로 다음 틱에 부른다(가림 대상은 바로 센다).
 * @param enabled - 지킬 문서가 있다(OMR 문제지)
 * @param check - 창 복귀 뒤의 판 확인 — 끝났다는 사실만 본다
 * @param stopsSync - 이미 알지만 아직 안 그려졌을 수 있는 멈춤(판 감시의 '바뀜') — 창 복귀와 상관없이 `beforeprint` 에서 본다
 *   (코덱스 44R — 1분 감시가 바뀜을 확인한 직후의 Cmd/Ctrl+P 가 커밋 전 옛 문서를 찍었다)
 * @param needsTicket - 툴바의 확인(면제)을 거치지 않은 인쇄는 늘 가릴 문서인가 — 카드를 고른 문제지·교사용(코덱스 57R —
 *   창을 떠나지 않은 채 관리자센터가 카드를 지우면 문제지 판도 그대로고 카드도 다시 읽지 않아, Cmd/Ctrl+P 가 없어진 카드의
 *   장 안내를 찍었다). '확인하는 중' 이 먼저다. 툴바 인쇄의 표는 면제와 따로 든다(58R — 확인하는 사이 창으로 돌아왔다 그 확인이
 *   끝났으면, 면제는 못 받아도 툴바를 거친 인쇄라 이 안내로 가리면 안 된다. 창 복귀 확인이 아직 돌면 '확인하는 중' 이다)
 * @returns 가림 상태와 면제 함수
 */
export function useReturnPrintHold(
  enabled: boolean,
  check: () => Promise<unknown>,
  stopsSync?: () => boolean,
  needsTicket?: () => boolean,
): ReturnPrintHold {
  const [printHold, setPrintHold] = useState<'checking' | 'toolbar' | null>(null);
  const [settled, setSettled] = useState(0);
  const checkRef = useRef(check);
  const stopsSyncRef = useRef(stopsSync);
  const needsTicketRef = useRef(needsTicket);
  const pendingRef = useRef(0);
  const committedRef = useRef(0);
  const exemptRef = useRef(false);
  const ticketRef = useRef(false);
  const returnsRef = useRef(0);
  useEffect(() => { checkRef.current = check; stopsSyncRef.current = stopsSync; needsTicketRef.current = needsTicket; });

  // 끝난 확인은 그 결과가 그려진 커밋에서야 센다(40R)
  useLayoutEffect(() => {
    pendingRef.current = Math.max(0, pendingRef.current - (settled - committedRef.current));
    committedRef.current = settled;
  }, [settled]);

  useEffect(() => {
    if (!enabled) return undefined;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    let live = true;
    const onReturn = () => {
      if (document.visibilityState !== 'visible') return;
      returnsRef.current += 1;
      pendingRef.current += 1;
      const timer = setTimeout(() => {
        timers.delete(timer);
        void checkRef.current().catch(() => null).finally(() => { if (live) setSettled((n) => n + 1); });
      }, 0);
      timers.add(timer);
    };
    const onBeforePrint = () => {
      const ticket = ticketRef.current;
      ticketRef.current = false;
      if (exemptRef.current) { exemptRef.current = false; return; }
      if (pendingRef.current > 0 || stopsSyncRef.current?.()) flushSync(() => setPrintHold('checking'));
      else if (!ticket && needsTicketRef.current?.()) flushSync(() => setPrintHold('toolbar'));
    };
    const onAfterPrint = () => setPrintHold(null);
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);
    return () => {
      live = false;
      pendingRef.current = 0;
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
      for (const timer of timers) clearTimeout(timer);
    };
  }, [enabled]);

  const returnMark = useCallback(() => returnsRef.current, []);
  const exemptNextPrint = useCallback((since: number) => {
    // 툴바를 거친 표는 창 복귀와 상관없이 준다 — 면제(창 복귀 확인 건너뛰기)와 따로 든다(58R). 끝난 확인이 없으면(-1) 주지 않는다
    if (since < 0) return;
    ticketRef.current = true;
    if (returnsRef.current === since) exemptRef.current = true;
    setTimeout(() => { exemptRef.current = false; ticketRef.current = false; }, 0);
  }, []);

  return {
    holding: enabled && printHold === 'checking', toolbarOnly: enabled && printHold === 'toolbar', returnMark, exemptNextPrint,
  };
}
