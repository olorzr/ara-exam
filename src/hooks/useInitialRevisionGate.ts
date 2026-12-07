'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * 열 때의 판 확인 — 앞선 첫 읽기(OMR 카드 · 반영 대기)가 **다 끝난 뒤에** 문제지 판을 한 번 확인하고, 그때까지 true 를 돌려준다.
 *
 * 화면이 판 A 를 읽은 뒤 다른 탭이 판 B 를 저장하고 학원 성적에 보내면 반영 대기 표시는 이미 지워져 있다. 판 확인을 첫 읽기들과
 * 함께 돌리면 '그대로(A)' 로 먼저 끝난 뒤 B 가 저장 · 반영되고, 늦게 끝난 반영 대기 읽기가 지워진 표시를 봐 A 가 풀렸다
 * (코덱스 29R). 첫 읽기들이 끝난 뒤의 확인이면 그 사이의 저장은 판이 바뀐 것으로 잡힌다(그 뒤는 판 감시가 맡는다).
 * 확인 결과는 부르는 쪽 판 감시가 그린다(바뀌었으면 다른 곳에서 고쳐졌다는 안내). 못 확인하거나 기한(판 확인의 8초)이면
 * 그대로 푼다 — 조회 실패로 인쇄를 영영 막지 않는다.
 * @param key - 확인할 대상(문제지 · 카드). null 이면 확인하지 않는다(OMR 문제지가 아니다)
 * @param ready - 앞선 첫 읽기가 다 끝났다
 * @param checkRevision - 판 확인 — 보기 화면은 `revisionAfterCardReads` 로 넘겨 판을 보는 사이 시작한 카드 읽기(창 복귀)까지
 *   기다린다(코덱스 30R). 결과 값은 보지 않는다(끝났다는 사실만)
 * @returns 아직 열 때의 판 확인이 안 끝났다
 */
export function useInitialRevisionGate(
  key: string | null,
  ready: boolean,
  checkRevision: () => Promise<unknown>,
): boolean {
  const [doneFor, setDoneFor] = useState<string | null>(null);
  const checkRef = useRef(checkRevision);
  useEffect(() => { checkRef.current = checkRevision; });

  useEffect(() => {
    if (!key || !ready || doneFor === key) return undefined;
    let alive = true;
    void checkRef.current().catch(() => null).then(() => { if (alive) setDoneFor(key); });
    return () => { alive = false; };
  }, [key, ready, doneFor]);

  return key !== null && doneFor !== key;
}
