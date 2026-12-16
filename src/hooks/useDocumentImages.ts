'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

/** 문서 안 그림의 상태 */
interface DocumentImages {
  /** 그림을 다 받고 그 크기로 다시 잰 뒤인가 */
  settled: boolean;
  /** 받지 못한 그림 주소(`src` 에 적힌 그대로, 잴 때와 쪽에 두 번 놓인 그림도 한 번) */
  failed: readonly string[];
}

/** 다 온 뒤 기다리는 프레임 수 */
const SETTLE_FRAMES = 2;

const NONE: readonly string[] = [];
const WAITING: DocumentImages = { settled: false, failed: NONE };

/** 검사를 마친 그림 하나 — 요소나 주소가 달라지면 다른 그림이다 */
interface CheckedImage { img: HTMLImageElement; src: string }

/**
 * 지금 놓인 그림이 검사를 마친 그 그림들 그대로이고 모두 왔는가 — 이미 받은 그림으로 바뀐 직후에도 거짓이다(코덱스 r108)
 * @param root - 문서를 감싼 요소
 * @param checked - 마지막 검사가 본 그림들
 * @returns 문서가 없으면 거짓
 */
function unchangedAndLoaded(root: RefObject<HTMLElement | null>, checked: readonly CheckedImage[]): boolean {
  if (root.current === null) return false;
  const images = [...root.current.querySelectorAll('img')];
  return images.length === checked.length && images.every((img, i) =>
    img === checked[i].img && img.src === checked[i].src && img.complete && img.naturalWidth > 0);
}

/**
 * **화면에 놓인 문서의 `<img>`** 가 다 왔는지 본다(코덱스 미니모의 r105) — 미리 받아 본 URL 이라도 브라우저가 그 응답을
 * 다시 쓰지 않으면 문서의 그림이 따로 늦거나 실패한다.
 *
 * 다 온 뒤 두 프레임을 기다린다 — 쪽 나누기 엔진(`useA4Pagination`)이 그림 크기로 다시 재는 일을 다음 프레임에 한다.
 * @param root - 문서를 감싼 요소
 * @param round - 문서 차례. 바뀌면 처음부터 본다(앞 문서의 결과를 새 문서에 쓰지 않는다)
 * @param active - 그림을 다 건넨 문서인가
 * @param timeoutMs - 이만큼 지나도 안 온 그림은 실패로 센다
 * @returns 상태, 다시 보기(배치가 바뀌어 그림 요소가 새로 생겼을 때 부른다), 지금 이 순간의 답(화면이 다시 그려지기 전에도 맞다 —
 *   단추를 누른 순간 묻는다)
 */
export function useDocumentImages(
  root: RefObject<HTMLElement | null>, round: number, active: boolean, timeoutMs: number,
): DocumentImages & { recheck: () => void; settledNow: () => boolean } {
  const [state, setState] = useState({ round: -1, checks: -1, ...WAITING });
  const [checks, setChecks] = useState(0);
  // 기한은 문서마다 한 번 — 다시 볼 때(배치·다른 그림의 load)마다 새로 세면 실패로 낸 그림이 도로 '기다리는 중' 이 되어
  // [다시 시도]가 사라진다. 상태가 아니라 ref 다 — 기한이 지났다고 이미 다 온 문서를 다시 검사하면 확인 단추가 잠깐 잠긴다(코덱스 r141)
  const lateRound = useRef<number | null>(null);
  /** 마지막 검사를 마친 그림들(안 끝났으면 null) — 상태와 달리 그 자리에서 바뀐다 */
  const checkedRef = useRef<CheckedImage[] | null>(null);
  const recheck = useCallback(() => {
    checkedRef.current = null;
    setChecks((n) => n + 1);
  }, []);
  const settledNow = useCallback(() => checkedRef.current !== null && unchangedAndLoaded(root, checkedRef.current), [root]);

  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => {
      lateRound.current = round;
      if ([...(root.current?.querySelectorAll('img') ?? [])].some((img) => !img.complete)) recheck();
    }, timeoutMs);
    return () => clearTimeout(timer);
  }, [root, round, active, timeoutMs, recheck]);

  useEffect(() => {
    const element = root.current;
    if (!active || !element) return;
    let frame = 0;
    const report = (next: DocumentImages) => {
      checkedRef.current = next.settled
        ? [...element.querySelectorAll('img')].map((img) => ({ img, src: img.src })) : null;
      setState((prev) => (prev.round === round && prev.checks === checks && prev.settled === next.settled && prev.failed.join('\n') === next.failed.join('\n')
        ? prev : { round, checks, ...next }));
    };
    // frames = 다 온 뒤 더 기다릴 프레임 수 — 프레임마다 지금 놓인 그림을 다시 읽는다(그 사이 엔진이 그림을 새로 놓을 수 있다)
    const look = (frames: number) => {
      cancelAnimationFrame(frame);
      const images = [...element.querySelectorAll('img')];
      const failed = [...new Set(images.filter((img) => (img.complete ? img.naturalWidth === 0 : lateRound.current === round)).map((img) => img.getAttribute('src') ?? ''))];
      if (failed.length > 0 || images.some((img) => !img.complete)) report({ settled: false, failed });
      else if (frames === 0) report({ settled: true, failed: NONE });
      else {
        // 이미 받아 둔 그림으로 바뀌어도 다시 잴 때까지는 닫는다 — 앞 배치의 '다 됨' 을 새 그림에 쓰지 않게
        report({ settled: false, failed: NONE });
        frame = requestAnimationFrame(() => look(frames - 1));
      }
    };
    const restart = () => look(SETTLE_FRAMES);
    restart();
    // 쪽을 다시 나누면 그림 요소가 새로 생긴다
    const observer = new MutationObserver(restart);
    observer.observe(element, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
    // load·error 는 위로 올라오지 않아 내려가는 길에서 듣는다
    element.addEventListener('load', restart, true);
    element.addEventListener('error', restart, true);
    return () => {
      checkedRef.current = null;
      cancelAnimationFrame(frame);
      observer.disconnect();
      element.removeEventListener('load', restart, true);
      element.removeEventListener('error', restart, true);
    };
  }, [root, round, active, checks]);

  const current = active && state.round === round ? state : WAITING;
  // 다시 보기를 청한 순간부터 닫는다 — 실패 목록은 새 결과가 올 때까지 남긴다([다시 시도]가 깜빡이지 않게)
  return { settled: current.settled && state.checks === checks, failed: current.failed, recheck, settledNow };
}
