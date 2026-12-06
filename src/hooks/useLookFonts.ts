'use client';

import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { COVER_FONTS_TIMEOUT_MS } from '@/lib/problem-paper/cover-fonts';
import { loadingFontFaces, type FontFaceFilter } from '@/lib/print/fonts-ready';
import {
  isLookDesignFace, isLookFallbackFace, LOOK_FONT_STYLESHEETS, type PaperLook,
} from '@/lib/problem-paper/paper-look';
import { useDocumentFontsReady, useFontFailed, useFontsReadyFor } from './useDocumentFontsReady';

/** 붙인 스타일시트 — 주소마다 한 번만 붙인다(디자인을 오가도 다시 받지 않는다). 받았으면 true, 실패면 false(그 디자인은 대체 글꼴) */
const sheets = new Map<string, Promise<boolean>>();
/** 붙인 링크 — 고른 디자인의 것만 켜 둔다(`setLookSheetsEnabled`) */
const linkOf = new Map<string, HTMLLinkElement>();
/**
 * 대체 글꼴로 바꾼 디자인 — 링크·받는 약속과 같은 수명(탭을 새로 고칠 때까지). 화면을 나갔다 다른 문제지를 열어도 멈춘
 * 시트에 8초를 다시 걸지 않고 곧바로 대체 글꼴로 그린다(코덱스 18R)
 */
const fellBack = new Set<PaperLook>();

/** 글꼴 조각을 받는 물결을 몇 번까지 기다리나 — 받은 글꼴로 다시 그리면 새 조각을 또 청할 수 있다 */
const MAX_FONT_WAVES = 4;

/** 스타일시트 하나를 붙인다 — 받았거나(true) 실패했으면(false) 풀린다 */
function loadSheet(href: string): Promise<boolean> {
  const known = sheets.get(href);
  if (known) return known;
  const loading = new Promise<boolean>((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.lookFont = '';
    link.addEventListener('load', () => resolve(true));
    link.addEventListener('error', () => resolve(false));
    linkOf.set(href, link);
    document.head.appendChild(link);
  });
  sheets.set(href, loading);
  return loading;
}

/**
 * 한 디자인의 글꼴 스타일시트를 켜거나 끈다. 꺼 둔 시트의 글꼴은 `document.fonts` 목록에서 빠진다 —
 * 쓰지 않는 디자인의 글꼴이 받는 중으로 남아 다른 화면의 글꼴 판정을 막지 않게(크롬 실측)
 */
const LOOKS = Object.keys(LOOK_FONT_STYLESHEETS) as PaperLook[];

function setLookSheetsEnabled(look: PaperLook, enabled: boolean): void {
  LOOK_FONT_STYLESHEETS[look].forEach((href) => {
    const link = linkOf.get(href);
    if (link) link.disabled = !enabled;
  });
}

/** 화면 그리기를 기다리는 상한(ms) — 숨은 탭은 그리기(rAF)가 멈춘다 */
const FRAME_WAIT_MS = 100;

/**
 * 다음 화면 그리기까지 — 숨은 탭(뒤에 연 탭)에서는 rAF 가 안 돌아 시간으로도 끝낸다. rAF 만 기다리면 기다림이 상한(8초)까지
 * 멈춰 다 받은 디자인이 대체 글꼴로 바뀌었다(하네스 실측 — 뒤에 열린 탭에서 첫 rAF 가 끝내 안 왔다). 글꼴 조각은 엔진의
 * 측정(레이아웃 읽기)이 이미 청했으므로 그리기를 건너뛰어도 목록에 있다
 * @param stopped - 풀리면 기다리던 프레임·타이머를 걷고 곧바로 끝낸다(판을 바꾸거나 화면을 떠남)
 */
function nextFrame(stopped: Promise<void>): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    let frame = 0;
    const hasFrame = typeof requestAnimationFrame === 'function';
    // 먼저 끝난 쪽이 나머지를 걷는다 — 상한·프레임·그만둠 어느 것이든(코덱스 20·21R)
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (hasFrame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
      resolve();
    };
    const timer = setTimeout(finish, hasFrame ? FRAME_WAIT_MS : 0);
    if (hasFrame) {
      frame = requestAnimationFrame(() => {
        done = true;
        clearTimeout(timer);
        resolve();
      });
    }
    void stopped.then(finish);
  });
}

/**
 * 그려진 글자가 청한 글꼴 조각이 다 올 때까지.
 * 문서가 막 그려진 직후에는 아직 아무 조각도 청하지 않았다 — 두 프레임(스타일 계산 · 배치) 뒤에야 받기 시작한다.
 * 목록의 받는 중인 조각을 기다린다(전체 `fonts.ready` 는 꺼 둔 시트의 멈춘 조각에 묶일 수 있다)
 * @param wanted - 이 글꼴만 기다린다(없으면 전부)
 * @param stopped - 풀리면 그 자리에서 그만둔다 — 판을 바꾸거나 화면을 떠나거나 상한에 걸린 기다림이 멈춘 조각에 매달려
 *   남거나, 늦게 풀려 프레임을 또 청하지 않게(코덱스 20R)
 */
async function settleFonts(wanted: FontFaceFilter | null, stopped: Promise<void>): Promise<void> {
  const fonts: FontFaceSet | undefined = document.fonts;
  if (!fonts) return;
  let over = false;
  void stopped.then(() => { over = true; });
  const until = (step: Promise<unknown>) => Promise.race([step, stopped]);
  for (let wave = 0; wave < MAX_FONT_WAVES && !over; wave += 1) {
    await nextFrame(stopped);
    if (over) return;
    await nextFrame(stopped);
    if (over) return;
    const all = loadingFontFaces();
    const faces = all && wanted ? all.filter(wanted) : all;
    if (faces !== null && faces.length === 0) return;
    await until(faces ? Promise.allSettled(faces.map((face) => face.loaded)) : fonts.ready);
  }
}

/** 디자인 글꼴의 준비 상태 */
export interface LookFontsState {
  /**
   * 스타일시트가 붙었는가(또는 시간 상한에 걸려 대체 글꼴로 바꿨는가). **이게 참이 된 뒤에 문서를 그린다** — 붙기 전에
   * 그리면 첫 측정에서 `document.fonts` 가 받는 중이 아니라 쪼개기가 대체 글꼴로 자르고 그 자르기를 되돌리지 못한다(코덱스 1R)
   */
  sheetsReady: boolean;
  /** 지금 그려진 문서(판)가 청한 글꼴 조각까지 다 왔는가 — 인쇄 단추·뒷표지 안내가 이 값을 기다린다 */
  ready: boolean;
  /**
   * 이 디자인의 글꼴을 시간 상한 안에 다 못 받아 **대체 글꼴로 바꿨는가**(`lookClassName(look, true)`). 참이 되면 그 디자인의
   * 스타일시트를 끄고 문서를 처음부터 다시 그린다 — 늦게 온 글꼴이 이미 자른 자리를 바꾸는 일이 생기지 않는다(코덱스 8R)
   */
  fallback: boolean;
}

/** 조각까지 기다린 문서의 열쇠 */
type SettledKey = string | null;

/**
 * 고른 디자인(수능형·내신형)의 글꼴을 받는다 — **그 디자인을 골랐을 때만** 스타일시트를 붙이고 켠다.
 *
 * 세 글꼴의 CSS 만 700KB 라 globals.css 에 넣으면 모든 화면이 느려진다(paper-look.ts). 두 단계다:
 * ① 스타일시트를 붙인다(`sheetsReady`) — 부르는 쪽은 그때까지 문서를 그리지 않는다
 * ② 문서가 그려진 **뒤** 그 판이 청한 조각을 기다린다(`ready`) — 한글 글꼴은 그린 글자의 조각만 받으므로, 문서보다 먼저
 *    받아 둔 스타일시트로는 끝났는지 알 수 없다. 같은 디자인에서 판(학생용·교사용·답지)을 바꾸면 새 조각을 또 청하므로
 *    `documentKey` 가 바뀔 때마다 다시 기다리고, 그 뒤에도 받는 글꼴이 생기면(`useDocumentFontsReady`) 잠긴다(코덱스 1R)
 * ⚠️ 어느 단계든 시간 상한(`COVER_FONTS_TIMEOUT_MS`)을 넘기면 **그 디자인을 대체 글꼴로 바꾼다**(`fallback`) — 시트를 끄고
 *    (멈춘 글꼴이 목록에서 빠진다) 대체 글꼴 범위 클래스로 문서를 다시 그린다. 예전에는 열어 둔 채 늦게 온 글꼴마다 다시
 *    쪼갰는데, 조각이 하나씩 오는 경로마다 놓치는 틈이 라운드마다 나왔다(코덱스 2~8R). 그 탭에서는 그 디자인을 다시 받지
 *    않는다(새로 고치면 다시 받는다). 대체 글꼴은 옛한글 블록 말고는 기기 글꼴 한 벌이라(CDN 의 전역 글꼴도 멈췄을
 *    수 있다) 다시 그린 문서는 옛한글 글꼴(같은 출처)만 기다린다 — 그것도 상한을 넘기면 연다(코덱스 9~11R). 모양만
 *    바뀌고 내용은 그대로 나간다(fail-open).
 * Cmd/Ctrl+P 는 이 잠금을 건너뛴다 — 표지 글꼴(`useFontsReady`)과 같은 까닭으로 받아들였다.
 * @param look - 고른 새 모양. 기본 디자인이면 undefined
 * @param documentKey - 지금 그려진 문서의 판 열쇠. 문서가 아직 없으면(불러오는 중) null
 * @returns 준비 상태 — 기본 디자인이면 늘 준비됨
 */
export function useLookFonts(look: PaperLook | undefined, documentKey: string | null): LookFontsState {
  /**
   * 스타일시트를 다 받은 디자인들 — 준비 여부는 여기서 파생한다(효과 안 동기 setState 금지 규약).
   * 디자인마다 기억한다 — 하나만 들면 수능형 → 내신형 → 수능형 에서 문서가 다시 잠겼다(코덱스 4R)
   */
  const [openLooks, setOpenLooks] = useState<ReadonlySet<PaperLook>>(() => new Set());
  /** 시간 상한에 걸려 대체 글꼴로 바꾼 디자인들 */
  const [fallbackLooks, setFallbackLooks] = useState<ReadonlySet<PaperLook>>(() => new Set(fellBack));
  useEffect(() => {
    fallbackLooks.forEach((which) => fellBack.add(which));
  }, [fallbackLooks]);
  const [settled, setSettled] = useState<SettledKey>(null);
  /** 대체 글꼴 문서의 기다림이 상한을 넘겨 그냥 연 열쇠 */
  const [timedOut, setTimedOut] = useState<SettledKey>(null);
  const liveAll = useDocumentFontsReady();

  const fallBack = useCallback((which: PaperLook) => {
    setFallbackLooks((prev) => (prev.has(which) ? prev : new Set(prev).add(which)));
  }, []);

  const fallback = look !== undefined && fallbackLooks.has(look);
  // 그 디자인의 글꼴 조각을 하나라도 못 받으면(처음 물결이든 준비된 뒤 늦은 물결이든) 디자인째 대체 글꼴로 — 그 글자·굵기만
  // 기기 글꼴로 찍혔다(코덱스 16·17R). 그리는 중에 상태에 굳힌다(효과 안 setState 금지 — 아래 `seenKey` 와 같은 수법).
  // 대체 글꼴이 되면 시트가 꺼져 그 조각이 목록에서 빠지므로 값을 들고 있어야 한다
  const designFailed = useFontFailed(look !== undefined && !fallback ? isLookDesignFace[look] : null);
  if (designFailed && look !== undefined && !fallback) setFallbackLooks((prev) => new Set(prev).add(look));
  // 대체 글꼴 문서는 옛한글 글꼴만 웹 글꼴이다 — 그것만 기다린다(화면의 Pretendard 등이 멈춰도 묶이지 않게, 코덱스 11R)
  const wanted = fallback ? isLookFallbackFace : null;
  const liveWanted = useFontsReadyFor(wanted);
  const live = fallback ? liveWanted : liveAll;
  const alreadyOpen = look !== undefined && (openLooks.has(look) || fallback);

  // 고른 디자인의 시트만 켠다 — 정리 함수가 끈다(다른 디자인·기본 디자인으로 바꾸거나, 대체 글꼴로 바꾸거나, 화면을 떠날 때).
  // ⚠️ 이 효과는 문서(자식)의 레이아웃 효과 **뒤에** 돈다 — 다 받은 디자인으로 돌아오면 문서가 같은 커밋에 그려지므로, 첫
  //    측정 전에 켜는 일은 문서 앞에 둔 `LookSheetsOn` 이 맡는다(코덱스 9·10R)
  const fontsOn = look !== undefined && !fallback;
  useEffect(() => {
    if (!look || !fontsOn) return;
    setLookSheetsEnabled(look, true);
    for (const other of LOOKS) if (other !== look) setLookSheetsEnabled(other, false);
    return () => setLookSheetsEnabled(look, false);
  }, [look, fontsOn]);

  useEffect(() => {
    if (!look || alreadyOpen) return;
    let alive = true;
    const hrefs = LOOK_FONT_STYLESHEETS[look];
    const timer = setTimeout(() => {
      if (alive) fallBack(look);
    }, COVER_FONTS_TIMEOUT_MS);
    // 시트 하나라도 실패하면 **그 즉시** 디자인째 대체 글꼴로 — 남은 굵기·글꼴만으로 찍으면 디자인이 반쯤 바뀌고(코덱스 14R),
    // 다른 시트가 멈춰 있으면 상한까지 기다렸다(코덱스 15R)
    const sheetsLoaded = hrefs.map((href) => loadSheet(href).then((ok) => {
      if (!ok && alive) {
        alive = false;
        clearTimeout(timer);
        fallBack(look);
      }
      return ok;
    }));
    void Promise.all(sheetsLoaded).then((loaded) => {
      if (!alive || loaded.includes(false)) return;
      clearTimeout(timer);
      setOpenLooks((prev) => (prev.has(look) ? prev : new Set(prev).add(look)));
    });
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [look, alreadyOpen, fallBack]);

  const sheetsReady = !look || alreadyOpen;
  // 이 효과는 문서를 그린 커밋 **뒤에** 돈다 — 그래서 settleFonts 가 그 문서가 청한 조각을 본다.
  // 대체 글꼴 문서는 기기 글꼴 한 벌이라 옛한글 글꼴(같은 출처)만 기다리고, 쪼개기도 그것만 기다린다(`usePaperSplit` 의
  // `fontFilter`, 코덱스 9~11R). 그것마저 상한을 넘기면 더 바꿀 글꼴이 없으니 연다(`timedOut`) — 앱 서버 자체가 멈춘
  // 경우로, 기본 디자인도 인쇄를 막지 않는다(fail-open)
  const settleKey = look && alreadyOpen && documentKey !== null ? `${look}|${documentKey}${fallback ? '|fb' : ''}` : null;
  const giveUp = useCallback((which: PaperLook, key: string, inFallback: boolean) => {
    if (inFallback) setTimedOut(key);
    else fallBack(which);
  }, [fallBack]);
  // 열쇠가 바뀌면 기다린 기록을 지운다 — 문서가 내려갔다(표지 다시 읽기·판 감시) 같은 열쇠로 다시 그려지거나, 다른 판의
  // 기다림이 끝나기 전에 돌아와 새로 마운트된 문서가 옛 기록으로 열리지 않게(코덱스 2·3R)
  const [seenKey, setSeenKey] = useState(settleKey);
  if (seenKey !== settleKey) {
    setSeenKey(settleKey);
    setSettled(null);
    setTimedOut(null);
  }
  useEffect(() => {
    if (!settleKey || !look) return;
    let alive = true;
    let stop = () => {};
    const stopped = new Promise<void>((resolve) => { stop = resolve; });
    const timer = setTimeout(() => {
      stop();
      if (alive) giveUp(look, settleKey, fallback);
    }, COVER_FONTS_TIMEOUT_MS);
    void settleFonts(fallback ? isLookFallbackFace : null, stopped).then(() => {
      if (!alive) return;
      clearTimeout(timer);
      setSettled(settleKey);
    });
    return () => {
      alive = false;
      stop();
      clearTimeout(timer);
    };
  }, [settleKey, look, fallback, giveUp]);

  const done = settleKey !== null && settled === settleKey;
  // 다 기다린 뒤에도 받는 중인 글꼴(늦은 물결 — 새 글을 그려 조각을 또 청했다)이 상한을 넘기면 대체 글꼴로 바꾼다
  // (이미 대체 글꼴이면 연다). 그 사이 받는 조각은 다시 그린 쪼개기가 기다린다(`usePaperSplit` 은 받는 중이면 쪼개지
  // 않고, 다 오면 다시 잰다)
  const lateWave = done && !live;
  useEffect(() => {
    if (!lateWave || !look || !settleKey) return;
    const timer = setTimeout(() => giveUp(look, settleKey, fallback), COVER_FONTS_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [lateWave, look, settleKey, fallback, giveUp]);

  const opened = settleKey !== null && timedOut === settleKey;
  return { sheetsReady, ready: !look || opened || (done && live), fallback };
}

/**
 * 문서 바로 **앞에** 두어 그 디자인의 시트를 켠다 — 형제의 레이아웃 효과는 앞 형제부터 도므로 문서(엔진의 첫 측정)보다
 * 먼저 켜진다. 다 받은 디자인으로 돌아오면 문서가 같은 커밋에 그려지는데, 훅(부모)의 효과는 자식 뒤에 돌아 첫 쪼개기를
 * 꺼진 시트로 쟀다(코덱스 9R). 그리는 중에 켜면 버려진 렌더가 켠 채로 남는다(코덱스 10R). 끄기는 `useLookFonts` 가 맡는다.
 * 대체 글꼴이면 두지 않는다
 * @param props.look - 문서의 디자인
 * @returns 아무것도 그리지 않는다
 */
export function LookSheetsOn({ look }: { look: PaperLook }): null {
  useLayoutEffect(() => {
    setLookSheetsEnabled(look, true);
  }, [look]);
  return null;
}
