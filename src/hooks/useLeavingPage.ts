import { useEffect, useState, type RefObject } from 'react';

/** 주소를 견주는 열쇠 — 경로 + 풀어 읽은 쿼리 전체. 링크 판정과 잠금 해제가 같은 것을 쓴다(코덱스 r91 — `?set=` → 쿼리 없음) */
export function locationKeyOf(pathname: string, search: string | URLSearchParams): string {
  return `${pathname}?${new URLSearchParams(search).toString()}`;
}

/** 지금 탭을 옮기는 링크 누르기면 다른 주소('away')·지금 주소('here', #만 다름 포함), 새 탭(보조 키·가운데 단추·target)·내려받기면 null */
function destinationOf(event: MouseEvent, link: HTMLAnchorElement): 'away' | 'here' | null {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  if (link.hasAttribute('download') || (link.target && link.target !== '_self')) return null;
  const here = window.location;
  const same = link.origin === here.origin
    && locationKeyOf(link.pathname, link.search) === locationKeyOf(here.pathname, here.search);
  return same ? 'here' : 'away';
}

/**
 * 다른 화면으로 떠나는 중인가 — 링크를 누르면 목적지를 불러오는 동안 주소도 화면도 그대로라, 그 사이 시작한 일의 늦은 응답이
 * 이동을 밀어낼 수 있다(코덱스 r87·r89). 누른 때부터 주소가 바뀌거나(`locationKey`) 이 화면에서 다시 고를 때(`stay`)까지 참이다.
 * @param rootRef - 이 화면의 바깥 상자
 * @param onAway - 화면 밖이나 이 탭을 옮기는 링크를 누르거나 뒤로·앞으로 갈 때마다 부른다(이미 보낸 요청이 화면을 옮기지 않게 하는 데 쓴다). 안 바뀌는 함수여야 한다
 * @param locationKey - 화면에 적용된 주소(`locationKeyOf` — 쿼리를 빠짐없이)
 */
export function useLeavingPage(
  rootRef: RefObject<HTMLElement | null>, onAway: () => void, locationKey: string,
): { away: boolean; stay: () => void } {
  const [away, setAway] = useState(false);
  const [shownKey, setShownKey] = useState(locationKey);
  if (shownKey !== locationKey) {
    setShownKey(locationKey);
    setAway(false);
  }
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const link = target.closest<HTMLAnchorElement>('a[href]');
      if (!link) {
        if (!rootRef.current?.contains(target)) onAway();
        return;
      }
      // 새 탭·내려받기는 이 화면을 그대로 둔다 — 알리지도 않는다(코덱스 r115)
      const to = destinationOf(event, link);
      if (!to) return;
      onAway();
      // 떠나다가 지금 주소의 링크를 누르면 앞선 이동이 취소되고 주소는 그대로다 — 잠금을 푼다(코덱스 r90)
      setAway(to === 'away');
    };
    // 뒤로 가기 저장(bfcache)에서 되살아난 화면은 떠나는 중이 아니다
    const onShow = (event: PageTransitionEvent) => { if (event.persisted) setAway(false); };
    // 뒤로·앞으로 가기 — A → B → A 로 주소가 처음 값으로 돌아와도 그 사이 옮겨 간 것이다(코덱스 r133). 돌아온 주소가 화면의 주소면
    //   열쇠가 안 바뀌어 저절로 안 풀리니 여기서 푼다(r134)
    const onHistory = () => {
      onAway();
      setAway(locationKeyOf(window.location.pathname, window.location.search) !== locationKey);
    };
    document.addEventListener('click', onClick, true);
    window.addEventListener('pageshow', onShow);
    window.addEventListener('popstate', onHistory);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('pageshow', onShow);
      window.removeEventListener('popstate', onHistory);
    };
  }, [rootRef, onAway, locationKey]);
  return { away, stay: () => setAway(false) };
}
