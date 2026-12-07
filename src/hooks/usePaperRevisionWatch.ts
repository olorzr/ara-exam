'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { supabase } from '@/lib/supabase';
import { toMicros } from '@/lib/problem-paper/same-instant';

/** 보고 있는 동안 판을 다시 확인하는 간격 */
const WATCH_INTERVAL_MS = 60_000;

/** 판 확인 한 번의 기한 — 멈춘 요청이 '카드 PDF' 빈 탭·인쇄 단추를 끝없이 붙잡지 않게(코덱스 21R) */
export const PAPER_REVISION_CHECK_TIMEOUT_MS = 8000;

/** 다른 읽기가 이 문제지가 없어진 것(지워짐)을 확인했다는 표시 — `noteRevision` 이 받으면 곧바로 바뀐 것으로 붙든다(코덱스 78R) */
export const PAPER_REVISION_GONE = 'gone';

/** 판 확인 결과 — 바뀜 true · 그대로 false · 확인하지 못함(조회 실패·기한 넘김·그사이 화면이 새 판을 읽음) 'unavailable' */
export type PaperRevisionCheck = boolean | 'unavailable';

/**
 * 열어 둔 문제지가 다른 곳에서 고쳐졌는지 지켜본다 — 창으로 돌아올 때·1분마다·부를 때(`check` — 인쇄 단추가 인쇄 직전에 부른다).
 *
 * ⚠️ 문제지는 만든 뒤에도 고친다(sql/103). 보기 화면을 열어 둔 사이 다른 탭이 차례를 바꾸고 학원 성적에 새 정답표를
 *    올리면, 이 화면은 옛 차례를 그대로 인쇄한다 — 인쇄물과 정답표가 어긋난다(코덱스 4R P1). 바뀌었으면 화면이 인쇄를
 *    잠그고 인쇄물에도 찍히는 안내를 띄운다(Cmd/Ctrl+P 는 단추를 건너뛴다).
 * 확인은 세 갈래다(코덱스 21R): 조회가 실패하거나 기한을 넘기면 'unavailable' — 바뀌지 않았다는 뜻이 아니다. 인쇄는
 * 그것을 '그대로' 로 읽어 막지 않고(조회 실패로 인쇄를 영영 막지 않는다), '카드 PDF' 는 열지 않는다(`PaperOmrCardLink`).
 * 문제지가 지워졌으면 바뀐 것으로 친다. 한 번 바뀐 것으로 확인한 판은 동기로 붙들어(`staleRef`), 그보다 먼저 시작해 늦게 온
 * 옛 응답이 '그대로' 로 뒤집지 못한다(코덱스 23R — 감시가 바뀜을 알아 단추를 숨긴 뒤 누른 확인이 옛 PDF 를 열었다).
 * OMR 문제지는 열 때 첫 확인을 `usePaperOmrGuard` 가 부른다 — 카드·반영 대기 첫 읽기가 **끝난 뒤에**(코덱스 28·29R).
 * @param paperId - 문제지 id
 * @param revision - 화면이 읽은 판(`updated_at`, 글자 그대로). 아직 못 읽었으면 undefined
 * @returns 바뀌었는가 · 지금 확인하기 · 동기로 이미 바뀐 것을 아는가 · 다른 읽기가 본 더 새 판 알리기
 */
export function usePaperRevisionWatch(paperId: string, revision: string | undefined) {
  const [staleFor, setStaleFor] = useState<string | null>(null);
  // ⚠️ 문제지 id 와 판을 **함께** 든다(코덱스 95R — 판만 들면 A 의 늦은 확인이 A 를 묻고 B 의 판과 견줘 B 를 바뀐 것으로 붙들었다)
  const scopeRef = useRef<string | null>(scopeKey(paperId, revision));
  // 커밋 안에서 옮긴다 — 수동 효과면 커밋과 효과 사이에 끝난 옛 확인이 아직 옛 열쇠를 본다(코덱스 96R)
  useLayoutEffect(() => { scopeRef.current = scopeKey(paperId, revision); }, [paperId, revision]);
  /** 바뀐 것으로 확인된 문제지·판 열쇠 — 늦게 온 옛 응답이 '그대로' 로 뒤집지 못하게 동기로 붙든다(코덱스 23R) */
  const staleRef = useRef<string | null>(null);
  const latch = useCallback((key: string) => {
    staleRef.current = key;
    setStaleFor(key);
  }, []);

  /** 지금 판을 확인한다 — 바뀌었으면 true, 그대로면 false, 확인하지 못했으면 'unavailable' */
  const check = useCallback(async (): Promise<PaperRevisionCheck> => {
    const key = scopeRef.current;
    // 다른 문제지로 옮긴 뒤 부른 옛 콜백이면 묻지 않는다(코덱스 95R)
    if (!key || key !== scopeKey(paperId, revisionOf(key))) return 'unavailable';
    const seen = revisionOf(key);
    if (staleRef.current === key) return true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // 기한을 넘기면 요청도 끊는다(코덱스 49R — 멈춘 연결에서 1분 감시·창 복귀마다 요청이 쌓였다)
    const stop = new AbortController();
    const deadline = new Promise<'timeout'>((res) => {
      timer = setTimeout(() => { stop.abort(); res('timeout'); }, PAPER_REVISION_CHECK_TIMEOUT_MS);
    });
    try {
      const query = supabase.from('problem_papers').select('updated_at').eq('id', paperId).abortSignal(stop.signal).maybeSingle();
      const got = await Promise.race([Promise.resolve(query).catch(() => 'failed' as const), deadline]);
      // 기다리는 사이 화면이 다른 문제지·새 판을 읽었으면 이 응답은 지금 화면의 것이 아니다(코덱스 95R) — 붙든 바뀜보다 먼저 본다
      // (96R — A 를 붙든 뒤 B 로 옮기면 A 의 늦은 확인이 '바뀜' 으로 답했다)
      if (scopeRef.current !== key) return 'unavailable';
      // 기다리는 사이 다른 확인(1분 감시·창 복귀)이 바뀜을 확인했으면 이 응답이 무엇이든 바뀐 것이다(코덱스 23R)
      if (staleRef.current === key) return true;
      if (got === 'timeout' || got === 'failed' || got.error) return 'unavailable';
      const now = (got.data as { updated_at?: string } | null)?.updated_at;
      if (now === seen) return false;
      latch(key);
      return true;
    } finally {
      clearTimeout(timer);
    }
  }, [paperId, latch]);

  useEffect(() => {
    if (!revision) return undefined;
    const onVisible = () => { if (document.visibilityState === 'visible') void check(); };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(() => { void check(); }, WATCH_INTERVAL_MS);
    return () => {
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
    };
  }, [revision, check]);

  /**
   * 다른 읽기(반영 대기 상태 물음 — sql/122 ⑤ 의 `revision`)가 확인한 판이 화면의 판보다 **새것이면** 바뀐 것으로 붙든다(코덱스 77R —
   * 상태 물음이 판 B 를 봤는데 이 감시가 멈춰 있으면 답지 인쇄·Cmd/Ctrl+P 가 판 A 를 찍었다). 판은 오르기만 하므로 더 새 판을
   * 한 번 봤으면 A 는 옛것이다. 같거나 옛것·못 읽는 글자면 아무것도 안 한다(열기 전에 시작한 물음의 옛 판으로 막지 않게).
   * `PAPER_REVISION_GONE` 이면 문제지가 지워진 것이라 바로 붙든다(코덱스 78R — 감시의 `check` 도 지워짐을 바뀜으로 친다)
   * @param seenElsewhere - 다른 읽기가 본 문제지 판, 또는 지워졌으면 `PAPER_REVISION_GONE`
   */
  const noteRevision = useCallback((seenElsewhere: string) => {
    const key = scopeRef.current;
    if (!key || staleRef.current === key) return;
    if (seenElsewhere === PAPER_REVISION_GONE) {
      latch(key);
      return;
    }
    const mine = toMicros(revisionOf(key));
    const theirs = toMicros(seenElsewhere);
    if (mine === null || theirs === null || theirs <= mine) return;
    latch(key);
  }, [latch]);

  /** 지금 판이 바뀐 것으로 이미 확인됐는가 — 동기로(화면이 그리기 전에도), `window.print()` 바로 앞에서 본다(코덱스 43R) */
  const staleNow = useCallback(() => {
    const key = scopeRef.current;
    return !!key && staleRef.current === key;
  }, []);

  // Cmd/Ctrl+P 직전 — 바뀜을 확인했지만 화면이 아직 못 그렸으면 그 자리에서 그린다. 모든 모드(문제·교사용·정답표)가
  // 인쇄물에 옛 판 대신 안내를 찍는다(코덱스 48R — 정답표는 카드 잠금이 없어 그리기 전 옛 정답이 찍혔다)
  useEffect(() => {
    const onBeforePrint = () => {
      const key = scopeRef.current;
      if (key && staleRef.current === key) flushSync(() => setStaleFor(key));
    };
    window.addEventListener('beforeprint', onBeforePrint);
    return () => window.removeEventListener('beforeprint', onBeforePrint);
  }, []);

  return { stale: staleFor !== null && staleFor === scopeKey(paperId, revision), check, staleNow, noteRevision };
}

/** 문제지 id 와 판을 묶은 열쇠 — 판을 아직 못 읽었으면 null */
function scopeKey(paperId: string, revision: string | undefined): string | null {
  return revision ? `${paperId}\u0000${revision}` : null;
}

/** 열쇠에서 판 글자를 꺼낸다 */
function revisionOf(key: string): string {
  return key.slice(key.indexOf('\u0000') + 1);
}
