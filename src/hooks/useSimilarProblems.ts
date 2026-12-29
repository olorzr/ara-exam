'use client';

import { useEffect, useState } from 'react';
import { fetchSimilarProblems, listSimilar, type SimilarList } from '@/lib/problem-bank/similar-queries';

const EMPTY: SimilarList = { total: 0, rows: [] };

/** 비슷한 문제와 그 상태 */
export interface SimilarProblemsState {
  list: SimilarList;
  loading: boolean;
  failed: boolean;
}

/**
 * 한 문항의 비슷한 문제를 읽는다. 문항이 바뀌면 앞 문항의 결과를 보이지 않는다.
 * @param problemId - 기준 문항 id
 * @param fromVault - 기준 문항이 보관함 문항인가
 * @returns 목록과 상태
 */
export function useSimilarProblems(problemId: string, fromVault: boolean): SimilarProblemsState {
  const key = `${fromVault}|${problemId}`;
  const [loaded, setLoaded] = useState<{ key: string; list: SimilarList; failed: boolean }>({ key: '', list: EMPTY, failed: false });

  useEffect(() => {
    let alive = true;
    fetchSimilarProblems(problemId, fromVault)
      .then((rows) => { if (alive) setLoaded({ key, list: listSimilar(rows), failed: false }); })
      .catch(() => { if (alive) setLoaded({ key, list: EMPTY, failed: true }); });
    return () => { alive = false; };
  }, [key, problemId, fromVault]);

  if (loaded.key !== key) return { list: EMPTY, loading: true, failed: false };
  return { list: loaded.list, loading: false, failed: loaded.failed };
}
