'use client';

import { useSyncExternalStore } from 'react';
import { areFontsReady, loadingFontFaces, type FontFaceFilter } from '@/lib/print/fonts-ready';

/** 받는 중일 때 목록을 다시 보는 간격(ms) — 꺼 둔 글꼴이 목록에서 빠지는 일에는 알림이 없다 */
const LOADING_RECHECK_MS = 500;

function fontSet(): FontFaceSet | null {
  if (typeof document === 'undefined') return null;
  return document.fonts ?? null;
}

/**
 * 문서 하나에 감시 하나 — 구독하는 훅이 몇 개든(답지의 표마다, 측정 사본·낱장 사본) 이벤트 등록·다시 보기 타이머는 하나다.
 * 알리는 동안에는 목록을 한 번만 훑어 구독자들이 나눠 쓴다(`scanned`) — 코덱스 11R
 */
const listeners = new Set<() => void>();
let watched: FontFaceSet | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
/** 알리는 동안만 쓰는 훑은 결과 — 그리는 중에는 늘 새로 훑는다 */
let scanned: { faces: FontFace[] | null } | null = null;

function stopTimer(): void {
  if (timer === null) return;
  clearInterval(timer);
  timer = null;
}

function notify(): void {
  scanned = { faces: loadingFontFaces() };
  try {
    listeners.forEach((listener) => listener());
  } finally {
    scanned = null;
  }
}

/** 받는 동안만 짧게 다시 본다 — 시트를 꺼서(`useLookFonts`) 멈춘 글꼴이 목록에서 빠져도 전체 상태는 'loading' 그대로이고
 *  이벤트도 없다(크롬 실측). 받기가 끝나면 멈춘다 */
function watchLoading(): void {
  const fonts = watched;
  if (!fonts || timer !== null || fonts.status !== 'loading') return;
  timer = setInterval(() => {
    if (fonts.status !== 'loading') stopTimer();
    notify();
  }, LOADING_RECHECK_MS);
}

function handleFontsEvent(): void {
  watchLoading();
  notify();
}

const EVENTS = ['loading', 'loadingdone', 'loadingerror'] as const;

function subscribe(onChange: () => void): () => void {
  const fonts = fontSet();
  if (!fonts || typeof fonts.addEventListener !== 'function') return () => {};
  listeners.add(onChange);
  if (watched !== fonts) {
    detach();
    watched = fonts;
    EVENTS.forEach((e) => fonts.addEventListener(e, handleFontsEvent));
  }
  watchLoading();
  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0) detach();
  };
}

function detach(): void {
  stopTimer();
  const fonts = watched;
  watched = null;
  EVENTS.forEach((e) => fonts?.removeEventListener(e, handleFontsEvent));
}

/** 받는 중인 글꼴 — 알리는 중이면 나눠 쓰는 훑은 결과 */
function currentLoading(): FontFace[] | null {
  return scanned ? scanned.faces : loadingFontFaces();
}

function readyFor(wanted?: FontFaceFilter): boolean {
  if (!scanned) return areFontsReady(wanted);
  const { faces } = scanned;
  return faces !== null && !faces.some((face) => !wanted || wanted(face));
}

const allReady = () => readyFor();

/**
 * 문서의 웹 글꼴이 **지금** 다 와 있는가 — 책 내지의 쪽 수를 믿어도 되는 때를 가린다.
 *
 * 글꼴이 바뀌면 줄바꿈이 바뀌어 엔진이 다시 재고 쪽 수가 달라진다. 한글 글꼴은 글자가 처음 그려질 때 그 조각을
 * 받으므로, 처음에 다 왔어도 **장 본문이 나중에 그려지며 또 받는다**(코덱스 1R). 그래서 한 번 왔다고 굳히지 않고
 * `document.fonts` 의 loading·loadingdone 마다 다시 읽는다 — 받는 동안은 false 다. 판정은 목록에 받는 중인 글꼴이
 * 있는가다(`areFontsReady` — 꺼 둔 디자인 글꼴이 남긴 전체 상태에 묶이지 않는다).
 * `document.fonts` 가 없으면(옛 브라우저·테스트) 왔다고 본다.
 * @returns 지금 받는 글꼴이 없으면 true
 */
export function useDocumentFontsReady(): boolean {
  return useSyncExternalStore(subscribe, allReady, () => true);
}

/**
 * 고른 글꼴만 다 와 있는가 — 웹 글꼴을 거의 안 쓰는 문서(시험지 디자인의 대체 글꼴)가 제가 쓰는 글꼴(옛한글)만
 * 기다릴 때. 고른 것이 없으면(`null`) 늘 참이라 다시 그리는 일이 없다.
 * @param wanted - 기다릴 글꼴을 고르는 함수(모듈 상수로 — 참조가 안정적이어야 한다). null 이면 보지 않는다
 * @returns 고른 글꼴 중 받는 것이 없으면 true
 */
export function useFontsReadyFor(wanted: FontFaceFilter | null): boolean {
  return useSyncExternalStore(
    subscribe,
    () => (wanted ? readyFor(wanted) : true),
    () => true,
  );
}

/**
 * 기다릴 글꼴이 다 와 있는가 — 고른 것이 있으면 그것만, 없으면(`null`) 전부. 표가 든 해설 사본(`FitTablesHtml`)처럼 사본마다
 * 붙는 곳이 한 번만 구독하게 한다 — 전부·고른 것을 둘 다 구독하면 쓰지 않는 쪽이 바뀔 때도 다시 그렸다(코덱스 마지막 라운드 14).
 * @param wanted - 기다릴 글꼴을 고르는 함수(모듈 상수로). null 이면 모든 글꼴
 * @returns 기다릴 글꼴 중 받는 것이 없으면 true
 */
export function useFontsReadyWithin(wanted: FontFaceFilter | null): boolean {
  return useSyncExternalStore(subscribe, () => (wanted ? readyFor(wanted) : allReady()), () => true);
}

/** 고른 글꼴 중 못 받은(error) 것이 목록에 있는가 */
function failedFor(wanted: FontFaceFilter): boolean {
  const fonts = fontSet();
  if (!fonts || typeof fonts.forEach !== 'function') return false;
  let failed = false;
  fonts.forEach((face) => {
    if (face.status === 'error' && wanted(face)) failed = true;
  });
  return failed;
}

/**
 * 고른 글꼴 중 못 받은 것이 있는가 — 시험지 디자인이 제 글꼴 조각 하나라도 못 받으면 디자인째 대체 글꼴로 바꿀 때
 * (`useLookFonts`, 코덱스 16·17R). 고른 것이 없으면(`null`) 늘 거짓이다. 꺼 둔 시트의 글꼴은 목록에서 빠진다.
 * @param wanted - 볼 글꼴을 고르는 함수(모듈 상수로). null 이면 보지 않는다
 * @returns 못 받은 글꼴이 있으면 true
 */
export function useFontFailed(wanted: FontFaceFilter | null): boolean {
  return useSyncExternalStore(subscribe, () => (wanted ? failedFor(wanted) : false), () => false);
}

/** 목록에 받는 글꼴이 없는데 전체 상태만 'loading' 으로 남았는가 */
function readyPromiseStuck(): boolean {
  const fonts = fontSet();
  if (!fonts || fonts.status !== 'loading') return false;
  const faces = currentLoading();
  return faces !== null && faces.length === 0;
}

/**
 * 글꼴을 다 받았는데 `document.fonts.ready` 가 안 풀리는 상태인가 — 크롬은 꺼 둔 스타일시트의 멈춘 글꼴(쓰지 않는 시험지
 * 디자인, `useLookFonts`)을 목록에서 빼고도 전체 상태를 'loading' 으로 둔다. 엔진은 글꼴이 오면 `fonts.ready` 로 다시
 * 재므로 그 약속을 기다리던 쪼개기가 영영 안 돈다 — 이 값이 바뀌어 다시 그려지면 엔진이 다시 잰다(`usePaperSplit`).
 * 보통은 늘 false 라 다시 그리는 일이 없다.
 * @returns 멈춘 상태면 true
 */
export function useFontsReadyStuck(): boolean {
  return useSyncExternalStore(subscribe, readyPromiseStuck, () => false);
}
