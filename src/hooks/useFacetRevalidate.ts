'use client';

import { useEffect, useRef, useState } from 'react';
import { ARCHIVE_FACETS_TTL_MS } from '@/lib/problem-bank/facets-cache';

/**
 * 열린 화면이 패싯을 다시 읽는 간격 — 탭 캐시 유효 시간보다 조금 길게 잡아 다시 읽을 때 캐시가 이미 지나 있게 한다.
 */
export const FACETS_REVALIDATE_MS = ARCHIVE_FACETS_TTL_MS + 5_000;

/**
 * 열어 둔 문제 은행·문제지 조합 화면이 패싯(트리·출처 칸)을 주기적으로 다시 읽게 하는 세대 번호.
 *
 * ⚠️ 서버 캐시는 pg_cron 이 1~2분 뒤에 갱신하고(sql/121), 이 탭의 캐시는 5분이다. 화면은 열 때 한 번만 읽어서,
 *    그대로 두면 열린 동안 새 문항·고친 태그가 트리에 안 들고, 고친 직후 다시 읽어 옛 서버 값을 탭 캐시에 다시 넣은
 *    경우나 읽기가 실패한 경우에도 화면을 닫을 때까지 그 상태로 남는다(코덱스 sql/121 2R). 그래서 보이는 동안은
 *    `FACETS_REVALIDATE_MS` 마다, 숨겼다 돌아오면 그 간격이 지났을 때 번호를 올린다 — 쓰는 쪽이 이 번호로 다시 읽는다.
 *    숨긴 탭에서는 묻지 않는다.
 * @returns 다시 읽을 때마다 1씩 오르는 번호
 */
export function useFacetRevalidate(): number {
  const [seq, setSeq] = useState(0);
  const lastRef = useRef(0);

  useEffect(() => {
    lastRef.current = Date.now();
    const bump = () => {
      lastRef.current = Date.now();
      setSeq((n) => n + 1);
    };
    const onTick = () => {
      if (document.visibilityState === 'visible') bump();
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastRef.current >= FACETS_REVALIDATE_MS) bump();
    };
    const timer = window.setInterval(onTick, FACETS_REVALIDATE_MS);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return seq;
}
