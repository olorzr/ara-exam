'use client';

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { toast } from 'sonner';
import { OMR_CARD_BUSY_MESSAGE, settleNewerWithin, type ReadSettler } from '@/lib/problem-paper/omr-card-settle';

/** 번호 확인창 뒤 미뤄진 인쇄를 기다리는 사이 학생용·교사용·답지를 바꿨다 — 확인한 화면이 아니라 다시 누르게 한다(코덱스 54R) */
export const PRINT_MODE_CHANGED_MESSAGE = '인쇄할 화면을 바꿔서 인쇄를 멈췄어요. 인쇄를 다시 눌러 주세요.';

/**
 * 미뤄진 인쇄를 허락한 확인의 표 — 그 확인의 차례 · 창 복귀 표식 · 화면(코덱스 56R) · 문서 열쇠(문제지 id · 판, 74R) ·
 * 표를 받을 때 반영돼 있던 읽기마다의 차례(카드 읽기 · 반영 대기 물음, 101R). 통과하지 못한 확인이면 차례가 -1
 */
export interface PaperPrintTicket { gen: number; mark: number; mode: string; scope: string; reads?: readonly number[] }

/** 값 하나를 든 ref(React 19 의 `RefObject` 는 바꿀 수 있다 — 모양만 요구한다) */
interface Box<T> { current: T }

/** 미뤄진 인쇄가 그때의 값으로 보는 인쇄 지킴의 ref 들 */
export interface PaperPrintSoonRefs {
  /** 지금까지 시작한 확인의 차례 */
  checkGen: Box<number>;
  /** 지금 보기 화면(학생용·교사용·답지) */
  mode: Box<string>;
  /** 지금 문제지·교사용을 그리는가 */
  prints: Box<boolean>;
  /** 지금 보는 문서의 열쇠(문제지 id · 판) — 표를 받은 뒤 바뀌면 인쇄하지 않는다(코덱스 74R) */
  scope: Box<string>;
  /** 마지막으로 끝난 확인의 차례(통과 못 했으면 -1) · 시작 표식 · 화면 */
  passedGen: Box<number>;
  passedMark: Box<number>;
  passedMode: Box<string>;
}

/** 미뤄진 인쇄 한 벌 */
export interface PaperPrintSoon {
  printSoon: (pageBlocked?: () => boolean, ticket?: PaperPrintTicket) => void;
  printTicket: () => PaperPrintTicket;
}

/**
 * 번호 확인창 뒤의 미뤄진 인쇄(`usePaperOmrGuard` 에서 300줄 상한으로 뗐다). 다음 작업에서 가장 새 `stopsNow` 로 다시 보고
 * 통과하면 `window.print()` — React 효과 안에서 인쇄하면 `beforeprint` 의 `flushSync` 가 못 돌아 창 복귀 가림이 안 찍힌다(42R).
 *
 * 줄을 선 뒤 새 확인이 시작됐으면 인쇄하지 않는다(53R), 허락한 확인이 끝난 뒤 화면이 바뀌었으면 다시 누르게 한다(54·55R).
 * 차례·표식·화면은 **허락한 확인**의 것이다(`ticket`, 56R). `pageBlocked` 는 페이지의 다른 잠금을 그때의 값으로 본다(49R).
 * 표를 받은 뒤 다른 문제지·판으로 바뀌었으면(같은 화면에서 문서만 바뀐 경우) 말없이 인쇄하지 않는다(코덱스 74R).
 * ⚠️ 문제지·교사용이면 타이머 때 **확인 뒤 시작한 읽기**(다시 보낸 뒤 · 창 복귀의 상태 물음, 카드 읽기)가 아직 돌면 같은 기한
 * (8초) 안에서 끝날 때까지 기다린다(코덱스 68R — 받는 시험이 지워진 뒤 시작한 새로 고침이 `pending` 을 가져오기 전에
 * 캐시된 '깨끗' 으로 찍혔다). 기다리며 무엇이든 반영했거나 기한이면 찍지 않고 'OMR 카드를 아직 확인하는 중' — 다시 누르면 상태를
 * 다시 묻는 툴바 확인이 돈다(코덱스 100R). 표를 받은 뒤 **이미 끝난** 읽기도 같다 — 표에 실은 읽기 차례가 타이머 때 달라졌으면
 * 찍지 않는다(코덱스 101R). 돌지도 반영되지도 않았으면 예전처럼 그 작업 안에서 바로 찍는다.
 * @param refs - 인쇄 지킴의 ref 들(그때의 값으로 본다)
 * @param stopsNow - `window.print()` 바로 앞의 동기 확인(멈춰야 하면 true — 통과하면 그 인쇄를 창 복귀 가림에서 뺀다)
 * @param settlers - 기다릴 읽기(카드 읽기, OMR 문제지면 반영 대기 물음까지)
 * @returns `printSoon` · `printTicket`
 */
export function usePaperPrintSoon(
  refs: PaperPrintSoonRefs,
  stopsNow: (since?: number, gen?: number, viewMode?: string) => boolean,
  settlers: () => ReadSettler[],
): PaperPrintSoon {
  const stopsNowRef = useRef(stopsNow);
  const settlersRef = useRef(settlers);
  useEffect(() => { stopsNowRef.current = stopsNow; settlersRef.current = settlers; });
  const refsRef = useRef(refs);
  const printTimers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const alive = useRef(true);
  // 떼어질 때 **커밋 안에서** 내리고 타이머를 거둔다 — 효과 정리는 커밋 뒤라 그 사이 타이머·읽기 기다림이 끝나면 떠난 화면이
  // 인쇄했다(코덱스 75R)
  useLayoutEffect(() => {
    const timers = printTimers.current;
    alive.current = true;
    return () => { alive.current = false; for (const t of timers) clearTimeout(t); timers.clear(); };
  }, []);

  const printTicket = useCallback((): PaperPrintTicket => {
    const r = refsRef.current;
    const reads = settlersRef.current().map((s) => s.mark());
    return { gen: r.passedGen.current, mark: r.passedMark.current, mode: r.passedMode.current, scope: r.scope.current, reads };
  }, []);

  const printSoon = useCallback((pageBlocked?: () => boolean, ticket: PaperPrintTicket = printTicket()) => {
    const r = refsRef.current;
    /** 허락한 확인이 아직 마지막이고 화면도 그대로인가 — 화면이 바뀌었으면 알린다 */
    const stillOurs = (): boolean => {
      if (!alive.current || ticket.gen < 0 || r.checkGen.current !== ticket.gen || r.scope.current !== ticket.scope) return false;
      if (r.mode.current !== ticket.mode) { toast.error(PRINT_MODE_CHANGED_MESSAGE); return false; }
      return true;
    };
    const fire = () => {
      if (!stillOurs() || pageBlocked?.()) return;
      if (!stopsNowRef.current(ticket.mark, ticket.gen, ticket.mode)) window.print();
    };
    const timer = setTimeout(() => {
      printTimers.current.delete(timer);
      const list = r.prints.current ? settlersRef.current() : [];
      // 표를 받은 뒤 반영된 읽기가 있으면 찍지 않고 다시 누르게 한다 — 그 사이 다 끝난 읽기는 `pending` 으로 안 보이고, 상태를
      // 다시 묻는 마지막 확인은 툴바 확인만 한다(코덱스 101R: 창 복귀 물음이 지운 시험을 본 뒤 카드 읽기까지 끝나 옛 표로 찍혔다)
      if (list.some((s, i) => ticket.reads?.[i] !== undefined && s.mark() !== ticket.reads[i])) {
        if (stillOurs()) toast.error(OMR_CARD_BUSY_MESSAGE);
        return;
      }
      if (!list.some((s) => s.pending?.())) { fire(); return; }
      if (!stillOurs()) return;
      // 기다리며 무엇이든 반영했으면 찍지 않고 다시 누르게 한다 — 그 읽기가 '깨끗' 한 스냅샷을 잡은 뒤 받는 시험이 지워졌을 수 있고,
      // 상태를 다시 묻는 마지막 확인은 툴바 확인만 한다(코덱스 100R). 아무것도 안 돌았으면(false) 예전처럼 찍는다
      void settleNewerWithin(list).then((waited) => {
        if (waited === false) { fire(); return; }
        if (stillOurs() && r.prints.current) toast.error(OMR_CARD_BUSY_MESSAGE);
      });
    }, 0);
    printTimers.current.add(timer);
  }, [printTicket]);

  return { printSoon, printTicket };
}
