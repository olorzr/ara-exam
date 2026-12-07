'use client';

import { useCallback, useLayoutEffect, useRef, useState } from 'react';

/**
 * 인쇄 단추가 인쇄 **직전에** 판을 한 번 더 확인하게 한다 — 문제지 보기 화면 · 책 표지 · 책 내지가 같이 쓴다.
 *
 * ⚠️ 창을 보는 동안 다른 곳에서 고쳐지면 감시(창으로 돌아올 때·1분마다)가 알기 전까지 인쇄 단추가 열려 있다(코덱스 9·10R).
 *    그래서 단추는 `check` 를 기다렸다가 바뀌지 않았을 때만 `go` 를 부른다. 기다리는 동안은 `checking` 이 참이라
 *    단추를 잠근다(두 번 누르지 않게 — 잠금은 ref 라 같은 렌더 안의 두 번째 누름도 막는다).
 * ⚠️ `go` 는 기다리기 **전** 값이 아니라 **지금** 값(`latest`)을 받는다 — 그사이 그림·글꼴·판 잠금이 다시 걸릴 수 있다
 *    (코덱스 정지 게이트). 부르는 쪽은 `go` 안에서 그 값으로 잠금을 다시 본다.
 * ⚠️ 확인을 기다리는 사이 화면을 떠났거나(목록 링크) 다른 문서로 바뀌었으면 `go` 를 부르지 않는다(코덱스 74R — 늦게 끝난
 *    확인이 목록·다른 문제지 위에서 `window.print()` 를 불렀다). 누를 때의 `scope`(문서 id · 판)를 잡아 두고, 끝났을 때
 *    이 훅이 아직 붙어 있고 `scope` 가 그대로일 때만 잇는다. `scope` 를 안 주면 붙어 있는지만 본다.
 * 확인이 던지면 판단하지 않는다(감시 훅과 같은 규약 — 조회 실패로 인쇄를 영영 막지 않는다). Cmd/Ctrl+P 는 이 길을
 * 건너뛰어 감시와 인쇄물에 찍히는 안내가 맡는다.
 * @param check - 지금 판을 확인한다 — 바뀌었으면 true(감시 훅의 `check`)
 * @param latest - 기다린 뒤에 볼 지금 값(잠금 등)
 * @param scope - 지금 보고 있는 문서의 열쇠(문서 id · 판) — 확인 사이 바뀌면 인쇄하지 않는다
 * @returns 확인 중인가 · 확인한 뒤 인쇄하기
 */
export function useCheckedPrint<T>(check: () => Promise<boolean>, latest: T, scope?: string) {
  const [checking, setChecking] = useState(false);
  const busyRef = useRef(false);
  const latestRef = useRef(latest);
  const scopeRef = useRef(scope);
  const aliveRef = useRef(true);
  // 커밋과 함께 적는다 — 확인이 끝나는 마이크로태스크가 효과 전 옛 열쇠를 읽지 않게
  useLayoutEffect(() => { latestRef.current = latest; scopeRef.current = scope; });
  // 떼어질 때 **커밋 안에서** 내린다 — 효과 정리는 커밋 뒤 따로 돌아서, 화면 전환이 커밋된 뒤 그 정리 전에 확인이 끝나면
  // 아직 붙어 있는 것처럼 보였다(코덱스 75R)
  useLayoutEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const run = useCallback(async (go: (now: T) => void) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setChecking(true);
    const startScope = scopeRef.current;
    let changed = false;
    try {
      changed = await check();
    } catch {
      changed = false;
    } finally {
      busyRef.current = false;
      if (aliveRef.current) setChecking(false);
    }
    if (changed || !aliveRef.current || scopeRef.current !== startScope) return;
    go(latestRef.current);
  }, [check]);

  return { checking, run };
}
