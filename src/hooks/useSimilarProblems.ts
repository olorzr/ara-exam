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
  /** 모의고사 단만 못 읽었다 — 꼴이 같은 문항은 그대로 보인다 */
  mockFailed: boolean;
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
  const [loaded, setLoaded] = useState<{ key: string } & Omit<SimilarProblemsState, 'loading'>>(
    { key: '', list: EMPTY, mock: EMPTY_MOCK, mockFailed: false, failed: false },
  );

  useEffect(() => {
    let alive = true;
    // 하나를 못 읽어도 다른 하나는 보인다. 보관함 문항은 모의고사가 아니라 둘째 물음을 보내지 않는다
    Promise.allSettled([fetchSimilarProblems(problemId, fromVault), fromVault ? [] : fetchSimilarMockProblems(problemId)])
      .then(([exact, mock]) => {
        if (!alive) return;
        setLoaded({
          key,
          list: exact.status === 'fulfilled' ? listSimilar(exact.value) : EMPTY,
          mock: mock.status === 'fulfilled' ? listSimilarMock(mock.value) : EMPTY_MOCK,
          mockFailed: mock.status === 'rejected',
          failed: exact.status === 'rejected',
        });
      });
    return () => { alive = false; };
  }, [key, problemId, fromVault]);

  if (loaded.key !== key) return { list: EMPTY, mock: EMPTY_MOCK, mockFailed: false, loading: true, failed: false };
  return { list: loaded.list, mock: loaded.mock, mockFailed: loaded.mockFailed, loading: false, failed: loaded.failed };
}
