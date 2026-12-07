'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchOmrCardLive, type OmrCardLive } from '@/lib/problem-paper/omr-cards';
import type { PaperOmrCard } from '@/lib/problem-paper/omr-card-advice';
import {
  omrCardDriftOf, omrCardReadOf as readOf, sameOmrCardRead, type OmrCardDrift, type OmrCardRead,
} from '@/lib/problem-paper/omr-card-drift';
import { makeOmrCardDeadline as makeDeadline, type OmrCardDeadline as Deadline } from '@/lib/problem-paper/omr-card-settle';

export { omrCardDriftMessage, omrCardDriftOf, type OmrCardDrift, type OmrCardRead } from '@/lib/problem-paper/omr-card-drift';
export { OMR_CARD_BUSY_MESSAGE, OMR_CARD_SETTLE_TIMEOUT_MS, revisionAfterCardReads } from '@/lib/problem-paper/omr-card-settle';

/** 보기 화면이 쓰는 카드 확인 */
export interface OmrCardLiveState {
  /** 마지막으로 읽은 어긋남(카드가 없거나 아직 못 읽었으면 null) */
  drift: OmrCardDrift | null;
  /** 지금 다시 읽어 어긋남을 돌려준다(인쇄 직전). 이번에 못 읽으면 가장 새로 읽은 결과로 — 그것도 없으면 null, 기한을 넘기면 'busy' */
  recheck: () => Promise<OmrCardDrift | null | 'busy'>;
  /** 지금 다시 읽어 어긋남과 PDF 주소를 함께 돌려준다('카드 PDF' 열기). 이번에 못 읽으면 둘 다 null */
  read: () => Promise<OmrCardRead>;
  /** 지금 카드에 대해 끝난 읽기 중 가장 새 결과의 어긋남(동기 — 인쇄 바로 앞에서 본다) */
  latestDrift: () => OmrCardDrift | null;
  /** 같은 가장 새 결과의 어긋남과 PDF 주소(동기 — '카드 PDF' 열기 바로 앞, 코덱스 13R). 끝난 읽기가 없으면 null */
  latestRead: () => OmrCardRead | null;
  /**
   * 결과를 아직 바꿀 수 있는 읽기를 (기다리는 사이 시작한 것까지) 다 기다린다 — 기다린 것이 있었거나 `since`(`mark`) 뒤에
   * 더 새 결과가 끝났으면 true, 기한을 넘기면 'timeout'(코덱스 16·17·18R). `signal` 이 끊기면 곧바로 'timeout'(읽기는 돈다, 69R)
   */
  settle: (since?: number, signal?: AbortSignal) => Promise<boolean | 'timeout'>;
  /** 지금 카드의 끝난 가장 새 결과의 차례 번호(없으면 0) — 판 확인 앞에 잡아 그 사이 끝난 읽기를 알아챈다(코덱스 18R) */
  mark: () => number;
  /** 결과를 아직 바꿀 수 있는 읽기가 도는가(동기, 코덱스 68R — 미뤄진 인쇄가 본다) */
  pending?: () => boolean;
  /**
   * 카드가 있는데 지금 카드의 첫 읽기가 아직 안 끝났다(기한 `OMR_CARD_SETTLE_TIMEOUT_MS` 까지) — 그동안 문제지·교사용 대신
   * '카드를 확인하는 중' 안내를 그린다(코덱스 27R — 그 사이 Cmd/Ctrl+P 로 없어진 카드의 장 안내가 찍혔다). 못 읽거나 기한이면 푼다
   */
  checking: boolean;
}

const NONE: OmrCardRead = { drift: null, fileUrl: null };
const BUSY: OmrCardRead = { drift: null, fileUrl: null, busy: true };

/** 읽기 하나를 기한(`OMR_CARD_SETTLE_TIMEOUT_MS`) 안에 끝낸다 — 넘기면 요청을 끊고 null(못 읽음, 코덱스 49R) */
async function settleOwnRead(read: (signal: AbortSignal) => Promise<OmrCardLive | null>): Promise<OmrCardLive | null> {
  const deadline = makeDeadline();
  const stop = new AbortController();
  try {
    const got = await Promise.race([read(stop.signal).catch(() => null), deadline.promise]);
    if (got === 'timeout') stop.abort();
    return got === 'timeout' ? null : got;
  } finally {
    deadline.clear();
  }
}

/** 가장 새로 **시작한** 읽기 중 끝난 것 — 늦게 도착한 옛 응답이 새 결과를 덮지 않게(코덱스 6R) */
interface Latest {
  id: string;
  seq: number;
  live: OmrCardLive;
}

/**
 * 보기 화면에서 문제지의 OMR 카드가 아직 그대로인지 본다(코덱스 4·5·6R).
 *
 * 관리자센터에서 같은 양식 id 를 다시 보정해 칸 수가 바뀌면, 문제지는 굳힌 칸 수로 '61번부터 둘째 장' 을 인쇄하는데
 * 스캐너는 새 칸 수로 읽는다. 성적 등록은 보내기 전에 막지만(409 `omr_card_changed`·`omr_card_unusable`) 등록 없이
 * 바로 인쇄하는 길이 남는다. 그래서 열 때 한 번 읽고, **인쇄 직전**(`recheck` — `usePaperOmrGuard` 가 인쇄 확인에 잇는다)과
 * **'카드 PDF' 를 열 때**(`read` — 칸 수와 주소를 한 번에) 다시 읽는다.
 * ⚠️ 읽기마다 차례 번호를 붙여 **나중에 시작한 읽기의 결과만** 남긴다 — 인쇄 확인의 옛 응답(60칸)이 그 뒤 'PDF' 읽기의
 * 새 응답(61칸)보다 늦게 오면 경고를 지우고 인쇄를 통과시킨다(코덱스 6R). 인쇄 확인은 자기 응답이 아니라 끝난 것 중
 * 가장 새 결과로 판단하고, 자기 뒤에 시작한 읽기가 돌고 있으면 그것까지 기다린다. 결과는 **지금 카드의 읽기만** 남기고,
 * `latestDrift` 로 인쇄 바로 앞에서 동기로 다시 본다(코덱스 7R). 못 읽으면 막지 않는다(조회 실패로 인쇄를 영영 막지 않는다 — 이미 아는 어긋남은 남는다).
 * @param card - 문제지에 굳힌 카드(없으면 읽지 않는다)
 */
export function useOmrCardLive(card: PaperOmrCard | undefined): OmrCardLiveState {
  const [result, setResult] = useState<{ id: string; live: OmrCardLive } | null>(null);
  /** 첫 읽기(성공·실패·기한)가 끝난 카드 id — 지금 카드와 다르면 아직 확인하는 중 */
  const [settledId, setSettledId] = useState<string | null>(null);
  const cardRef = useRef(card);
  useEffect(() => { cardRef.current = card; });
  const seqRef = useRef(0);
  const latestRef = useRef<Latest | null>(null);
  /** 돌고 있는 읽기 전부(차례 번호 → 카드 · 끝남) — 마지막 하나만 들면 그 사이 읽기를 못 기다린다(코덱스 15R) */
  const inflightRef = useRef(new Set<{ seq: number; cardId: string }>());
  /** 읽기 하나가 끝날 때마다 깨울 기다리는 쪽 — 깨면 무엇을 더 기다릴지 다시 고른다(코덱스 18R) */
  const wakersRef = useRef(new Set<() => void>());
  /**
   * 버린 읽기가 반영된 결과와 어긋남·주소가 달랐다 — 그때까지 시작한 읽기 차례(코덱스 72R). 시작 차례와 DB 가 본 차례는 다를 수
   * 있어(앞 요청이 늦게 닿으면 더 새 파일을 본다) 어느 쪽이 새것인지 모른다. 그보다 늦게 시작한 읽기가 반영돼야 풀린다
   */
  const conflictRef = useRef<{ cardId: string; seq: number } | null>(null);
  const id = card?.id;

  /**
   * 읽고, **지금 카드의** 읽기이고 더 새로 시작한 결과가 아직 없을 때만 차례 기록에 남긴다(코덱스 7R — 카드가 바뀐 뒤
   * 늦게 온 옛 카드 응답이 새 카드 결과를 덮었다). 화면 상태는 부르는 쪽이 `fresh` 로 바꾼다
   * (효과 안에서 setState 를 동기로 부르지 않게 — 효과는 `.then` 에서만 바꾼다).
   */
  const fetchOrdered = useCallback(async (cardId: string) => {
    const seq = ++seqRef.current;
    const entry = { seq, cardId };
    inflightRef.current.add(entry);
    // 읽기마다 제 기한을 건다 — 멈춘 읽기가 기다릴 목록에 남으면 뒤의 인쇄마다 그것을 기다려 'busy' 로 멈췄다(코덱스 28R).
    // 기한을 넘기면 실패(null)로 끝낸다 — 마지막으로 확인한 결과는 그대로 남는다
    const own = await settleOwnRead((signal) => fetchOmrCardLive(cardId, signal));
    inflightRef.current.delete(entry);
    const cur = latestRef.current;
    const current = cardRef.current?.id === cardId;
    if (current) setSettledId(cardId);
    let fresh: { id: string; live: OmrCardLive } | null = null;
    let conflict = false;
    const now = cardRef.current;
    if (own && current && now && (!cur || cur.id !== cardId || seq > cur.seq)) {
      latestRef.current = { id: cardId, seq, live: own };
      fresh = { id: cardId, live: own };
      const was = conflictRef.current;
      if (was && (was.cardId !== cardId || seq > was.seq)) conflictRef.current = null;
    } else if (own && current && now && cur && !sameOmrCardRead(now, own, cur.live)) {
      // 더 늦게 **시작한** 읽기가 먼저 반영됐는데 이 읽기는 다른 어긋남·주소를 봤다 — 카드에 남긴다(뒤에 반영된 같은 값이 덮지 못하게)
      conflictRef.current = { cardId, seq: seqRef.current };
      conflict = true;
    }
    const wakers = [...wakersRef.current];
    wakersRef.current.clear();
    for (const wake of wakers) wake();
    return { own, fresh, seq, conflict };
  }, []);

  /** 지금 카드에 대해 끝난 읽기 중 가장 새 결과(없으면 null) */
  const bestLive = useCallback((cardId: string): OmrCardLive | null => (
    latestRef.current?.id === cardId ? latestRef.current.live : null
  ), []);

  /**
   * 결과를 아직 바꿀 수 있는 돌고 있는 읽기 — 지금 카드의 읽기 **전부**(코덱스 72R). 먼저 시작한 읽기도 늦게 DB 에 닿아 더 새 파일을
   * 볼 수 있다 — 반영되지는 않아도 다르면 어긋남(`conflictRef`)으로 남는다. 멈춘 읽기는 제 기한(8초, `settleOwnRead`)에 끝난다(17·28R)
   */
  const pendingReads = useCallback(() => {
    const cardId = cardRef.current?.id;
    return [...inflightRef.current].filter((f) => f.cardId === cardId);
  }, []);
  /** 지금 카드에 풀리지 않은 어긋남이 있다 */
  const unresolved = useCallback(() => conflictRef.current !== null && conflictRef.current.cardId === cardRef.current?.id, []);

  /** 지금 카드의 끝난 가장 새 결과의 차례 번호 */
  const mark = useCallback((): number => {
    const cur = latestRef.current;
    return cur && cur.id === cardRef.current?.id ? cur.seq : 0;
  }, []);

  /**
   * 지금 카드의 돌고 있는 읽기가 **전부** 끝날 때까지 기다린다 — 인쇄 확인이 그보다 옛 결과로 통과하지 않게(코덱스 7R). 가장 늦게
   * 시작한 것만 기다리면, 그것이 실패로 먼저 끝나는 사이 가운데 읽기('카드 없어짐')가 아직 돌아 옛 결과로 답했다(코덱스 15R).
   * 읽기 하나가 끝날 때마다 깨어 **다시 고른다**(18R). 먼저 시작한 읽기도 기다린다(72R — `pendingReads`). 기한을 넘기면 false(17R),
   * 그때 걸어 둔 깨우기를 거둔다(26R). `signal` 이 끊기면(함께 기다리던 다른 읽기가 기한을 넘김) 깨우기를 거두고 false —
   * 읽기 자체는 끝까지 돈다(코덱스 69R — 신호를 무시해 깨우기가 제 기한까지 남았다)
   * @returns 다 기다렸으면 true
   */
  const settleNewer = useCallback(async (deadline: Deadline, signal?: AbortSignal): Promise<boolean> => {
    let onAbort = () => {};
    const stopped = new Promise<'timeout'>((res) => { onAbort = () => res('timeout'); signal?.addEventListener('abort', onAbort); });
    try {
      while (!signal?.aborted) {
        if (pendingReads().length === 0) return true;
        let wake = () => {};
        const next = new Promise<'next'>((res) => { wake = () => res('next'); wakersRef.current.add(wake); });
        const won = await Promise.race([next, deadline.promise, stopped]).finally(() => wakersRef.current.delete(wake));
        if (won === 'timeout') return false;
      }
      return false;
    } finally { signal?.removeEventListener('abort', onAbort); }
  }, [pendingReads]);

  /** 읽고 새 결과면 화면 상태에도 반영한다(이벤트·인쇄 확인용) */
  const fetchAndShow = useCallback(async (cardId: string) => {
    const r = await fetchOrdered(cardId);
    if (r.fresh) setResult(r.fresh);
    return r;
  }, [fetchOrdered]);

  /**
   * 동작(인쇄 직전 · '카드 PDF')의 읽기 — 읽고 지금 카드의 읽기를 다 기다린 뒤, 버린 읽기와 어긋남이 남았으면 한 번 더 읽는다
   * (코덱스 72R). 같은 기한(`deadline`) 안에서 — 넘기거나 그래도 남으면 'busy'. 돌려주는 `own` 은 **처음** 읽기의 결과다 — 다시 읽기는
   * 어느 결과가 지금 것인지 가리는 데만 쓴다(코덱스 73R — 누를 때의 읽기가 주소를 못 받았는데 다시 읽기가 받아 PDF 가 열렸다)
   */
  const fetchSettled = useCallback(async (cardId: string, deadline: Deadline): Promise<'busy' | { own: OmrCardLive | null }> => {
    let first: { own: OmrCardLive | null } | null = null;
    for (let tries = 0; tries < 2; tries += 1) {
      const r = await Promise.race([fetchAndShow(cardId), deadline.promise]);
      if (r === 'timeout' || !(await settleNewer(deadline))) return 'busy';
      first ??= { own: r.own };
      if (!unresolved()) return first;
    }
    return 'busy';
  }, [fetchAndShow, settleNewer, unresolved]);

  // 바탕 읽기(열 때 · 창 복귀) — 어긋남을 만나면 한 번 새로 읽는다(코덱스 72R — 인쇄·'카드 PDF' 를 누르기 전에 풀리게).
  // 효과 안에서 setState 를 동기로 부르지 않게 `.then` 에서만 바꾼다
  const refreshInBackground = useCallback((cardId: string) => {
    void fetchOrdered(cardId).then(({ fresh, conflict }) => {
      if (fresh) setResult(fresh);
      if (conflict) void fetchOrdered(cardId).then((again) => { if (again.fresh) setResult(again.fresh); });
    });
  }, [fetchOrdered]);

  // 첫 읽기가 멈춰도 제 기한(`settleOwnRead`)에 끝나 '확인하는 중' 이 끝없이 문서를 가리지 않는다
  useEffect(() => {
    if (id) refreshInBackground(id);
  }, [id, refreshInBackground]);

  // 창으로 돌아오면 다시 읽는다 — 관리자센터에서 양식을 고친(되살린) 뒤 이 탭이 막힌 채 남지 않게(코덱스 8R)
  useEffect(() => {
    if (!id) return undefined;
    const refresh = () => {
      if (document.visibilityState === 'visible') refreshInBackground(id);
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [id, refreshInBackground]);

  const latestRead = useCallback((): OmrCardRead | null => {
    const now = cardRef.current;
    const best = now ? bestLive(now.id) : null;
    return now && best ? readOf(now, best) : null;
  }, [bestLive]);

  // 주소도 어긋남과 같은 '가장 새 결과' 에서 — 내 뒤에 시작한 읽기(창 복귀 등)가 돌면 그것까지 기다린다(코덱스 13R:
  //   칸 수는 같고 파일만 바뀐 카드면 어긋남 없이 옛 주소를 열었다)
  //   기한은 내 읽기부터 건다 — 내 읽기가 멈추면 빈 탭·잠긴 인쇄 단추가 끝없이 남았다(코덱스 18R)
  const read = useCallback(async (): Promise<OmrCardRead> => {
    const now = cardRef.current;
    if (!now) return NONE;
    const deadline = makeDeadline();
    try {
      // 다른 읽기를 기한 안에 다 못 기다렸거나 어긋남이 안 풀렸으면 주소를 주지 않는다 — 그 읽기가 '없어짐' 을 가져올 수 있다
      const r = await fetchSettled(now.id, deadline);
      if (r === 'busy') return BUSY;
      if (!r.own) return NONE;
      const latest = latestRead() ?? NONE;
      // 누를 때의 읽기가 주소를 못 받았으면 뒤 읽기의 주소로 열지 않는다(코덱스 19R) — 어긋남은 가장 새 것을 알린다
      const own = readOf(now, r.own);
      return own.fileUrl ? { ...latest, ownHadFileUrl: true } : { drift: latest.drift ?? own.drift, fileUrl: null };
    } finally {
      deadline.clear();
    }
  }, [fetchSettled, latestRead]);

  const settle = useCallback(async (since?: number, signal?: AbortSignal): Promise<boolean | 'timeout'> => {
    if (pendingReads().length === 0) return since !== undefined && mark() > since;
    const deadline = makeDeadline();
    try {
      return (await settleNewer(deadline, signal)) ? true : 'timeout';
    } finally {
      deadline.clear();
    }
  }, [pendingReads, settleNewer, mark]);

  // 풀리지 않은 어긋남도 '도는 중' 으로 센다 — 탭 옮기기 · window.print() 바로 앞의 동기 확인이 멈추게(코덱스 72R)
  const pending = useCallback(() => pendingReads().length > 0 || unresolved(), [pendingReads, unresolved]);
  const latestDrift = useCallback((): OmrCardDrift | null => {
    const now = cardRef.current;
    return now ? omrCardDriftOf(now, bestLive(now.id)) : null;
  }, [bestLive]);

  const recheck = useCallback(async (): Promise<OmrCardDrift | null | 'busy'> => {
    const now = cardRef.current;
    if (!now) return null;
    const deadline = makeDeadline();
    try {
      return (await fetchSettled(now.id, deadline)) === 'busy' ? 'busy' : latestDrift();
    } finally {
      deadline.clear();
    }
  }, [fetchSettled, latestDrift]);

  const drift = card && result?.id === card.id ? omrCardDriftOf(card, result.live) : null;
  const checking = !!id && settledId !== id;
  return { drift, recheck, read, latestDrift, latestRead, settle, mark, pending, checking };
}
