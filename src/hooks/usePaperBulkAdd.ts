'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { hasActiveFilters, paperExclusionsOf, toProblemQuery, type ProblemFilters } from '@/lib/problem-bank/filters';
import { hasPaperExclusions } from '@/lib/problem-bank/paper-exclusions';
import { fetchProblemsForBulkAdd, fetchProblemsOfPassageForAdd } from '@/lib/problem-bank/queries';
import { bulkAddToast, folderTooBigMessage, PAPER_MAX_ITEMS } from '@/lib/problem-paper/bulk-add';
import { useArchiveSelection } from './useArchiveSelection';
import type { ArchiveRow } from './useProblemArchive';

/**
 * 불러오는 중일 때 선택에 넘길 목록.
 *
 * ⚠️ 렌더마다 `[]` 를 새로 만들면 훅의 메모가 매번 깨진다 — 상수 하나를 재사용한다
 *    (아카이브 화면과 같은 규약).
 */
const NO_ROWS: ArchiveRow[] = [];

/** 이 훅이 쓰는 목록 화면의 상태 — `useProblemArchive` 의 일부 */
interface ArchiveLike {
  filters: ProblemFilters;
  rows: ArchiveRow[];
  total: number;
  loading: boolean;
  patch: (next: Partial<ProblemFilters>) => void;
  reset: () => void;
}

/** 이 훅이 쓰는 캔버스의 상태 — `usePaperComposer` 의 일부 */
interface ComposerLike {
  /**
   * 담는다. **상한 검사는 캔버스가 한다** — 여기서 미리 재면 비동기 사이에 늘어난 것을
   * 놓친다(코덱스 리뷰 2R). 막히면 캔버스가 알리고 null 을 돌려준다.
   */
  addMany: (
    incoming: readonly ArchiveRow[], at?: number,
  ) => { added: number; skipped: number } | null;
  /** '비우기' 세대 — 오래 걸리는 담기가 돌아와서 견준다 */
  clearSeq: () => number;
}

/**
 * 문제지 조합 화면의 **골라 담기**.
 *
 * 길이 둘이다:
 *  - **선택 담기** — 체크박스로 고른 것만. 지금 쪽에 보이는 행이 대상이다.
 *  - **폴더 담기** — 지금 조건에 걸린 **전부**. 화면에 60개만 보여도 조건에 걸린 것을
 *    다시 조회해 담는다(쪽을 넘겨 가며 ＋ 를 누르게 하지 않으려고 만든 길이다).
 *
 * @param archive - 목록 상태 (`useProblemArchive`)
 * @param paper - 캔버스 상태 (`usePaperComposer`)
 * @returns 선택 상태와 담기 동작, 그리고 **선택을 비우는 `patch`/`reset` 래퍼**
 */
export function usePaperBulkAdd(archive: ArchiveLike, paper: ComposerLike) {
  /**
   * ⚠️ 불러오는 중에는 **보이는 행이 없다**(화면은 스피너다). 옛 쪽의 행을 그대로 넘기면
   *    '전체 선택 → 담기' 가 화면에 없는 이전 쪽 문항을 담는다(아카이브와 같은 규약).
   */
  const selection = useArchiveSelection(archive.loading ? NO_ROWS : archive.rows);
  const [folderBusy, setFolderBusy] = useState(false);
  /** 지금 담는 중인 지문 id — 그 묶음의 단추만 잠근다 */
  const [passageBusy, setPassageBusy] = useState<string | null>(null);

  /** 조회가 도는 동안 두 번째 누름을 막는다 — state 는 이 실행 흐름에서 아직 안 바뀐다 */
  const busyRef = useRef(false);
  /**
   * 조건이 바뀐 세대 번호.
   *
   * ⚠️ **동기로** 올린다(`patch`/`reset` 안에서). 효과로 맞추면 조건을 바꾼 직후에
   *    돌아온 옛 조회가 "아직 같은 조건" 으로 보여 **보이는 것과 다른 폴더**가 담긴다
   *    (코덱스 리뷰 2R). 아카이브 화면의 `viewSeq` 와 같은 규약.
   */
  const filterSeq = useRef(0);
  /**
   * 빼기 조건이 바뀐 세대 — 지문 담기가 돌아와서 견준다(코덱스 1R).
   *
   * ⚠️ `filterSeq` 로 견주지 말 것. 지문 담기는 폴더 조건을 안 보므로 폴더를 옮겼다고 버리면 멀쩡한 담기가 사라진다.
   *    반대로 빼기가 바뀐 뒤의 응답은 옛 조건으로 받은 것이라 뺀 문항이 캔버스에 들어온다. `reset` 은 빼기를 지켜 안 올린다.
   */
  const exclusionSeq = useRef(0);
  /** 화면이 아직 붙어 있는가 (StrictMode 는 마운트를 두 번 한다 — 반드시 true 로 되돌린다) */
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  /**
   * 담기 잠금 — 폴더·지문·**비율 담기**가 하나를 나눠 쓴다.
   *
   * ⚠️ 잠금이 하나여야 하는 까닭: 셋 다 같은 캔버스를 채우므로 둘이 동시에 돌면 상한
   *    검사를 서로 못 본 채 지나간다. 담기가 도는 동안 다른 담기 단추를 **함께** 잠그는
   *    규약(`bulkBusy`)도 이 하나의 잠금에서 나온다(코덱스 6R).
   */
  const lock = useMemo(() => ({
    /** 잠글 수 있으면 잠그고 true. 이미 누가 담는 중이면 false */
    acquire: (): boolean => {
      if (busyRef.current) return false;
      busyRef.current = true;
      return true;
    },
    release: () => { busyRef.current = false; },
  }), []);

  /** 지금 조건 세대 — 오래 걸리는 담기가 돌아와서 견준다 */
  const currentFilterSeq = useCallback(() => filterSeq.current, []);
  /** 지금 빼기 조건 세대 — 상세 창 담기(`usePaperDetailAdd`)가 돌아와서 견준다 */
  const currentExclusionSeq = useCallback(() => exclusionSeq.current, []);

  /**
   * 조건이 바뀌면 선택을 비운다.
   *
   * ⚠️ 이 화면에서 조건을 바꾸는 길은 **전부 이 함수**를 지나야 한다(트리·필터 줄·쪽 넘김).
   *    선택을 남기면 다른 쪽 문항이 선택된 채로 남아 '3개 선택됨' 이 거짓이 된다.
   */
  const patch = useCallback((next: Partial<ProblemFilters>) => {
    filterSeq.current += 1;
    // 지문 모양 두 칸도 지문 담기를 따라간다(paperExclusionsOf) — 바꾸면 옛 조건으로 받은 담기를 버린다
    if ('exclude_papers' in next || 'answered_only' in next || 'no_composite' in next || 'no_passage' in next) {
      exclusionSeq.current += 1;
    }
    selection.clear();
    archive.patch(next);
  }, [selection, archive]);

  const reset = useCallback(() => {
    filterSeq.current += 1;
    // '조건 지우기' 는 복합 지문 빼기도 끈다 — 지문 담기가 따라가는 조건이라 옛 조건으로 받은 담기를 버린다(코덱스 8R)
    if (archive.filters.no_composite || archive.filters.no_passage) exclusionSeq.current += 1;
    selection.clear();
    archive.reset();
  }, [selection, archive]);

  /**
   * 행 몇을 담고 결과를 알린다 — **담는 길은 이 함수 하나**여야 한다.
   *
   * 체크 담기·지문 묶음 담기·상세 창 담기가 각자 토스트를 띄우면 같은 일을 하고도 화면마다
   * 다른 말을 하게 된다. 상한 검사와 그 알림은 캔버스(`addMany`)가 하므로 여기서는
   * 막혔을 때(null) 조용히 돌아간다.
   *
   * ⚠️ **담았는지를 돌려준다.** 상세 창은 담고 나서 창을 닫는데, 상한에 막혀 하나도 안
   *    들었는데 닫히면 **오류 토스트만 보고 담긴 줄 알게 된다**(코덱스 1R).
   * ⚠️ **한 건도 새로 안 들었으면 false 다**(전부 이미 담긴 경우). 담는 사이 끌기로 먼저
   *    들어가 있을 수 있는데, 그때 창이 닫히면 '담았다' 는 말과 화면이 어긋난다.
   * @param rows - 담을 행
   * @returns 실제로 새로 담았으면 true (막혔거나 담을 것이 없었으면 false)
   */
  const addRows = useCallback((rows: readonly ArchiveRow[]): boolean => {
    if (rows.length === 0) return false;
    const result = paper.addMany(rows);
    if (!result) return false;
    toast.success(bulkAddToast(result.added, result.skipped));
    return result.added > 0;
  }, [paper]);

  /** 체크한 문항을 담는다 */
  const addSelected = useCallback(() => {
    const picked = new Set(selection.selectedVisible);
    const rows = archive.rows.filter((row) => picked.has(row.id));
    if (rows.length === 0) return;

    // ⚠️ **담겼을 때만** 선택을 비운다(코덱스 3R). 상한에 막혀 하나도 안 들었는데 체크가
    //    풀리면 자리를 비운 뒤 **처음부터 다시 고르게** 된다
    if (addRows(rows)) selection.exit();
  }, [addRows, archive.rows, selection]);

  /**
   * **한 지문에 딸린 문항을 전부** 담는다 (묶음 머리의 '이 지문 담기').
   *
   * ⚠️ 화면에 보이는 행만 담지 않고 **다시 조회한다.** 그 지문의 문항이 조건에 안 걸렸거나
   *    다음 쪽에 있을 수 있어서, 보이는 것만 담으면 '이 지문 담기' 라고 해 놓고 일부만
   *    담는다(코덱스 정지 리뷰). 상세 창의 '이 지문의 문항 N개 담기' 와 같은 규약이다.
   * ⚠️ 폴더 조건은 안 보지만 **빼기 조건은 본다** — 안 보면 뺀 문제지의 문항이 이 단추로 도로 들어온다.
   * @param passageId - 담을 지문 id
   */
  const addPassage = useCallback(async (passageId: string) => {
    // 잠금은 첫 await 앞에서 건다 — 뒤에 걸면 두 번 누른 사이에 조회가 둘 돈다
    if (!lock.acquire()) return;
    setPassageBusy(passageId);
    const askedClear = paper.clearSeq();
    const exclusions = paperExclusionsOf(archive.filters);
    const askedExclusion = exclusionSeq.current;
    try {
      const rows = await fetchProblemsOfPassageForAdd(passageId, exclusions);
      if (!aliveRef.current) return;
      // 조회하는 사이 빼기 조건을 바꿨다 — 옛 조건으로 받은 문항을 담으면 방금 뺀 문항이 들어온다
      if (exclusionSeq.current !== askedExclusion) {
        toast.error('빼기 조건이 바뀌어 담지 않았어요. 다시 눌러 주세요.');
        return;
      }
      // 조회하는 사이 '비우기' 를 눌렀다 — 방금 비운 캔버스를 도로 채우면 안 된다
      if (paper.clearSeq() !== askedClear) {
        toast.error('담는 사이에 캔버스를 비워서 담지 않았어요.');
        return;
      }
      if (rows.length === 0) {
        toast.error(hasPaperExclusions(exclusions)
          // 빼기 조건이 늘 걸려 있는 화면이라(정답 빼기 기본 켬) '걸렸다' 만 말하면 그사이 옮겨진 경우를 속인다(정지 게이트)
          ? '그 지문의 문항이 그사이 옮겨졌거나 전부 빼기 조건에 걸렸어요.' : '그 지문의 문항을 찾지 못했어요.');
        return;
      }
      // ⚠️ 폴더 조건은 보지 않는다 — 지문에 딸린 문항은 함께 담아야 문제지가 성립한다
      addRows(rows);
    } catch (e) {
      if (aliveRef.current) toast.error(e instanceof Error ? e.message : '담지 못했어요.');
    } finally {
      lock.release();
      if (aliveRef.current) setPassageBusy(null);
    }
  }, [addRows, archive.filters, lock, paper]);

  /** 지금 조건에 걸린 문항을 통째로 담는다 */
  const addFolder = useCallback(async () => {
    // 폴더 자체가 상한을 넘으면 조회도 하지 않는다 — 어차피 잘라 담을 수 없다
    const tooBig = folderTooBigMessage(archive.total);
    if (tooBig) { toast.error(tooBig); return; }

    // ⚠️ 잠금은 첫 await 앞에서 건다 — 뒤에 걸면 두 번 누른 사이에 조회가 둘 돈다
    if (!lock.acquire()) return;
    setFolderBusy(true);
    // 누른 그 순간의 조건과 세대 — 둘 다 이 자리에서 잡는다(닫아 두는 값이 아니다)
    const asked = toProblemQuery(archive.filters);
    const askedSeq = filterSeq.current;
    const askedClear = paper.clearSeq();
    try {
      // ⚠️ 남은 자리가 아니라 **폴더 전체**(상한까지)를 받아 온다. 남은 자리만큼만 받으면
      //    앞쪽이 이미 담긴 문항으로 채워졌을 때 **새 문항이 한 건도 안 든 목록**을 받고도
      //    그 사실을 알 수 없다 — 몇 개가 새것인지는 받아 봐야 안다
      const page = await fetchProblemsForBulkAdd(asked, PAPER_MAX_ITEMS);
      if (!aliveRef.current) return;

      // 조회하는 사이 다른 폴더를 눌렀다 — 보이는 것과 다른 것을 담으면 안 된다
      if (filterSeq.current !== askedSeq) {
        toast.error('고른 폴더가 바뀌어 담지 않았어요. 다시 눌러 주세요.');
        return;
      }
      // 조회하는 사이 '비우기' 를 눌렀다 — 방금 비운 캔버스를 도로 채우면 안 된다
      if (paper.clearSeq() !== askedClear) {
        toast.error('담는 사이에 캔버스를 비워서 담지 않았어요.');
        return;
      }
      // 조회하는 사이 문항이 늘었을 수 있다(다른 선생님의 업로드).
      // `total` 은 조건에 걸린 전체 개수라, 상한을 넘으면 받아 온 목록이 **앞에서 잘린 것**이다
      const grew = folderTooBigMessage(page.total);
      if (grew) { toast.error(grew); return; }

      // 상한 검사는 캔버스가 **담는 그 자리에서** 한다 — 여기서 미리 재면 조회를 기다리는
      // 사이 ＋·끌기로 늘어난 것을 놓친다(코덱스 리뷰 2R)
      // 담겼을 때만 선택을 비운다(위와 같은 규약)
      if (addRows(page.rows)) selection.exit();
    } catch (e) {
      if (aliveRef.current) toast.error(e instanceof Error ? e.message : '담지 못했어요.');
    } finally {
      lock.release();
      if (aliveRef.current) setFolderBusy(false);
    }
  }, [addRows, archive.filters, archive.total, lock, paper, selection]);

  return {
    selection,
    patch,
    reset,
    folderBusy,
    /** 담기 잠금 — 비율 담기(`usePaperTypeMix`)가 같은 것을 받아 쓴다 */
    lock,
    /** 지금 조건 세대 — 비율 담기가 창을 열 때와 담을 때를 견준다 */
    filterSeq: currentFilterSeq,
    /** 지금 빼기 조건 세대 — 상세 창 담기가 다시 확인하는 사이를 견준다 */
    exclusionSeq: currentExclusionSeq,
    /** 담을 폴더가 정해져 있는가 — 조건이 하나도 없으면 '전체' 라 담을 폴더가 아니다 */
    folderEnabled: hasActiveFilters(archive.filters) && archive.total > 0 && !archive.loading,
    addRows,
    addSelected,
    addFolder,
    addPassage,
    passageBusy,
    /**
     * 담기가 하나라도 도는 중인가.
     *
     * ⚠️ 잠금(`lock`)은 **폴더·지문·비율 담기가 함께 쓴다** — 누른 단추만 잠그면
     *    다른 단추는 눌리는데 아무 일도 안 일어난다(코덱스 6R). 화면은 이 값으로 다 잠근다.
     *    비율 담기가 도는 중인지는 그 훅이 따로 알려 준다(화면에서 합쳐 쓴다).
     */
    bulkBusy: folderBusy || passageBusy !== null,
  };
}
