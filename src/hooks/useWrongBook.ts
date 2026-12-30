'use client';

import { useCallback, useEffect, useState } from 'react';
import { authFetch } from '@/lib/auth-fetch';
import { parseWrongBook, type WrongBook } from '@/lib/mini-mock/wrong-book';
import { withDeadline } from '@/lib/with-deadline';
import { MINI_MOCK_REQUEST_TIMEOUT_MS } from './useMiniMockSets';

/** 고른 묶음 — null 이면 서버가 고른다(성적이 있는 가장 최근 묶음) */
export type WrongBookPick = { year: number; from: number } | null;

/** 읽기 상태 */
export interface WrongBookState {
  book: WrongBook | null;
  loading: boolean;
  failed: boolean;
  reload: () => void;
}

/**
 * 오답 모음집 한 묶음을 읽는다. 묶음을 바꾸거나 다시 읽는 동안에는 앞의 것을 비운다 — 옛 틀린 번호로 인쇄하지 않게.
 * @param pick - 고른 묶음
 * @returns 묶음·불러오는 중·실패·다시 읽기
 */
export function useWrongBook(pick: WrongBookPick): WrongBookState {
  const [attempt, setAttempt] = useState(0);
  const [done, setDone] = useState<{ key: string; book: WrongBook | null } | null>(null);
  const query = pick ? `?year=${pick.year}&from=${pick.from}` : '';
  const key = `${attempt}${query}`;

  useEffect(() => {
    let alive = true;
    (async () => {
      let book: WrongBook | null = null;
      try {
        const body = await withDeadline(MINI_MOCK_REQUEST_TIMEOUT_MS, async (signal) => {
          const res = await authFetch(`/api/mini-mock/wrong-books${query}`, { signal });
          return res.ok ? (await res.json()) as { ok?: unknown; book?: unknown } : null;
        });
        book = body?.ok === true ? parseWrongBook(body.book) : null;
      } catch {
        book = null;
      }
      if (alive) setDone({ key, book });
    })();
    return () => { alive = false; };
  }, [key, query]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const current = done?.key === key ? done : null;
  return { book: current?.book ?? null, loading: current === null, failed: current !== null && current.book === null, reload };
}
