import { act } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { LOOK_FONT_STYLESHEETS, type PaperLook } from '@/lib/problem-paper/paper-look';

/**
 * `useLookFonts` 테스트 도구 — 스타일시트 단계(useLookFonts.test)와 글꼴 조각 단계(useLookFonts.settle.test)가 같이 쓴다.
 */

/** 훅 인자 — 디자인 · 그린 판의 열쇠 */
export interface LookFontsProps { look: PaperLook | undefined; doc: string | null }

/**
 * 붙은 글꼴 스타일시트
 * @returns `data-look-font` 링크들
 */
export const links = () => Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[data-look-font]'));

/**
 * 스타일시트를 받은 것으로 친다
 * @param from - 몇 번째 링크부터
 */
export const loadAll = (from = 0) => links().slice(from).forEach((link) => link.dispatchEvent(new Event('load')));

/**
 * 모듈이 든 '붙인 주소' 기억을 테스트마다 비운 새 훅
 * @returns `useLookFonts`
 */
export async function freshHook() {
  return (await freshModule()).useLookFonts;
}

/**
 * `freshHook` 과 같되 모듈째 — 문서 앞에 두는 `LookSheetsOn` 도 같은 기억을 써야 한다
 * @returns 새로 읽은 `useLookFonts` 모듈
 */
export async function freshModule() {
  vi.resetModules();
  return import('@/hooks/useLookFonts');
}

/**
 * 프레임·마이크로태스크를 넉넉히 흘린다 — 두 번 돈다: 스타일시트가 풀려 다시 그린 **뒤에** 조각 기다리기 효과가 돌고,
 * 그 기다림은 프레임(가짜 타이머)을 넘겨야 끝난다
 * @param ms - 첫 번째로 흘릴 시간
 */
export async function flush(ms = 100) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  await act(async () => { await vi.advanceTimersByTimeAsync(100); });
}

/**
 * `document.fonts` 흉내 — jsdom 에는 없다. 받는 중(loading)인 동안 `ready` 가 안 풀리고, 끝내면 loadingdone 을 쏜다.
 * 문서가 그려진 뒤 그 판의 글꼴 조각을 받는 상황을 만든다.
 * @returns 받기 시작·끝내기를 부를 수 있는 흉내
 */
export function fakeFonts() {
  const target = new EventTarget();
  let release: () => void = () => {};
  /**
   * 받는 중인 글꼴 조각 하나 — `face.loaded` 가 풀리면 온 것. `owner` 는 그 조각을 낸 디자인 — 크롬처럼 그 디자인의
   * 스타일시트가 다 꺼지면 목록에서 빠진다(전체 상태는 그대로). 없으면 전역 글꼴(화면이 늘 쓰는 글꼴)
   */
  const faces: { status: FontFaceLoadStatus; loaded: Promise<unknown>; owner?: PaperLook; family: string }[] = [];
  /** 조각의 글꼴 이름 — 디자인 글꼴이면 그 디자인의 것, 아니면 화면 글꼴(Pretendard) 또는 고른 이름 */
  const familyOf = (owner?: PaperLook, family?: string) => family ?? (owner ? `"${owner} design"` : '"Pretendard Variable"');
  const sheetsOff = (look: PaperLook) => LOOK_FONT_STYLESHEETS[look].every((href) => {
    const link = links().find((one) => one.href === href);
    return !link || link.disabled;
  });
  const fonts = Object.assign(target, {
    status: 'loaded' as FontFaceSetLoadStatus,
    ready: Promise.resolve(target),
    forEach(callback: (face: FontFace) => void) {
      faces.filter((face) => !face.owner || !sheetsOff(face.owner))
        .forEach((face) => callback(face as unknown as FontFace));
    },
    /** 전체 상태를 받는 중으로 — 알림(loading)은 `addFace` 로 목록에 조각을 더한 **뒤에** 쏜다 */
    begin(addFace: () => void) {
      if (fonts.status === 'loading') { addFace(); return; }
      fonts.status = 'loading';
      fonts.ready = new Promise((resolve) => { release = () => resolve(target); });
      addFace();
      target.dispatchEvent(new Event('loading'));
    },
    /**
     * 받기 시작한다 — `finish` 까지 끝나지 않는 조각 하나를 목록에 둔다(판정은 목록의 받는 중인 조각을 본다)
     * @param owner - 그 조각을 낸 디자인(없으면 전역 글꼴)
     */
    startLoading(owner?: PaperLook) {
      if (fonts.status === 'loading') return;
      fonts.begin(() => { faces.push({ status: 'loading', loaded: fonts.ready, owner, family: familyOf(owner) }); });
    },
    /**
     * 조각 하나를 받기 시작한다 — 끝내도 다른 조각이 남으면 `ready` 는 안 풀린다
     * @param owner - 그 조각을 낸 디자인(없으면 전역 글꼴)
     * @param family - 글꼴 이름(없으면 디자인 글꼴·Pretendard) — 옛한글 글꼴은 대체 글꼴 문서도 기다린다
     * @returns 그 조각만 끝내는 함수(`'error'` 를 주면 못 받은 것으로)
     */
    startFace(owner?: PaperLook, family?: string) {
      let done: () => void = () => {};
      const face = {
        status: 'loading' as FontFaceLoadStatus, loaded: new Promise<void>((resolve) => { done = resolve; }), owner,
        family: familyOf(owner, family),
      };
      fonts.begin(() => { faces.push(face); });
      return (status: 'loaded' | 'error' = 'loaded') => { face.status = status; done(); };
    },
    finish() {
      faces.forEach((face) => { face.status = 'loaded'; });
      fonts.status = 'loaded';
      release();
      target.dispatchEvent(new Event('loadingdone'));
    },
  });
  Object.defineProperty(document, 'fonts', { value: fonts, configurable: true });
  return fonts;
}

/** 가짜 타이머를 켜고, 테스트마다 붙은 링크와 글꼴 흉내를 걷는다 */
export function setupLookFontsSandbox() {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    links().forEach((link) => link.remove());
    Reflect.deleteProperty(document, 'fonts');
    vi.useRealTimers();
  });
}
