import { useCallback, useLayoutEffect, useRef } from 'react';

/** 지금 떠 있는 화면의 '열기' — 알림은 그 알림을 띄운 화면보다 오래 남는다 */
const live: { open: ((id: string) => void) | null } = { open: null };

/**
 * 알림의 [열기] 단추가 부를 함수. 누를 때 **지금 떠 있는** 화면의 `open` 으로 연다 — 알림을 띄운 화면을 떠났다가 돌아온 뒤에 눌러도 새 화면이
 * 그 이동을 알아야 이동하는 동안 단추를 잠근다(코덱스 r93). 화면이 없으면(다른 페이지) `openElsewhere`.
 */
export function useOpenFromNotice(open: (id: string) => void, openElsewhere: (id: string) => void): (id: string) => void {
  const latest = useRef(open);
  useLayoutEffect(() => { latest.current = open; });
  useLayoutEffect(() => {
    const mine = (id: string) => latest.current(id);
    live.open = mine;
    return () => { if (live.open === mine) live.open = null; };
  }, []);
  return useCallback((id: string) => (live.open ?? openElsewhere)(id), [openElsewhere]);
}
