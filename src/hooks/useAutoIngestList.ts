'use client';

import { useCallback, useEffect, useState } from 'react';
import { fetchMyJobs } from '@/lib/auto-ingest/review-client';
import type { AutoIngestListItem } from '@/lib/auto-ingest/review-view';

/** 목록 상태 */
export interface AutoIngestListState {
  jobs: AutoIngestListItem[];
  isAdmin: boolean;
  loading: boolean;
  /** 못 읽었으면 그 코드 */
  error: string | null;
  reload: () => void;
}

/**
 * 사진 전사 작업 목록(`GET /api/auto-ingest/mine` — 원장은 모두, 선생님은 자기 것).
 * @returns 목록·원장 여부·읽는 중·오류·다시 읽기
 */
export function useAutoIngestList(): AutoIngestListState {
  const [jobs, setJobs] = useState<AutoIngestListItem[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let alive = true;
    void fetchMyJobs().then((res) => {
      if (!alive) return;
      setLoading(false);
      if (!res.ok) {
        setError(res.code);
        return;
      }
      setError(null);
      setJobs(res.jobs);
      setIsAdmin(res.isAdmin);
    });
    return () => { alive = false; };
  }, [round]);

  const reload = useCallback(() => {
    setLoading(true);
    setRound((r) => r + 1);
  }, []);

  return { jobs, isAdmin, loading, error, reload };
}

/**
 * 내가 확인할 차례인 작업만(배너·목록 화면 기본).
 * @param jobs - 목록
 * @returns 내 '확인대기' 작업
 */
export function myPendingJobs(jobs: readonly AutoIngestListItem[]): AutoIngestListItem[] {
  return jobs.filter((j) => j.mine && j.status === '확인대기');
}
