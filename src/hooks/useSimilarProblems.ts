'use client';

import { useEffect, useState } from 'react';
import {
  fetchSimilarMockProblems, fetchSimilarProblems, listSimilar, listSimilarMock, type SimilarList, type SimilarMockList,
} from '@/lib/problem-bank/similar-queries';

const EMPTY: SimilarList = { total: 0, rows: [] };
const EMPTY_MOCK: SimilarMockList = { total: 0, rows: [], label: '' };

/** 비슷한 문제와 그 상태 */
export interface SimilarProblemsState {
  /** 꼴이 같은 문항 */
  list: SimilarList;
  /** 모의고사 문항일 때만 — 같은 분야 · 같은 유형의 다른 모의고사 문항 */
  mock: SimilarMockList;
  loading: boolean;
  failed: boolean;
}

/**
 * 한 문항의 비슷한 문제를 읽는다. 문항이 바뀌면 앞 문항의 결과를 보이지 않는다.
 * @param problemId - 기준 문항 id
 * @param fromVault - 기준 문항이 보관함 문항인가
 * @returns 목록 둘과 상태
 */
export function useSimilarProblems(problemId: string, fromVault: boolean): SimilarProblemsState {
  const key = `${fromVault}|${problemId}`;
  const [loaded, setLoaded] = useState<{ key: string; list: SimilarList; mock: SimilarMockList; failed: boolean }>({ key: '', list: EMPTY, mock: EMPTY_MOCK, failed: false });

  useEffect(() => {
    let alive = true;
    // 보관함 문항은 모의고사가 아니라 둘째 물음을 보내지 않는다
    Promise.all([fetchSimilarProblems(problemId, fromVault), fromVault ? [] : fetchSimilarMockProblems(problemId)])
      .then(([rows, mock]) => { if (alive) setLoaded({ key, list: listSimilar(rows), mock: listSimilarMock(mock), failed: false }); })
      .catch(() => { if (alive) setLoaded({ key, list: EMPTY, mock: EMPTY_MOCK, failed: true }); });
    return () => { alive = false; };
  }, [key, problemId, fromVault]);

  if (loaded.key !== key) return { list: EMPTY, mock: EMPTY_MOCK, loading: true, failed: false };
  return { list: loaded.list, mock: loaded.mock, loading: false, failed: loaded.failed };
}
