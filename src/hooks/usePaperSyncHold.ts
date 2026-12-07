'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  fetchPaperEditStates, paperSyncHoldOf, type PaperEditState, type PaperSyncHold,
} from '@/lib/problem-paper/paper-edit';
import { onPaperSyncSettled } from '@/lib/problem-paper/grade-sync-wait';
import { PAPER_REVISION_GONE } from '@/hooks/usePaperRevisionWatch';

/** 고치기 상태를 묻는 기한 — 넘기면 요청을 끊고 '확인 못 함'(코덱스 24R — 멈춘 조회가 인쇄·'카드 PDF' 를 끝없이 묶었다) */
export const PAPER_SYNC_HOLD_CHECK_TIMEOUT_MS = 8_000;

/** 보기 화면이 든 문제지 하나의 고치기 상태 — 툴바('수정' 입구·반영 대기 경고·'카드 PDF')와 인쇄 지킴이 같은 값을 쓴다 */
export interface PaperSyncHoldLink {
  /** 마지막으로 반영한 상태(없는 문제지·아직 못 읽음이면 undefined) */
  state: PaperEditState | undefined;
  /** 가장 새로 끝난 물음이 실패했다(그때 `state` 는 마지막으로 알던 값) */
  failed: boolean;
  /** OMR 문제지인데 아직 한 번도 답(성공·실패·기한)을 못 받았다 — 그동안 문제지·교사용을 그리지 않는다(코덱스 26R) */
  checking: boolean;
  /** 반영 대기(그린 값, OMR 문제지만) */
  hold: PaperSyncHold | null;
  /** 가장 새로 아는 반영 대기 — 동기(기다린 뒤 인쇄·열기 바로 앞에서 본다) */
  current: () => PaperSyncHold | null;
  /** 가장 새로 반영한 물음이 받는 시험을 못 물었다(`cardUnverified`) — '카드 PDF' 만 거절한다(코덱스 61R), 동기 */
  unverified: () => boolean;
  /** 가장 새로 반영한 물음의 상태 그대로(카드 PDF 주소·판 포함, 코덱스 63R) — 동기 */
  snapshot: () => PaperEditState | undefined;
  /**
   * 가장 새로 반영한 물음에 이 문제지가 없었다 — 지워졌다(코덱스 64R). 상태 RPC 는 없는 문제지를 빼고 돌려줘, 빈 상태를
   * '반영 대기 없음' 으로 읽으면 지워진 문제지의 옛 카드 PDF 를 열었다. 동기
   */
  missing: () => boolean;
  /**
   * 지금 다시 묻는다 — 기한(8초)·실패면 'unavailable'. 더 늦게 시작한 물음에 밀려 버린 답이 반영된 값(반영 대기 · 지워짐 ·
   * 받는 시험 확인 · 카드 주소 · 판)과 다르면 한 번 더 묻고, 그것도 밀려 다르면 'busy'(코덱스 70R — 먼저 시작해 늦게 DB 에 닿은
   * 물음이 받는 시험이 지워진 것을 봤는데 버리고 캐시된 '깨끗' 으로 인쇄·열기를 허락했다)
   */
  check: () => Promise<PaperSyncHold | null | 'unavailable' | 'busy'>;
  /** 다시 묻되 기다리지 않는다(학원 성적에 다시 보낸 뒤) */
  refresh: () => void;
  /** 지금 반영된 가장 새 물음의 차례 — `settle` 에 넘긴다 */
  mark: () => number;
  /**
   * 지금 돌고 있는 물음(창 복귀 등)이 끝날 때까지 기다린다(코덱스 31R). 물음마다 8초 기한이 있지만 새 물음이 이어 들어오면
   * 끝나지 않을 수 있다 — 부르는 쪽(`revisionAfterReads`)이 기다리기 전체에 기한을 걸고, 끝나면 `signal` 을 끊어 이 고리도
   * 멈춘다(코덱스 34·35R — 끊긴 뒤에는 false).
   * @returns 기다린 물음이 있었거나 `since` 뒤에 더 새 물음이 반영됐으면 true
   */
  settle: (since?: number, signal?: AbortSignal) => Promise<boolean>;
  /** 반영된 가장 새 물음보다 늦게 시작한 물음이 도는가(동기, 코덱스 68R — 미뤄진 인쇄가 본다) */
  pending?: () => boolean;
}

/** 한 문제지의 물음 차례 — 문제지가 바뀌면 새로 만든다(옛 문제지의 늦은 답을 버린다, 코덱스 27R) */
interface Scope {
  id: string | undefined;
  started: number;
  applied: number;
  /** 돌고 있는 물음(시작 차례와 끝남) */
  inflight: Set<{ seq: number; done: Promise<unknown> }>;
  /**
   * 풀리지 않은 어긋남 — 버린 답이 반영된 값과 달랐을 때의 마지막 시작 차례(코덱스 71R). 그때까지 시작한 물음은 어느 것이든
   * 옛 DB 를 봤을 수 있어, **그보다 늦게 시작한** 물음이 반영돼야 풀린다(없으면 null)
   */
  conflictAt: number | null;
}

const newScope = (id: string | undefined): Scope => ({ id, started: 0, applied: 0, inflight: new Set(), conflictAt: null });

/** 물음 하나의 답 — 반영했거나 버렸고 반영된 값과 같으면 'ok', 버렸는데 반영된 값과 다르면 'conflict'(코덱스 70R) */
type AskOutcome = 'ok' | 'unavailable' | 'conflict';

/**
 * 인쇄·'카드 PDF' 가 보는 칸만 이은 열쇠 — 버린 답이 반영된 값과 다른지 견준다(코덱스 70R). 반영 대기 · 지워짐 · 받는 시험
 * 확인 여부 · 카드 PDF 주소 · 판
 */
function actionKey(state: PaperEditState | undefined, missing: boolean, omr: boolean): string {
  if (missing) return 'missing';
  const hold = omr ? paperSyncHoldOf(state) : null;
  return JSON.stringify([hold, omr && state?.cardUnverified === true, state?.cardFileUrl ?? null, state?.cardRevision ?? null]);
}

interface Snapshot {
  id: string;
  state: PaperEditState | undefined;
  failed: boolean;
}

/**
 * 보기 화면의 문제지 하나에 대해 고치기 상태(sql/122 `problem_paper_edit_states`)를 **한 곳에서 차례대로** 묻는다.
 *
 * OMR 문제지에 '정답표 반영 대기' 가 남았으면 보기 화면이 문제지·교사용 인쇄와 '카드 PDF' 를 멈춘다. 막는 기준은 **반영 대기
 * 하나**다(코덱스 25R) — 채점은 이 화면과 상관없이 언제든 시작돼 '채점됨' 으로 막으면 확인 사이의 경쟁이 라운드마다 나왔다.
 * 반영 대기는 고칠 때만 생기고 그때 문제지 판이 바뀐다(판 감시가 덮는다). 채점 여부는 안내 글만 가른다(`paperSyncHoldMessage`).
 *
 * ⚠️ **모든 물음에 시작 차례를 붙여 더 늦게 시작한 물음의 결과만 반영한다**(코덱스 26R). 예전에는 툴바 경고와 인쇄 지킴이
 * 따로 물어 서로 알렸는데, 다시 보낸 뒤의 '반영됨' 이 먼저 오고 그 전에 시작한 인쇄 확인의 '반영 대기' 가 늦게 와 잠금이
 * 되살아났다(다시 보내도 판은 그대로라 판 감시가 못 고친다). 그래서 툴바도 이 값을 그린다. 창으로 돌아오면 다시 묻는다
 * (다른 탭에서 다시 보낸 것으로도 풀리게). 붙들지 않는다 — 반영되면 풀린다.
 * 실패는 값을 지우지 않는다(마지막으로 알던 경고를 지킨다 — 코덱스 2R). 처음 물음이 끝날 때까지는 `checking` 이다(기한 8초
 * 안에 끝난다 — 못 읽으면 막지 않는다).
 * ⚠️ 차례는 **문제지마다** 센다(`Scope`, 코덱스 27R) — 한 줄로 세면 A 를 묻는 사이 B 로 옮겨 B 의 첫 물음이 실패한 뒤
 * A 의 늦은 답이 B 의 결과를 덮어 B 가 '처음 묻는 중' 에 묶였다. 지금 문제지가 아닌 물음의 답은 성공·실패 모두 버린다.
 * @param paperId - 문제지 id(없으면 아무것도 묻지 않는다)
 * @param omr - OMR 채점 문제지인가(아니면 반영 대기·`checking` 이 늘 없다)
 * @param onRevision - 물음이 본 문제지 판(`paperRevision`, 옛 RPC 면 `cardRevision`)을 알린다 — 반영되든 밀려 버려지든 이 문제지의
 *   성공한 답이면(코덱스 77R — 판은 오르기만 하므로 버린 답이 본 더 새 판도 화면이 옛것이라는 증거다. 판 감시의 `noteRevision` 이
 *   받는다). 답에 이 문제지가 없으면(지워짐) `PAPER_REVISION_GONE` 을 알린다(코덱스 78R)
 * @returns 고치기 상태 묶음
 */
export function usePaperSyncHold(paperId?: string, omr = true, onRevision?: (revision: string) => void): PaperSyncHoldLink {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const onRevisionRef = useRef(onRevision);
  useLayoutEffect(() => { onRevisionRef.current = onRevision; });
  const scopeRef = useRef<Scope>(newScope(undefined));
  const holdRef = useRef<PaperSyncHold | null>(null);
  const unverifiedRef = useRef(false);
  const snapshotRef = useRef<PaperEditState | undefined>(undefined);
  const missingRef = useRef(false);
  const mine = snap !== null && snap.id === paperId ? snap : null;
  const hold = omr && mine ? paperSyncHoldOf(mine.state) : null;
  useEffect(() => { holdRef.current = hold; }, [hold]);

  /** 한 번 묻는다 — 그 문제지의 차례(`scope`)로 세고, 더 늦게 시작한 물음이 반영되지 않았을 때만 반영한다 */
  const ask = useCallback(async (scope: Scope, paperId: string, seq: number): Promise<AskOutcome> => {
    /** 아직 이 화면의 문제지이고, 더 늦게 시작한 물음이 반영되지 않았다 */
    const applies = () => scopeRef.current === scope && seq > scope.applied;
    const failed = () => {
      if (!applies()) return;
      setSnap((prev) => ({ id: paperId, state: prev?.id === paperId ? prev.state : undefined, failed: true }));
    };
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<'timeout'>((resolve) => { timer = setTimeout(() => resolve('timeout'), PAPER_SYNC_HOLD_CHECK_TIMEOUT_MS); });
    try {
      // 기다림 자체를 기한으로 끝낸다 — 신호만으로는 요청 전 세션 읽기에서 멈춘 경우를 못 끊는다(0.9.105 와 같은 판단)
      const got = await Promise.race([fetchPaperEditStates([paperId], controller.signal), deadline]);
      if (got === 'timeout') {
        controller.abort();
        failed();
        return 'unavailable';
      }
      const state = got.get(paperId);
      if (scopeRef.current === scope) {
        // 반영 대기여도 실리는 문제지 판을 알리고(코덱스 78R — `cardRevision` 은 반영 대기면 null 이라 새 판 B 를 못 알렸다),
        // 이 문제지가 빠졌으면 지워진 것이다 — 'gone'(78R — 판 감시가 바뀜으로 붙들어 Cmd/Ctrl+P 의 답지도 막는다)
        const seen = got.has(paperId) ? (state?.paperRevision ?? state?.cardRevision) : PAPER_REVISION_GONE;
        if (seen) onRevisionRef.current?.(seen);
      }
      if (!applies()) {
        // 더 늦게 **시작한** 물음이 먼저 반영됐다 — 그러나 DB 가 본 차례는 시작 차례와 다를 수 있다(앞 요청이 줄에 서 있다 늦게
        // 닿으면 더 새 상태를 본다, 코덱스 70R). 툴바 그림은 시작 차례 그대로 두고, 인쇄·'카드 PDF' 가 보는 칸이 반영된 값과
        // 다르면 '어긋남' 으로 알려 부르는 쪽(`check`)이 새로 묻게 한다
        const same = scopeRef.current !== scope
          || actionKey(state, !got.has(paperId), omr) === actionKey(snapshotRef.current, missingRef.current, omr);
        if (same) return 'ok';
        // 어느 물음에서 났든(창 복귀 둘이 겹쳐도) 문제지에 남긴다 — 뒤에 반영된 '깨끗' 이 이것을 덮지 못하게(코덱스 71R)
        scope.conflictAt = scope.started;
        return 'conflict';
      }
      scope.applied = seq;
      if (scope.conflictAt !== null && seq > scope.conflictAt) scope.conflictAt = null;
      holdRef.current = omr ? paperSyncHoldOf(state) : null;
      unverifiedRef.current = omr && state?.cardUnverified === true;
      snapshotRef.current = state;
      missingRef.current = !got.has(paperId);
      setSnap({ id: paperId, state, failed: false });
      return 'ok';
    } catch {
      failed();
      return 'unavailable';
    } finally {
      clearTimeout(timer);
    }
  }, [omr]);

  // 물음을 돌고 있는 목록에 올렸다 내린다 — 열 때의 판 확인이 창 복귀 물음까지 기다리게(`settle`)
  const read = useCallback((): Promise<AskOutcome> => {
    if (!paperId) return Promise.resolve('ok');
    const scope = scopeRef.current;
    // 옛 문제지의 함수가 늦게 불렸다 — 지금 문제지의 차례를 건드리지 않는다
    if (scope.id !== paperId) return Promise.resolve('unavailable');
    const seq = ++scope.started;
    const asked = ask(scope, paperId, seq);
    const entry = { seq, done: asked };
    scope.inflight.add(entry);
    void asked.finally(() => scope.inflight.delete(entry));
    return asked;
  }, [paperId, ask]);
  // 바탕 물음(창 복귀 · 다시 보낸 뒤)이 어긋남을 만나면 한 번 새로 묻는다 — 인쇄·'카드 PDF' 를 누르기 전에 풀리게(코덱스 71R)
  const readSettling = useCallback(async () => { if ((await read()) === 'conflict') await read(); }, [read]);

  // 문제지가 바뀌면 차례·캐시를 **커밋 안에서** 새로 둔다(코덱스 97R) — 수동 효과면 B 가 커밋된 뒤 효과가 돌기 전에 끝난 A 의
  // 늦은 답이 아직 A 차례로 보여, B 를 이미 든 판 감시에 A 의 '지워짐' 을 알려 B 를 바뀐 것으로 붙들었다
  useLayoutEffect(() => {
    if (!paperId || scopeRef.current.id === paperId) return;
    scopeRef.current = newScope(paperId);
    unverifiedRef.current = false;
    snapshotRef.current = undefined;
    missingRef.current = false;
  }, [paperId]);

  useEffect(() => {
    if (!paperId) return undefined;
    void readSettling();
    const again = () => { if (document.visibilityState === 'visible') void readSettling(); };
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    return () => {
      window.removeEventListener('focus', again);
      document.removeEventListener('visibilitychange', again);
    };
  }, [paperId, readSettling]);

  // 이 문제지의 성적 등록이 끝났다(기한 뒤에 · 다른 화면에서 보낸 것도) — 다시 묻는다(코덱스 38·39R)
  useEffect(() => {
    if (!paperId) return undefined;
    return onPaperSyncSettled((id) => { if (id === paperId) void readSettling(); });
  }, [paperId, readSettling]);

  const current = useCallback(() => holdRef.current, []);
  const unverified = useCallback(() => unverifiedRef.current, []);
  const snapshot = useCallback(() => snapshotRef.current, []);
  const missing = useCallback(() => missingRef.current, []);
  const unresolved = useCallback(() => scopeRef.current.conflictAt !== null, []);
  const check = useCallback(async (): Promise<PaperSyncHold | null | 'unavailable' | 'busy'> => {
    if (!paperId) return null;
    const first = await read();
    if (!unresolved()) return first === 'unavailable' ? 'unavailable' : holdRef.current;
    // 버린 답이 반영된 값과 달랐다(이 물음이든 앞선 바탕 물음이든) — 새로 묻는다(코덱스 70R). 새 물음이 반영되지 않았거나
    // 실패하면 어느 쪽이 새것인지 모른다 — 'busy' 로 멈추고 다시 누르게 한다(71R — 실패를 '못 물음' 으로 넘기면 캐시된
    // '깨끗' 으로 인쇄했다. 어긋남 없는 실패만 예전처럼 막지 않는다)
    const again = await read();
    return again === 'ok' && !unresolved() ? holdRef.current : 'busy';
  }, [paperId, read, unresolved]);
  const refresh = useCallback(() => { void readSettling(); }, [readSettling]);
  const mark = useCallback(() => scopeRef.current.applied, []);
  // 돌고 있는 물음은 **전부** 기다린다 — 하나가 끝날 때마다 다시 고른다. 먼저 시작한 물음도 늦게 DB 에 닿아 더 새 상태(받는 시험이
  // 지워짐)를 볼 수 있어, 반영되지 않아도 다르면 어긋남으로 남는다(코덱스 72R — 33R 에 '더 새 물음이 반영되면 빠진다' 로 좁혔더니
  // 그 물음이 오기 전에 열었다). 멈춘 물음은 제 기한(8초)에 끝나고 부르는 쪽 기한도 하나다(34R).
  // 풀리지 않은 어긋남도 '도는 중' 으로 센다 — 탭 옮기기·window.print() 바로 앞의 동기 확인이 멈추게(코덱스 71R)
  const pending = useCallback(() => unresolved() || scopeRef.current.inflight.size > 0, [unresolved]);
  const settle = useCallback(async (since?: number, signal?: AbortSignal): Promise<boolean> => {
    const scope = scopeRef.current;
    const stopped = signal
      ? new Promise<void>((resolve) => { signal.addEventListener('abort', () => resolve(), { once: true }); })
      : null;
    let waited = false;
    for (;;) {
      if (signal?.aborted) return false;
      const pending = [...scope.inflight].map((f) => f.done);
      if (pending.length === 0) return waited || (since !== undefined && scope.applied > since);
      waited = true;
      await Promise.race(stopped ? [...pending, stopped] : pending);
    }
  }, []);

  const checking = omr && !!paperId && mine === null;
  return useMemo(() => ({
    state: mine?.state, failed: mine?.failed ?? false, checking, hold, current, unverified, snapshot, missing, check, refresh, mark, settle, pending,
  }), [mine, checking, hold, current, unverified, snapshot, missing, check, refresh, mark, settle, pending]);
}
