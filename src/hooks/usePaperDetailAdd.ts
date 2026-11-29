'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { paperExclusionsOf, type ProblemFilters } from '@/lib/problem-bank/filters';
import { fetchProblemsByIdsForAdd } from '@/lib/problem-bank/type-mix-queries';
import type { ArchiveRow } from './useProblemArchive';

/** 이 훅이 쓰는 목록 상태 */
interface ArchiveLike {
  filters: ProblemFilters;
}

/** 이 훅이 쓰는 캔버스 상태 */
interface ComposerLike {
  /** '비우기' 세대 — 담는 사이 비웠으면 도로 채우지 않는다 */
  clearSeq: () => number;
}

/** 이 훅이 쓰는 담기 상태(`usePaperBulkAdd`) */
interface BulkLike {
  addRows: (rows: readonly ArchiveRow[]) => boolean;
  /** 폴더·지문·비율 담기와 나눠 쓰는 잠금 */
  lock: { acquire: () => boolean; release: () => void };
  /** 빼기 조건 세대 */
  exclusionSeq: () => number;
}

/** 다시 확인하고 담았을 때 빠진 수를 알리는 말 */
export const DETAIL_ADD_DROPPED = (n: number): string => `${n}개는 그사이 빼기 조건에 걸렸거나 다른 지문으로 옮겨져 빼고 담았어요.`;

/** 다시 확인해 보니 하나도 안 남았을 때 */
export const DETAIL_ADD_NONE = '그사이 빼기 조건에 걸렸거나 지문이 바뀌어 담지 않았어요.';

/**
 * 문항 상세 창의 담기 — **누르는 순간 담을 문항을 id 로 빼기 조건과 함께 다시 읽어** 아직 걸리는 문항만 담는다(코덱스 10·11R).
 *
 * 창을 연 채 다른 선생님이 그 지문에 작품을 더하거나(복합 지문 빼기) 문항을 지문에 붙이면(지문 없는 문항만) 열 때 읽은 지문·형제로는
 * 모른다. ⚠️ 지문이 아니라 **문항 id 로** 다시 본다 — 열 때 지문이 없던 문항이 그사이 지문에 붙으면 지문으로는 다시 볼 곳이 없어
 * '지문 없는 문항만' 을 우회했다(정지 게이트). 되읽은 행(지금 값)을 담는다. 다시 읽는 동안은 폴더·지문·비율 담기와 **같은 잠금**을 잡고 `busy` 를 올린다 — 저장 단추가 그동안 잠긴다(담는 중에
 * 저장하면 늦게 든 문항이 저장되지 않고 사라진다). '이 지문 담기' 와 같은 규약으로 빼기 조건·비우기 세대를 앞뒤로 견준다.
 * @param archive - 목록 상태
 * @param paper - 캔버스 상태
 * @param bulk - 담기 상태
 * @returns 담기 함수와 다시 확인하는 중인가
 */
export function usePaperDetailAdd(archive: ArchiveLike, paper: ComposerLike, bulk: BulkLike) {
  const [busy, setBusy] = useState(false);
  /** 담기 세대 — 창을 닫아 취소하면 오른다. 늦게 끝난 담기는 세대가 다르면 아무것도 건드리지 않는다(남의 잠금을 풀지 않게) */
  const sessionRef = useRef(0);
  /** 지금 다시 확인하는 중인 세대(없으면 null) */
  const pendingRef = useRef<number | null>(null);
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  /**
   * 다시 확인하고 담는다.
   * @param rows - 담을 행(상세 창의 연 문항이나 그 지문의 형제) — 차례는 그대로 지킨다(같은 지문의 문항이 붙어야 저장된다)
   * @param stillOpen - 창이 아직 열려 있는가 — 다시 읽는 사이 닫았으면 담지 않는다(닫은 것이 곧 취소다)
   * @returns 실제로 새로 담았으면 true
   */
  const addChecked = useCallback(async (rows: readonly ArchiveRow[], stillOpen: () => boolean): Promise<boolean> => {
    if (rows.length === 0) return false;
    const exclusions = paperExclusionsOf(archive.filters);
    if (!bulk.lock.acquire()) return false;
    const mySession = ++sessionRef.current;
    pendingRef.current = mySession;
    setBusy(true);
    const askedExclusion = bulk.exclusionSeq();
    const askedClear = paper.clearSeq();
    try {
      const reread = await fetchProblemsByIdsForAdd(rows.map((row) => row.id), exclusions);
      if (!aliveRef.current || !stillOpen() || sessionRef.current !== mySession) return false;
      if (bulk.exclusionSeq() !== askedExclusion) {
        toast.error('빼기 조건이 바뀌어 담지 않았어요. 다시 눌러 주세요.');
        return false;
      }
      if (paper.clearSeq() !== askedClear) {
        toast.error('담는 사이에 캔버스를 비워서 담지 않았어요.');
        return false;
      }
      // 그사이 다른 지문으로 옮겨졌거나 지문에 붙은·떨어진 문항도 뺀다 — '이 지문의 문항 담기' 가 다른 지문의 문항을 들이면 안 된다
      // (정지 게이트). 창이 보여 준 지문 그대로인 문항만 담는다
      const shownPassage = new Map(rows.map((row) => [row.id, row.passage_id ?? null]));
      const fresh = reread.filter((row) => (row.passage_id ?? null) === shownPassage.get(row.id));
      if (fresh.length === 0) {
        toast.error(DETAIL_ADD_NONE);
        return false;
      }
      const added = bulk.addRows(fresh);
      // 빠진 수는 **실제로 담겼을 때만** 알린다 — 상한에 막혀 하나도 안 들었는데 '빼고 담았어요' 라고 하면 거짓이다(코덱스 11R)
      if (added && fresh.length < rows.length) toast.info(DETAIL_ADD_DROPPED(rows.length - fresh.length));
      return added;
    } catch (e) {
      if (aliveRef.current && stillOpen() && sessionRef.current === mySession) {
        toast.error(e instanceof Error && e.message ? e.message : '담기 전에 확인하지 못했어요. 다시 눌러 주세요.');
      }
      return false;
    } finally {
      // ⚠️ 취소로 이미 풀렸으면(세대가 달라졌으면) 건드리지 않는다 — 그 사이 다른 담기가 잠가 두었을 수 있다
      if (sessionRef.current === mySession) {
        pendingRef.current = null;
        bulk.lock.release();
        if (aliveRef.current) setBusy(false);
      }
    }
  }, [archive.filters, bulk, paper]);

  /**
   * 다시 확인하는 중이면 취소한다 — 창을 닫으면 부른다(코덱스 12R). 연결이 멈춰도 잠금·저장 막힘이 그 요청을 기다리지 않게
   * 곧바로 풀고, 늦게 온 응답은 세대가 달라 버린다.
   */
  const cancel = useCallback(() => {
    if (pendingRef.current === null) return;
    sessionRef.current += 1;
    pendingRef.current = null;
    bulk.lock.release();
    if (aliveRef.current) setBusy(false);
  }, [bulk]);

  return { addChecked, cancel, busy };
}
