'use client';

import { useEffect, useMemo, useState } from 'react';
import { fetchImageBlob } from '@/lib/auto-ingest/review-client';

/** 한 번에 받는 사진 수 — 쪽 사진·그림이 수십 장이어도 서버(sharp)를 몰아붙이지 않게 */
export const AUTHED_IMAGE_CONCURRENCY = 3;

/** 받을 사진 하나 */
export interface AuthedImageRequest { key: string; url: string }

/** 받은 결과 */
export interface AuthedImages {
  /** 열쇠 → blob 주소 */
  urls: Map<string, string>;
  /** 못 받은 열쇠 */
  failed: Set<string>;
  /** 아직 받는 중인가 */
  loading: boolean;
}

interface LoadState { sig: string; urls: Map<string, string>; failed: Set<string>; done: boolean }

const EMPTY: LoadState = { sig: '', urls: new Map(), failed: new Set(), done: true };

/**
 * 로그인이 필요한 사진들을 받아 blob 주소로 — `<img src>` 에는 Bearer 를 실을 수 없어서다.
 * 목록이 바뀌거나 화면을 떠나면 받던 것을 끊고 주소를 돌려준다(메모리 새는 것을 막는다).
 * @param requests - 받을 사진들(같은 목록이면 다시 받지 않는다)
 * @returns 받은 주소·실패·받는 중
 */
export function useAuthedImages(requests: readonly AuthedImageRequest[]): AuthedImages {
  const sig = useMemo(() => requests.map((r) => `${r.key}\u0000${r.url}`).join('\u0001'), [requests]);
  const [state, setState] = useState<LoadState>(EMPTY);

  useEffect(() => {
    if (sig === '') return undefined;
    const items = sig.split('\u0001').map((line) => {
      const [key, url] = line.split('\u0000');
      return { key, url };
    });
    const controller = new AbortController();
    const made: string[] = [];
    const urls = new Map<string, string>();
    const failed = new Set<string>();
    let next = 0;
    const publish = (done: boolean) => {
      if (!controller.signal.aborted) setState({ sig, urls: new Map(urls), failed: new Set(failed), done });
    };
    const worker = async () => {
      while (next < items.length && !controller.signal.aborted) {
        const item = items[next++];
        const blob = await fetchImageBlob(item.url, controller.signal);
        if (controller.signal.aborted) return;
        if (blob && typeof URL.createObjectURL === 'function') {
          const objectUrl = URL.createObjectURL(blob);
          made.push(objectUrl);
          urls.set(item.key, objectUrl);
        } else {
          failed.add(item.key);
        }
        publish(false);
      }
    };
    const workers = Array.from({ length: Math.min(AUTHED_IMAGE_CONCURRENCY, items.length) }, worker);
    void Promise.all(workers).then(() => publish(true));
    return () => {
      controller.abort();
      for (const u of made) URL.revokeObjectURL(u);
    };
  }, [sig]);

  if (sig === '') return { urls: EMPTY.urls, failed: EMPTY.failed, loading: false };
  if (state.sig !== sig) return { urls: EMPTY.urls, failed: EMPTY.failed, loading: true };
  return { urls: state.urls, failed: state.failed, loading: !state.done };
}
