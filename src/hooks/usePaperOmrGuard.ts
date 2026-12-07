'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { PRINT_MODE_CHANGED_MESSAGE, usePaperPrintSoon } from '@/hooks/usePaperPrintSoon';
import { omrCardDriftMessage, useOmrCardLive, type OmrCardDrift } from '@/hooks/useOmrCardLive';
import {
  OMR_CARD_BUSY_MESSAGE, OMR_CARD_SETTLE_TIMEOUT_MS, askHoldAgain, finalAsk, pendingOf, revisionAfterReads, settleNewerWithin, untilAborted,
  type ReadSettler,
} from '@/lib/problem-paper/omr-card-settle';
import { usePaperSyncHold } from '@/hooks/usePaperSyncHold';
import { useInitialRevisionGate } from '@/hooks/useInitialRevisionGate';
import { useReturnPrintHold } from '@/hooks/useReturnPrintHold';
import type { PaperOmrCard } from '@/lib/problem-paper/omr-card-advice';
import { paperSyncHoldMessage } from '@/lib/problem-paper/paper-edit';
import { holdOutranksDrift } from '@/lib/problem-paper/omr-card-drift';
import type { PaperOmrGuard } from '@/hooks/paperOmrGuardTypes';
import { printSnapshotStop } from '@/lib/problem-paper/paper-card-snapshot';

// 300줄 상한으로 뗀 미뤄진 인쇄·돌려주는 모양 — 가져오는 쪽을 위해 다시 내보낸다
export { PRINT_MODE_CHANGED_MESSAGE, type PaperPrintTicket } from '@/hooks/usePaperPrintSoon';
export type { PaperOmrGuard } from '@/hooks/paperOmrGuardTypes';

/**
 * 문제지 보기 화면이 인쇄 직전에 **판과 OMR 카드를 함께** 확인하게 한다(코덱스 5·6R).
 * 차례: (답지면 판만) → 반영 대기 물음 → 카드 다시 읽기 → 판 확인(`revisionAfterReads` — 그 사이 시작한 카드 읽기·반영 대기
 * 물음까지 기다린다) → 카드 문제지면 상태를 마지막으로 한 번 더 물어 그 스냅샷(판·받는 시험·문제지 있음)으로 → 가장 새로 아는
 * 반영 대기·어긋남(코덱스 5·6·11·23~25·32·61·64R). 모드는 기다림마다 지금 값으로 다시 본다 — 답지는 카드를 읽지 않고 판만 본다(21R).
 * 판·상태를 못 물으면(`'unavailable'`) 인쇄는 막지 않는다(조회 실패로 인쇄를 영영 막지 않는다). `window.print()` 바로 앞에서
 * `stopsNow` 로 한 번 더 동기로 본다(7R). Cmd/Ctrl+P 는 이 길을 건너뛰므로 `blocked`·`checking`·`cardChecking` 이면 화면이 문서
 * 대신 인쇄되는 안내를 그린다(26~29R — OMR 문제지는 첫 카드 읽기·반영 대기 물음이 끝난 뒤 판을 한 번 확인한다). 자세한 까닭은
 * CLAUDE.md 0.9.110 Architecture Decision.
 * @param card - 문제지에 굳힌 카드(OMR 이 꺼졌거나 카드가 없으면 undefined)
 * @param printsProblems - 문제지·교사용을 그리는가
 * @param checkRevision - 판 확인(바뀌었으면 true, 확인하지 못했으면 'unavailable')
 * @param paperId - 문제지 id — 고치기 상태를 묻는다(툴바의 '수정' 입구도 같은 값을 쓴다)
 * @param omr - OMR 채점 문제지인가(반영 대기로 막는 것은 OMR 문제지뿐)
 * @param staleNow - 판 감시가 이미 '바뀜' 을 확인했는가(동기) — `stopsNow` 가 본다(코덱스 43R)
 * @param printMode - 지금 인쇄할 화면(학생용·교사용·답지) — 미뤄진 인쇄가 허락한 확인의 화면과 견준다. 학생용과 교사용은
 *   둘 다 문제를 찍어 `printsProblems` 로는 못 가른다(코덱스 55R). 안 주면 `printsProblems` 로 가른다
 * @param viewedRevision - 이 화면이 그린 문제지 판 — 마지막 상태 물음의 판과 견준다(코덱스 64R)
 * @param noteRevision - 상태 물음이 본 문제지 판(지워졌으면 `PAPER_REVISION_GONE`, 코덱스 78R)을 판 감시에 넘긴다(`usePaperRevisionWatch.noteRevision`) — 더 새 판이면 판 감시가
 *   바뀐 것으로 붙들어 모든 모드(답지 포함)의 화면·`beforeprint`·인쇄 확인이 멈춘다(코덱스 77R)
*/
export function usePaperOmrGuard(
  card: PaperOmrCard | undefined,
  printsProblems: boolean,
  checkRevision: () => Promise<boolean | 'unavailable'>,
  paperId?: string,
  omr = false,
  staleNow?: () => boolean,
  printMode?: string,
  viewedRevision?: string,
  noteRevision?: (revision: string) => void,
): PaperOmrGuard {
  const live = useOmrCardLive(card);
  const syncHold = usePaperSyncHold(paperId, omr, noteRevision);
  const printsRef = useRef(printsProblems);
  const nameRef = useRef(card?.name ?? '');
  const hasCardRef = useRef(!!card);
  const omrRef = useRef(omr);
  const mode = printMode ?? String(printsProblems);
  const modeRef = useRef(mode);
  // 화면(모드)이 바뀐 횟수 — 확인하는 사이 답지로 갔다 돌아온 것도 센다(코덱스 77R, 시작·끝 모드만 견주면 못 본다)
  const modeTurnsRef = useRef(0);
  const viewedRef = useRef(viewedRevision);
  const scopeRef = useRef(`${paperId ?? ''}:${viewedRevision ?? ''}`);
  // 커밋과 함께 적는다 — 미뤄진 인쇄의 타이머가 효과 전 옛 모드를 읽지 않게(코덱스 54R)
  useLayoutEffect(() => {
    printsRef.current = printsProblems;
    nameRef.current = card?.name ?? '';
    hasCardRef.current = !!card;
    omrRef.current = omr;
    if (modeRef.current !== mode) modeTurnsRef.current += 1;
    modeRef.current = mode;
    viewedRef.current = viewedRevision;
    scopeRef.current = `${paperId ?? ''}:${viewedRevision ?? ''}`;
  });
  // 답지로 바꾸는 커밋에서 끊는 신호 — 인쇄 직전 확인이 카드·상태 읽기를 기다리다 곧바로 판만 보게(코덱스 70R)
  const toKeyRef = useRef(new AbortController());
  useLayoutEffect(() => {
    if (!printsProblems) toKeyRef.current.abort();
    else if (toKeyRef.current.signal.aborted) toKeyRef.current = new AbortController();
  }, [printsProblems]);
  const { current: currentHold, check: askHold, settle: settleHold, mark: markHold, snapshot: holdSnapshot, missing } = syncHold;
  // 상태 물음도 답지로 바꾸는 커밋에서 기다림을 끊는다(코덱스 71R — 멈춘 물음이 답지를 8초 붙잡았다). 끊긴 뒤 문제지로 돌아와
  // 있으면 첫 물음은 '못 물음'(아는 값으로 카드 확인까지 이어 간다 — 34R), 판 확인 뒤 마지막 물음은 '확인하는 중'
  const checkHold = useCallback(async (onCut: 'unavailable' | 'busy') => {
    const got = await untilAborted(askHold(), toKeyRef.current.signal);
    return got === 'aborted' ? onCut : got;
  }, [askHold]);
  const { recheck, latestDrift, settle, mark, pending: livePending } = live;
  const pendingHold = syncHold.pending;

  /** 지금 아는 가장 새 어긋남으로 멈출지 — 멈추면 안내한다 */
  const stopsWith = useCallback((drift: OmrCardDrift | null): boolean => {
    if (!drift || !printsRef.current) return false;
    toast.error(omrCardDriftMessage(drift, nameRef.current));
    return true;
  }, []);

  /** 가장 새로 아는 반영 대기로 멈출지 — 문제지·교사용일 때만, 멈추면 안내한다 */
  const holdStops = useCallback((): boolean => {
    const hold = currentHold();
    if (!hold || !printsRef.current) return false;
    const drift = latestDrift();   // 채점 전이고 카드 문제가 확인됐으면 그 안내가 먼저(코덱스 98R — 다시 보내도 거절된다)
    toast.error(drift && !holdOutranksDrift(hold, drift) ? omrCardDriftMessage(drift, nameRef.current) : paperSyncHoldMessage(hold));
    return true;
  }, [currentHold, latestDrift]);

  /** 마지막 물음의 스냅샷(판 · 문제지 있음)으로 멈출지 — 문제지·교사용일 때만, 멈추면 안내한다(코덱스 64R) */
  const snapshotStops = useCallback((): boolean => {
    const why = printsRef.current ? printSnapshotStop(holdSnapshot(), missing(), viewedRef.current) : null;
    if (why) toast.error(why);
    return why !== null;
  }, [holdSnapshot, missing]);

  /** 판을 보는 사이 기다릴 읽기 — 카드 읽기, OMR 문제지면 반영 대기 물음까지(코덱스 31·32R) */
  const settlers = useCallback((): ReadSettler[] => (
    omrRef.current
      ? [{ settle, mark, pending: livePending }, { settle: settleHold, mark: markHold, pending: pendingHold }]
      : [{ settle, mark, pending: livePending }]
  ), [settle, mark, livePending, settleHold, markHold, pendingHold]);

  /** 판만 본다 — 확인하지 못했으면 막지 않는다(조회 실패로 인쇄를 영영 막지 않는다) */
  const revisionOnly = useCallback(async (): Promise<boolean> => (await checkRevision()) === true, [checkRevision]);
  /** 답지면 판만 본다 — 멈출지(true/false), 그 사이 문제지·교사용으로 돌아왔으면 null(카드 확인을 이어 간다). 답지일 때만 기다린다 */
  const keyOnly = useCallback(async (): Promise<boolean | null> => {
    if (printsRef.current) return null;
    if (await revisionOnly()) return true;
    return printsRef.current ? null : false;
  }, [revisionOnly]);

  // 판 감시가 이미 '바뀜' 을 확인했으면 화면이 아직 옛 문서를 그리고 있어도 멈춘다(43·44R — 감시 안내는 다음 커밋에 그려진다)
  const staleNowRef = useRef(staleNow);
  useEffect(() => { staleNowRef.current = staleNow; });
  const knownStale = useCallback(() => staleNowRef.current?.() === true, []);
  // Cmd/Ctrl+P 순간에 이미 아는 멈춤 — 판 바뀜, 그리고 문제지·교사용이면 반영 대기 · 카드 어긋남(45R — 결과는 도착했지만 아직
  // 안 그려진 틈에 옛 문서가 찍혔다). 안내 토스트는 띄우지 않는다(인쇄물에 안내가 찍힌다)
  // 툴바의 인쇄 직전 확인이 도는 동안(그 결과가 그려진 커밋까지)도 문제지·교사용 Cmd/Ctrl+P 를 가린다(코덱스 51R — 확인이
  // 다른 탭의 판 B 를 가져오기 전에 Cmd/Ctrl+P 로 판 A 가 찍혔다). 툴바 자신의 window.print() 는 `exemptNextPrint` 로 빠진다
  // 도는 확인은 차례로 든다(끝나도 그 결과가 그려진 커밋까지). 툴바 인쇄를 허락한 확인(`authorizedGenRef`)은 그 인쇄에서만 빼고 센다(코덱스
  // 59R — 같은 작업의 window.print() 가 커밋 전의 제 확인을 '도는 중' 으로 세어 안내만 찍었다). 더 새 확인 · 창 복귀 · 아는 멈춤은 센다
  const checksInFlight = useRef(new Set<number>());
  const checksFinished = useRef<number[]>([]);
  const authorizedGenRef = useRef(-1);
  const [checksSettled, setChecksSettled] = useState(0);
  useLayoutEffect(() => {
    for (const gen of checksFinished.current.splice(0)) checksInFlight.current.delete(gen);
  }, [checksSettled]);
  const checkRunning = useCallback(() => {
    for (const gen of checksInFlight.current) if (gen !== authorizedGenRef.current) return true;
    return false;
  }, []);
  const knownStops = useCallback(() => (
    knownStale() || (printsRef.current && (checkRunning() || currentHold() !== null || latestDrift() !== null))
  ), [knownStale, checkRunning, currentHold, latestDrift]);
  // 창 복귀 가림(아래) — 인쇄 직전 확인이 시작될 때의 창 복귀 횟수를 잡아 둔다(코덱스 41R). Cmd/Ctrl+P 순간에 이미 멈춤을
  // 알면 창 복귀가 없어도 그 인쇄를 가린다(44·45R)
  // 카드를 고른 문제지·교사용은 툴바 확인(면제)을 거치지 않은 인쇄를 늘 가린다(코덱스 57R — 창을 떠나지 않은 채 관리자센터가
  // 카드를 지우면 판도 그대로고 카드도 다시 읽지 않아 Cmd/Ctrl+P 가 없어진 카드의 장 안내를 찍었다). 툴바 인쇄는 카드를 다시 읽는다
  const needsTicket = useCallback(() => printsRef.current && hasCardRef.current, []);
  const returnHold = useReturnPrintHold(
    omr && !!paperId, () => revisionAfterReads(settlers(), checkRevision), knownStops, needsTicket,
  );
  const { exemptNextPrint, returnMark } = returnHold;
  // 마지막으로 **끝난** 확인이 시작될 때의 창 복귀 횟수 — 면제는 그 확인이 허락한 인쇄에만 준다(코덱스 41·52R)
  const passedMarkRef = useRef(-1);
  // 확인 차례 — 미뤄진 인쇄는 줄을 선 뒤 새 확인이 시작됐으면 인쇄하지 않는다(코덱스 53R, 그 확인이 제 인쇄를 정한다)
  const checkGenRef = useRef(0);
  // 마지막으로 끝난 확인이 어느 화면으로 끝났나 — 답지로 끝난 확인은 판만 봤고(코덱스 54R), 학생용으로 끝난 확인은
  // 교사용(정답이 든다)을 허락하지 않았다(55R). 미뤄진 인쇄가 화면과 함께 잡는다
  const passedModeRef = useRef(mode);
  // 마지막으로 끝난 확인의 차례 — 통과하지 못했으면 -1(그 확인이 허락한 인쇄는 없다, 코덱스 56R)
  const passedGenRef = useRef(-1);

  const runCheck = useCallback(async (): Promise<boolean> => {
    // 답지는 카드를 쓰지 않는다 — 카드 읽기가 멈춰도 답지 인쇄를 막지 않게 판만 본다(21R), 돌아오면 그때부터 카드도 본다
    if (!printsRef.current) { const key = await keyOnly(); if (key !== null) return key; }
    // 반영 대기면 카드·판을 볼 것도 없이 멈춘다(코덱스 23·25R). 못 물었으면 아는 값(조회 실패로 인쇄를 영영 막지 않는다).
    const first = omrRef.current ? await checkHold('unavailable') : null;
    // 묻는 사이 답지로 바꿨으면 반영 대기와 상관없이 판만 본다 — 답지로 카드를 읽으면 멈춘 요청이 답지 인쇄를 붙잡았다(30R)
    if (!printsRef.current) { const key = await keyOnly(); if (key !== null) return key; }
    // 먼저·늦게 시작한 물음이 다른 상태를 봤고 다시 물어도 못 가렸다 — 다시 누르게 한다(코덱스 70R)
    if (first === 'busy') { toast.error(OMR_CARD_BUSY_MESSAGE); return true; }
    // 물은 답이 아니라 **지금** 아는 값으로 정한다 — 답지로 갔다 오는 사이 다시 보내 풀렸으면 카드 확인까지 이어 간다(코덱스 34R)
    if (holdStops()) return true;
    // 카드를 먼저 읽고 판은 **그 뒤에**(인쇄 바로 앞) 본다 — 판을 먼저 보면 카드 읽기를 기다리는 사이 다른 탭이 카드를
    // 바꾸고 성적에 다시 보내도 옛 카드가 제 확인을 통과해 옛 장 안내가 찍혔다(코덱스 11R). 기한이면 '확인하는 중'(18R)
    // 카드를 읽는 사이 답지로 바꿨으면 판만(62R) — 멈춘 읽기도 기다리지 않는다(읽기는 제 기한까지 돌고 결과는 훅이 반영한다, 72R)
    const got = await untilAborted(recheck(), toKeyRef.current.signal);
    if (got === 'aborted' || (got !== 'busy' && !printsRef.current)) { const key = await keyOnly(); if (key !== null) return key; }
    const own = got === 'aborted' ? 'busy' : got;
    // 판 확인을 기다리는 사이 시작한·끝난 카드 읽기 · 반영 대기 물음(창 복귀)도 보고 판을 다시 본다(코덱스 16·18·32R)
    const gate = own === 'busy' ? 'busy' : await revisionAfterReads(settlers(), checkRevision, toKeyRef.current.signal);
    if (gate === 'busy') {
      // 기다리는 사이 답지로 바꿨으면 판만 보고 인쇄한다(21R) — 그 사이 다시 문제지·교사용으로 돌아왔으면 '확인하는 중' 그대로(22R)
      if (!printsRef.current && (await revisionOnly())) return true;
      if (!printsRef.current) return false;
      toast.error(OMR_CARD_BUSY_MESSAGE);
      return true;
    }
    if (gate === true) return true;
    // 카드 문제지는 판 확인 **뒤에** 상태를 마지막으로 묻는다 — 받는 시험 · 판을 한 스냅샷으로(61·64R), 묻기 전·뒤 답지면 판만(63·66R). 그 뒤
    // 시작한 더 새 물음(창 복귀·다시 보낸 뒤)이 돌면 기한(8초) 안에서 기다려 가장 새 값으로(67R). 못 물으면 아는 값, 알림은 한 번만(66R)
    // 기다리며 무엇이든 반영했으면 상태를 다시 묻는다 — 마지막 물음이 정말 마지막이 될 때까지(코덱스 99R, `askHoldAgain`)
    // 카드 차례는 물음 **앞에서** 잡는다 — 물음이 오는 사이 끝난 카드 읽기도 다시 묻게(코덱스 100R). 기한은 하나다
    const startedAt = Date.now();
    for (let round = 0; omrRef.current && hasCardRef.current; round += 1) {
      if (!printsRef.current) { const key = await keyOnly(); if (key !== null) return key; }
      const cardSince = mark();
      const asked = await finalAsk(() => checkHold('busy'), round, startedAt + OMR_CARD_SETTLE_TIMEOUT_MS); // 다시 묻기도 한 기한(101R)
      // 물음이 끝나자마자 모드를 본다 — 답지로 바꿨으면 더 새 물음을 기다리지 않는다(코덱스 68R, 멈춘 물음이 답지를 8초 붙잡았다)
      if (!printsRef.current) { const key = await keyOnly(); if (key !== null) return key; }
      // 70R · 꼭 다시 물어야 했던 물음을 못 물었으면 앞의 깨끗한 답으로 허락하지 않는다(코덱스 101R — 첫 물음은 예전처럼 막지 않는다)
      if (asked === 'busy' || asked === 'timeout' || (round > 0 && asked === 'unavailable')) { toast.error(OMR_CARD_BUSY_MESSAGE); return true; }
      // 상태 물음뿐 아니라 카드 읽기도 같은 기한 안에서(코덱스 69R), 답지로 바꾸는 커밋에서 기다림을 끊고 판만 본다(70R)
      const waited = await settleNewerWithin(settlers(), toKeyRef.current.signal, { since: [cardSince], until: startedAt + OMR_CARD_SETTLE_TIMEOUT_MS });
      if (!printsRef.current) { const key = await keyOnly(); if (key !== null) return key; }
      if (waited === 'timeout') { toast.error(OMR_CARD_BUSY_MESSAGE); return true; }
      if (holdStops() || ((asked !== 'unavailable' || waited) && snapshotStops())) return true;
      const next = askHoldAgain(waited, round, startedAt);
      if (next === 'busy') { toast.error(OMR_CARD_BUSY_MESSAGE); return true; }
      if (next === 'done') break;
    }
    // 기다리는 사이 다른 물음(창 복귀·다시 보낸 뒤)이 반영 대기를 알았을 수 있다 — 가장 새로 아는 값으로 한 번 더(코덱스 25R)
    if (holdStops()) return true;
    return stopsWith(latestDrift());
  }, [checkRevision, revisionOnly, keyOnly, checkHold, holdStops, snapshotStops, recheck, latestDrift, settlers, stopsWith, mark]);
  const check = useCallback(async (): Promise<boolean> => {
    const mark = returnMark();
    const gen = ++checkGenRef.current;
    const startTurns = modeTurnsRef.current;
    checksInFlight.current.add(gen);
    try {
      const ran = await runCheck();
      // 확인하는 사이 화면을 바꿨다가 문제지·교사용으로 끝났으면 그 화면은 확인을 시작한 화면이 아니다 — 다시 누르게 한다(코덱스
      // 73R — 학생용으로 누른 확인이 교사용(정답이 든다)을 허락했다. 77R — 답지로 갔다 같은 화면으로 돌아오면 답지가 끊은 기다림의
      // 옛 결과로 인쇄했다). 답지로 끝난 것은 판만 보고 인쇄하는 그대로(21·62R)
      const switched = !ran && printsRef.current && modeTurnsRef.current !== startTurns;
      if (switched) toast.error(PRINT_MODE_CHANGED_MESSAGE);
      const stop = ran || switched;
      passedMarkRef.current = mark;
      passedModeRef.current = modeRef.current;
      passedGenRef.current = stop ? -1 : gen;
      return stop;
    } finally {
      checksFinished.current.push(gen);
      setChecksSettled((n) => n + 1);
    }
  }, [runCheck, returnMark]);

  // 툴바 인쇄는 확인을 마쳤다 — 바로 뒤 window.print() 를 창 복귀 가림에서 뺀다(40R). 확인 시작 뒤 창으로 돌아왔으면 빼지 않는다(41R)
  // `since` — 이 인쇄를 허락한 확인의 시작 표식(미뤄진 인쇄는 줄을 설 때 잡는다 — 그 뒤 시작한 새 확인의 표식을 빌리지 않게, 52R).
  // `gen` — 그 확인의 차례. 바로 뒤 window.print() 의 beforeprint 는 이 확인을 '도는 중' 으로 세지 않는다(59R). 카드 문제지는 가장 새로 아는 상태 스냅샷(지워짐 · 판)도 본다(65R — 미뤄진 인쇄 사이에 끝난 물음)
  // `viewMode` — 그 확인이 끝난 화면. 즉시 인쇄 길도 미뤄진 인쇄처럼 허락한 확인의 차례·화면을 지금 것과 견준다(코덱스 82R — 답지로
  // 통과한 확인 뒤 학생용이 커밋되면 판만 본 확인으로 학생용이 찍혔다). 더 새 확인이 시작됐으면 그 확인이 제 인쇄를 정한다
  const stopsNow = useCallback((since: number = passedMarkRef.current, gen: number = passedGenRef.current, viewMode: string = passedModeRef.current) => {
    if (gen >= 0 && checkGenRef.current !== gen) return true;
    if (gen >= 0 && viewMode !== modeRef.current) { toast.error(PRINT_MODE_CHANGED_MESSAGE); return true; }
    if (knownStale() || holdStops() || stopsWith(latestDrift())) return true;
    if (omrRef.current && hasCardRef.current && snapshotStops()) return true;
    // 확인이 끝난 뒤의 마이크로태스크 틈에 시작한 읽기(다시 보낸 뒤 새로 고침 · 창 복귀)가 돌면 그 결과를 모른 채 찍지 않는다(코덱스 69R)
    if (printsRef.current && pendingOf(settlers())) { toast.error(OMR_CARD_BUSY_MESSAGE); return true; }
    exemptNextPrint(since);
    if (gen >= 0) {
      authorizedGenRef.current = gen;
      setTimeout(() => { if (authorizedGenRef.current === gen) authorizedGenRef.current = -1; }, 0);
    }
    return false;
  }, [holdStops, latestDrift, stopsWith, exemptNextPrint, knownStale, snapshotStops, settlers]);
  // 효과 밖(다음 작업)에서 가장 새 stopsNow 로 다시 보고 인쇄한다(42R) — 차례·화면·더 새 읽기 기다리기는 usePaperPrintSoon(68R)
  const { printSoon, printTicket } = usePaperPrintSoon({
    checkGen: checkGenRef, mode: modeRef, prints: printsRef, scope: scopeRef,
    passedGen: passedGenRef, passedMark: passedMarkRef, passedMode: passedModeRef,
  }, stopsNow, settlers);

  // 첫 판 확인도 인쇄 직전과 같은 차례다 — 판을 보는 사이 시작한 카드 읽기 · 반영 대기 물음(창 복귀)이 돌면 끝날 때까지
  // 기다리고 판을 다시 본다(코덱스 30·31R — 판이 먼저 '그대로' 로 끝나면 '없어짐'·다른 탭의 저장 B 를 가져올 읽기보다 먼저
  // 문서가 열렸다). 기한(`'busy'`)이면 연다 — 멈춘 읽기가 문서를 끝없이 가리지 않게
  const initialCheck = useCallback(() => revisionAfterReads(settlers(), checkRevision), [settlers, checkRevision]);
  // 반영 대기가 **풀릴 때마다** 같은 판 확인을 한 번 더 한다(코덱스 33R) — 반영 대기로 가려 둔 판 A 의 탭에서, 다른 탭이 판 B 를
  // 저장 · 반영한 뒤 창으로 돌아오면 반영 대기 물음이 먼저 '풀림' 을 가져와 판 감시가 B 를 알기 전에 A 가 Cmd/Ctrl+P 로 찍혔다.
  // 풀림을 본 렌더에서 열쇠가 바뀌어 곧바로 가리고, 그 뒤 시작한 판 확인이 끝나면 연다
  const [seenHold, setSeenHold] = useState(syncHold.hold);
  const [clearRound, setClearRound] = useState(0);
  if (syncHold.hold !== seenHold) {
    setSeenHold(syncHold.hold);
    if (seenHold !== null && syncHold.hold === null) setClearRound((n) => n + 1);
  }
  const revisionChecking = useInitialRevisionGate(
    omr && paperId ? `${paperId}:${card?.id ?? ''}:${clearRound}` : null, !syncHold.checking && !live.checking, initialCheck,
  );
  const checking = syncHold.checking || revisionChecking || returnHold.holding;
  return {
    live,
    blocked: printsProblems && (live.drift !== null || live.checking || syncHold.hold !== null || checking || returnHold.toolbarOnly),
    hold: syncHold.hold, checking, cardChecking: live.checking, toolbarOnly: returnHold.toolbarOnly, holdLink: syncHold, check, stopsNow, printSoon, printTicket,
  };
}
