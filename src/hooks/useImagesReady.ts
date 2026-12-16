'use client';

import { useEffect, useState } from 'react';

/** 실제 이미지 로딩 상태 */
export interface ImagesReady {
  /** 아직 받아 오는 중인가 */
  loading: boolean;
  /** 끝내 못 받은 URL — 있으면 그 자리가 깨진 채 인쇄된다 */
  failed: string[];
}

/**
 * 인쇄 전에 이미지를 **미리 받아 두고** 실제로 그려지는지 확인한다.
 *
 * ⚠️ 서명 URL 을 받았다고 그림이 뜨는 것은 아니다 — 그 뒤의 요청이 실패하면
 *    (네트워크 끊김·만료·객체 없음) 깨진 이미지가 그대로 인쇄된다.
 *    이미지로 출제한 문항은 그 그림이 본문 전체라 문항이 통째로 사라지는 셈이다
 *    (코덱스 리뷰 11R). 브라우저가 캐시하므로 미리 받아 두는 비용은 사실상 없다.
 * @param urls - 확인할 이미지 URL
 * @param timeoutMs - 그림마다 기다릴 기한. 응답이 멈춘 그림은 못 받은 것으로 친다. 안 주면 끝날 때까지 기다린다
 * @param attempt - 다시 시도한 번호(`useSignedImageUrls`) — 오르면 URL 이 그대로여도 다시 받아 본다(코덱스 미니모의 r99)
 * @returns 로딩·실패 상태
 */
export function useImagesReady(urls: string[], timeoutMs?: number, attempt = 0): ImagesReady {
  const [doneKey, setDoneKey] = useState('');
  const [failed, setFailed] = useState<string[]>([]);

  const list = [...new Set(urls.filter(Boolean))].sort().join('|');
  const key = list && `${attempt}|${list}`;

  useEffect(() => {
    if (!key) return;
    let alive = true;
    const cancels: (() => void)[] = [];

    Promise.all(key.split('|').slice(1).map((url) => new Promise<string | null>((resolve) => {
      const img = new window.Image();
      img.onload = () => resolve(null);
      img.onerror = () => resolve(url);
      img.src = url;
      if (timeoutMs === undefined) return;
      // 기한이 지나거나 이 확인을 그만두면 요청도 놓는다 — 멈춘 요청이 남으면 같은 URL 의 다시 시도가 거기에 묶인다(코덱스 미니모의 r101)
      const release = () => {
        clearTimeout(timer);
        img.onload = img.onerror = null;
        img.removeAttribute('src');
        resolve(url);
      };
      const timer = setTimeout(release, timeoutMs);
      img.onload = () => { clearTimeout(timer); resolve(null); };
      img.onerror = () => { clearTimeout(timer); resolve(url); };
      cancels.push(release);
    }))).then((results) => {
      if (!alive) return;
      setFailed(results.filter((r): r is string => r !== null));
      setDoneKey(key);
    });

    return () => {
      alive = false;
      cancels.forEach((cancel) => cancel());
    };
  }, [key, timeoutMs]);

  // ⚠️ 실패 목록은 **지금 확인하는 묶음의 결과일 때만** 내준다(코덱스 2R). 확인할 것이 줄거나
  //    사라지면(문제지에서 구역을 빼 그 그림을 안 찍는다) 옛 실패가 남아 인쇄 단추가 영영 잠긴다.
  //    새 묶음을 확인하는 동안에는 `loading` 이 참이라 그 사이 빈 목록이어도 단추는 잠겨 있다
  const current = key !== '' && doneKey === key;
  return { loading: key !== '' && doneKey !== key, failed: current ? failed : [] };
}
