'use client';

import { useEffect, useState } from 'react';
import { fetchIsMiniMockPaper } from '@/lib/mini-mock/paper-identity';

/** 문제지가 확정한 미니 모의고사 것인가 — 묻는 중 · 못 물음 · 보통 문제지 · 미니 모의고사 */
export type MiniMockIdentity = 'checking' | 'unknown' | 'regular' | 'miniMock';

/**
 * 고치기 화면이 문제지를 읽는 동안 함께 묻는다(코덱스 r155 — 작업 칸이 열린 뒤에 물으면 안내가 늦는다)
 * @param paperId - 문제지 id
 * @returns 지금 이 문제지의 답(다른 문제지의 답은 내주지 않는다)
 */
export function useMiniMockIdentity(paperId: string): MiniMockIdentity {
  const [answer, setAnswer] = useState<{ paperId: string; identity: MiniMockIdentity } | null>(null);
  useEffect(() => {
    let alive = true;
    void fetchIsMiniMockPaper(paperId).then((yes) => {
      if (alive) setAnswer({ paperId, identity: yes === null ? 'unknown' : yes ? 'miniMock' : 'regular' });
    });
    return () => { alive = false; };
  }, [paperId]);
  return answer?.paperId === paperId ? answer.identity : 'checking';
}
