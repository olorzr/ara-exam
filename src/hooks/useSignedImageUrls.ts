'use client';

import { useCallback, useEffect, useState } from 'react';
import { SIGN_TTL_SECONDS, signProblemFiles } from '@/lib/problem-bank/storage';
import { withDeadline } from '@/lib/with-deadline';

/** 서명이 끝나기 이만큼 전에 새로 받는다 */
const RENEW_BEFORE_MS = 5 * 60_000;
/** 새로 받을 때가 됐는지 보는 간격 — 맥이 잠든 동안 멈춘 긴 타이머를 믿지 않고 시각으로 본다 */
const RENEW_CHECK_MS = 60_000;

/**
 * 지금 청한 서명을 새로 받을 시각
 * @returns 만료 5분 전(밀리초 시각)
 */
function renewTime(): number {
  return Date.now() + SIGN_TTL_SECONDS * 1000 - RENEW_BEFORE_MS;
}

/** 서명 결과와 그 상태 */
export interface SignedImages {
  /** 경로 → 서명 URL */
  urls: Map<string, string>;
  /** 아직 받아 오는 중인가 */
  loading: boolean;
  /**
   * 서명을 받지 못한 경로.
   *
   * ⚠️ 비어 있지 않으면 그 자리의 내용이 **빠진 채로 인쇄된다.**
   *    호출부는 이걸 사람에게 보여 주고 인쇄를 막아야 한다(코덱스 리뷰 7R).
   */
  missing: string[];
  /** 다시 시도한 번호 — 같은 URL 을 다시 받아도 그림을 새로 확인하게(`useImagesReady`) */
  attempt: number;
  /** 다시 시도 */
  reload: () => void;
}

/**
 * 경로 목록 → 순서·중복과 무관한 열쇠 글자.
 * ⚠️ 훅 밖에 둔다 — 안에서 `.sort()` 로 만들면 React Compiler 가 '바뀔 수 있는 값' 으로 보고
 *    그 값을 쓰는 `useMemo` 를 포기한다(`react-hooks/preserve-manual-memoization`, 코덱스 4R).
 * @param paths - 버킷 기준 경로들
 * @returns `'a|b'` (없으면 `''`)
 */
function pathsKey(paths: readonly string[]): string {
  return [...new Set(paths.filter(Boolean))].sort().join('|');
}

/** 바라는 경로가 없을 때 내주는 지도 — 렌더마다 새 지도를 만들지 않으려고 하나를 돌려 쓴다 */
const EMPTY_URLS: Map<string, string> = new Map();

/**
 * 받아 둔 지도에서 **지금 바라는 경로만** 남긴다.
 *
 * `useMemo` 로 거르지 않는다 — React Compiler 린트가 그 기억을 지킬 수 없다고 거부한다(코덱스 4R).
 * 대신 **참조를 아낀다**: 지도가 이미 바라는 경로만 담고 있으면(평소) 그 지도를 그대로, 아무것도
 * 안 바라면 늘 같은 빈 지도를 내준다. 새 지도는 바라는 경로가 줄어 다시 서명하는 짧은 틈에만 생기고,
 * 그 지도도 훅이 상태로 들고 있어 렌더마다 바뀌지 않는다.
 * @param urls - 마지막으로 받아 둔 지도
 * @param wanted - 지금 바라는 경로들
 * @returns 바라는 경로만 담은 지도
 */
function onlyWanted(urls: Map<string, string>, wanted: readonly string[]): Map<string, string> {
  if (wanted.length === 0) return EMPTY_URLS;
  const want = new Set(wanted);
  if ([...urls.keys()].every((path) => want.has(path))) return urls;
  return new Map([...urls].filter(([path]) => want.has(path)));
}

/**
 * Storage 경로들의 서명 URL 을 **한 번에** 받아 둔다.
 *
 * 버킷이 비공개라 경로만으로는 못 그린다. 인쇄 화면은 수십 장을 쓰므로
 * 낱개로 서명하면 왕복이 그만큼 늘어난다.
 *
 * 서명 URL 은 만료되므로 **DB 에 저장하지 않는다** — 화면이 열릴 때마다 새로 받는다.
 * @param paths - 버킷 기준 경로들
 * @param timeoutMs - 서명을 기다릴 기한. 넘기면 못 받은 것(`missing`)으로 내 [다시 시도]가 나오고, 다시 시도하는 동안도 `loading` 이다.
 *   서명이 만료되기 전에 스스로 새로 받는다(오래 열어 둔 화면, 코덱스 미니모의 r104). 안 주면 끝날 때까지 기다린다
 * @param bucket - 버킷 — 비공개 보관함 그림만 넘긴다. 화면이 사는 동안 바뀌지 않는 값이어야 한다
 * @returns 서명 결과와 상태
 */
export function useSignedImageUrls(paths: string[], timeoutMs?: number, bucket?: string): SignedImages {
  const [urls, setUrls] = useState<Map<string, string>>(new Map());
  const [loaded, setLoaded] = useState({ key: '', attempt: 0, renewAt: 0 });
  const [attempt, setAttempt] = useState(0);

  // 배열은 렌더마다 새 참조라 그대로 의존성에 넣으면 무한 루프가 된다
  const key = pathsKey(paths);
  const wanted = key ? key.split('|') : [];

  // ⚠️ 돌려주는 지도는 **지금 바라는 경로만** 담는다(코덱스 2R). 받아 둔 지도를 그대로 내주면
  //    바라는 경로가 줄었을 때(문제지에서 구역을 빼 그림이 필요 없어졌다) 옛 URL 이 남아, 그걸로
  //    로딩을 확인하는 쪽(`useImagesReady`)이 인쇄하지도 않을 그림의 실패로 단추를 잠근다.
  // ⚠️ 참조는 받은 지도·바라는 경로가 바뀔 때만 바뀐다 — 렌더마다 새 지도면 그것을 다시 쪼개기 열쇠로 쓰는 인쇄 화면이
  //    다시 재서 부모를 다시 그리고, 또 새 지도를 받아 끝없이 돈다(2026-11-06 코덱스 3R, 쪼개기 `resetKey`)
  const [shown, setShown] = useState({ from: urls, key, map: onlyWanted(urls, wanted) });
  let current = shown.map;
  if (shown.from !== urls || shown.key !== key) {
    current = onlyWanted(urls, wanted);
    setShown({ from: urls, key, map: current });
  }

  useEffect(() => {
    // 필요한 이미지가 없으면 아무것도 하지 않는다.
    // (아래 loading 판정이 `key === ''` 를 이미 '다 됐다'로 보므로 state 를 건드릴 필요가 없다)
    if (!key) return;

    let alive = true;
    // 만료는 서명을 청한 때부터 센다 — 응답 뒤에 맥이 잠들어도 새로 받을 때가 밀리지 않게(코덱스 미니모의 r105)
    const renewAt = timeoutMs === undefined ? 0 : renewTime();
    const sign = () => (bucket ? signProblemFiles(key.split('|'), bucket) : signProblemFiles(key.split('|')));
    (timeoutMs === undefined ? sign() : withDeadline(timeoutMs, sign).catch(() => new Map<string, string>()))
      .then((map) => {
        if (!alive) return;
        setUrls(map);
      })
      .finally(() => {
        if (alive) setLoaded({ key, attempt, renewAt });
      });
    return () => {
      alive = false;
    };
  }, [key, attempt, timeoutMs, bucket]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  // 로딩을 state 로 두고 효과에서 켜면 렌더가 한 번 더 돈다.
  // '무엇을 이미 받아 왔는가'만 기억하고 로딩은 파생한다
  // 기한을 준 화면은 다시 시도하는 동안도 받는 중이다 — 새 서명이 오기 전에 옛 URL 로 확인을 끝내지 않게(코덱스 미니모의 r100).
  // 기한이 없는 화면은 예전 그대로 경로만 본다(멈춘 재서명이 화면을 잠그지 않게)
  const resigning = timeoutMs !== undefined && loaded.attempt !== attempt;
  const loading = key !== '' && (loaded.key !== key || resigning);

  useEffect(() => {
    if (timeoutMs === undefined || key === '' || loading) return;
    const renew = () => { if (Date.now() >= loaded.renewAt) reload(); };
    const first = setTimeout(renew, 0);
    const timer = setInterval(renew, RENEW_CHECK_MS);
    window.addEventListener('focus', renew);
    document.addEventListener('visibilitychange', renew);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      window.removeEventListener('focus', renew);
      document.removeEventListener('visibilitychange', renew);
    };
  }, [timeoutMs, key, loading, loaded.renewAt, reload]);

  const missing = loading ? [] : wanted.filter((path) => !current.has(path));

  return { urls: current, loading, missing, attempt, reload };
}
