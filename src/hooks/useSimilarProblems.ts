'use client';

import { useEffect, useState } from 'react';
import { fetchSimilarProblems, groupSimilar, type SimilarGroup } from '@/lib/problem-bank/similar-queries';

/** 비슷한 문제와 그 상태 */
export interface SimilarProblemsState {
  groups: SimilarGroup[];
  loading: boolean;
  failed: boolean;
}

/**
 * 한 문항의 비슷한 문제를 읽는다. 문항이 바뀌면 앞 문항의 결과를 보이지 않는다.
 * @param problemId - 기준 문항 id
 * @param fromVault - 기준 문항이 보관함 문항인가
 * @returns 단마다 묶은 결과와 상태
 */
export function useSimilarProblems(problemId: string, fromVault: boolean): SimilarProblemsState {
  const key = `${fromVault}|${problemId}`;
  const [loaded, setLoaded] = useState<{ key: string; groups: SimilarGroup[]; failed: boolean }>({ key: '', groups: [], failed: false });

  useEffect(() => {
    let alive = true;
    fetchSimilarProblems(problemId, fromVault)
      .then((rows) => { if (alive) setLoaded({ key, groups: groupSimilar(rows), failed: false }); })
      .catch(() => { if (alive) setLoaded({ key, groups: [], failed: true }); });
    return () => { alive = false; };
  }, [key, problemId, fromVault]);

  if (loaded.key !== key) return { groups: [], loading: true, failed: false };
  return { groups: loaded.groups, loading: false, failed: loaded.failed };
}
