import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useDocumentFontsReady, useFontsReadyFor, useFontsReadyStuck, useFontsReadyWithin } from './useDocumentFontsReady';

/** document.fonts 대역 — 상태와 loading/loadingdone 이벤트만 흉내 낸다 */
class FakeFonts extends EventTarget {
  status: FontFaceSetLoadStatus = 'loaded';
  set(status: FontFaceSetLoadStatus) {
    this.status = status;
    this.dispatchEvent(new Event(status === 'loading' ? 'loading' : 'loadingdone'));
  }
}

const original = Object.getOwnPropertyDescriptor(document, 'fonts');
afterEach(() => {
  if (original) Object.defineProperty(document, 'fonts', original);
  else delete (document as { fonts?: unknown }).fonts;
});

describe('useDocumentFontsReady', () => {
  it('처음에 다 왔어도 나중에 글꼴 조각을 받는 동안은 false 로 돌아간다', () => {
    const fonts = new FakeFonts();
    Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
    const { result } = renderHook(() => useDocumentFontsReady());
    expect(result.current).toBe(true);
    act(() => fonts.set('loading'));
    expect(result.current).toBe(false);
    act(() => fonts.set('loaded'));
    expect(result.current).toBe(true);
  });

  it('document.fonts 가 없으면 왔다고 본다', () => {
    Object.defineProperty(document, 'fonts', { configurable: true, value: undefined });
    const { result } = renderHook(() => useDocumentFontsReady());
    expect(result.current).toBe(true);
  });

  it('받는 동안 목록에서 글꼴이 빠지면(시트를 껐다) 알림 없이도 다시 읽는다 — 전체 상태는 받는 중으로 남는다', () => {
    vi.useFakeTimers();
    try {
      const faces = [{ status: 'loading' }];
      const fonts = Object.assign(new FakeFonts(), { forEach: (cb: (f: unknown) => void) => faces.forEach(cb) });
      Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
      act(() => fonts.set('loading'));
      const { result, unmount } = renderHook(() => useDocumentFontsReady());
      expect(result.current).toBe(false);
      faces.length = 0;
      act(() => { vi.advanceTimersByTime(600); });
      expect(result.current).toBe(true);
      expect(fonts.status).toBe('loading');
      unmount();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('목록이 비었는데 전체 상태만 받는 중이면 멈춘 것으로 알린다 — 보통은 false', () => {
    vi.useFakeTimers();
    try {
      const faces = [{ status: 'loading' }];
      const fonts = Object.assign(new FakeFonts(), { forEach: (cb: (f: unknown) => void) => faces.forEach(cb) });
      Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
      const { result } = renderHook(() => useFontsReadyStuck());
      expect(result.current).toBe(false);
      act(() => fonts.set('loading'));
      expect(result.current).toBe(false);
      faces.length = 0;
      act(() => { vi.advanceTimersByTime(600); });
      expect(result.current).toBe(true);
      act(() => fonts.set('loaded'));
      expect(result.current).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('구독하는 훅이 여럿이어도 다시 보기 타이머는 문서에 하나다 — 답지의 표마다 목록을 따로 훑지 않는다(코덱스 11R)', () => {
    vi.useFakeTimers();
    try {
      const faces = [{ status: 'loading', family: 'A' }];
      const fonts = Object.assign(new FakeFonts(), { forEach: (cb: (f: unknown) => void) => faces.forEach(cb) });
      Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
      act(() => fonts.set('loading'));
      const hooks = [1, 2, 3].map(() => renderHook(() => useDocumentFontsReady()));
      const stuck = renderHook(() => useFontsReadyStuck());
      expect(vi.getTimerCount()).toBe(1);
      faces.length = 0;
      act(() => { vi.advanceTimersByTime(600); });
      expect(hooks.every(({ result }) => result.current)).toBe(true);
      expect(stuck.result.current).toBe(true);
      [...hooks, stuck].forEach(({ unmount }) => unmount());
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('고른 글꼴만 본다 — 고른 것이 없으면 늘 참', () => {
    const faces = [{ status: 'loading', family: 'Pretendard' }, { status: 'loading', family: 'Yet' }];
    const fonts = Object.assign(new FakeFonts(), { forEach: (cb: (f: unknown) => void) => faces.forEach(cb) });
    Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
    act(() => fonts.set('loading'));
    const yet = (face: FontFace) => face.family === 'Yet';
    const { result } = renderHook(() => [useFontsReadyFor(yet), useFontsReadyFor(null), useDocumentFontsReady()]);
    expect(result.current).toEqual([false, true, false]);
    faces[1].status = 'loaded';
    act(() => fonts.dispatchEvent(new Event('loadingdone')));
    expect(result.current).toEqual([true, true, false]);
  });

  it('기다릴 글꼴 하나로 — 고른 것이 있으면 그것만, 없으면 전부(코덱스 마지막 라운드 14)', () => {
    const faces = [{ status: 'loading', family: 'Pretendard' }, { status: 'loading', family: 'Yet' }];
    const fonts = Object.assign(new FakeFonts(), { forEach: (cb: (f: unknown) => void) => faces.forEach(cb) });
    Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
    act(() => fonts.set('loading'));
    const yet = (face: FontFace) => face.family === 'Yet';
    const { result } = renderHook(() => [useFontsReadyWithin(yet), useFontsReadyWithin(null)]);
    expect(result.current).toEqual([false, false]);
    faces[1].status = 'loaded';
    act(() => fonts.dispatchEvent(new Event('loadingdone')));
    expect(result.current).toEqual([true, false]);
    faces[0].status = 'loaded';
    act(() => fonts.dispatchEvent(new Event('loadingdone')));
    expect(result.current).toEqual([true, true]);
  });
});
