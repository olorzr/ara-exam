import { act, render, renderHook } from '@testing-library/react';
import { createElement, Fragment, useLayoutEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { PaperLook } from '@/lib/problem-paper/paper-look';
import { COVER_FONTS_TIMEOUT_MS } from '@/lib/problem-paper/cover-fonts';
import {
  fakeFonts, flush, freshHook, freshModule, links, loadAll, setupLookFontsSandbox, type LookFontsProps as Props,
} from '@/test-utils/look-fonts-kit';

/** 첫 단계 — 스타일시트를 붙이고 문서를 그려도 되는 때(`sheetsReady`)·상한에 걸린 디자인의 대체 글꼴·시트 켜고 끄기. 조각 단계는 .settle.test */
setupLookFontsSandbox();

const READY = { sheetsReady: true, ready: true, fallback: false };
const FALLBACK = { sheetsReady: true, ready: true, fallback: true };
/** 디자인의 링크가 켜져 있는가 — 붙인 차례대로 수능형 7개, 그다음 내신형 3개 */
const enabled = (from: number, to: number) => links().slice(from, to).every((link) => !link.disabled);
const disabled = (from: number, to: number) => links().slice(from, to).every((link) => link.disabled);

describe('useLookFonts — 스타일시트', () => {
  it('기본 디자인이면 아무것도 붙이지 않고 늘 준비됨', async () => {
    const useLookFonts = await freshHook();
    const { result } = renderHook(() => useLookFonts(undefined, 'paper:classic'));
    expect(result.current).toEqual(READY);
    expect(links()).toHaveLength(0);
  });

  it('수능형을 고르면 스타일시트 일곱 개를 붙이고, 다 받을 때까지 문서를 그릴 수 없다', async () => {
    const useLookFonts = await freshHook();
    const { result } = renderHook(() => useLookFonts('exam', 'paper:exam'));
    expect(result.current.sheetsReady).toBe(false);
    expect(result.current.ready).toBe(false);
    expect(links()).toHaveLength(7);
    expect(links().every((link) => link.rel === 'stylesheet' && link.href.includes('cdn.jsdelivr.net'))).toBe(true);

    links().slice(0, -1).forEach((link) => link.dispatchEvent(new Event('load')));
    await flush();
    expect(result.current.sheetsReady).toBe(false);

    links().at(-1)?.dispatchEvent(new Event('load'));
    await flush();
    expect(result.current).toEqual(READY);
  });

  it('스타일시트 하나라도 못 받으면 디자인째 대체 글꼴로 바꾸고 시트를 끈다 — 남은 굵기로 찍지 않는다(코덱스 14R)', async () => {
    const useLookFonts = await freshHook();
    const { result } = renderHook(() => useLookFonts('school', 'paper:school'));
    expect(links()).toHaveLength(3);
    links()[0].dispatchEvent(new Event('error'));
    links()[1].dispatchEvent(new Event('load'));
    // 남은 하나가 멈춰 있어도 상한을 기다리지 않는다(코덱스 15R)
    await flush();
    expect(result.current).toEqual(FALLBACK);
    expect(disabled(0, 3)).toBe(true);
    links()[2].dispatchEvent(new Event('load'));
    await flush();
    expect(result.current).toEqual(FALLBACK);
  });

  it('응답이 없으면 시간 상한 뒤 대체 글꼴로 바꾸고 그 디자인의 시트를 끈다 — 늦게 와도 되돌리지 않는다(코덱스 8R)', async () => {
    const useLookFonts = await freshHook();
    const { result } = renderHook(() => useLookFonts('exam', 'paper:exam'));
    await flush(COVER_FONTS_TIMEOUT_MS - 300);
    expect(result.current.sheetsReady).toBe(false);
    expect(enabled(0, 7)).toBe(true);
    await flush(200);
    expect(result.current).toEqual(FALLBACK);
    expect(disabled(0, 7)).toBe(true);

    loadAll();
    await flush();
    expect(result.current).toEqual(FALLBACK);
    expect(disabled(0, 7)).toBe(true);
  });

  it('대체 글꼴로 바꾼 디자인은 화면을 나갔다 다른 문제지를 열어도 곧바로 대체 글꼴 — 멈춘 시트에 상한을 다시 걸지 않는다(코덱스 18R)', async () => {
    const useLookFonts = await freshHook();
    const first = renderHook(() => useLookFonts('exam', 'paper:exam'));
    await flush(COVER_FONTS_TIMEOUT_MS);
    expect(first.result.current).toEqual(FALLBACK);
    first.unmount();

    const next = renderHook(() => useLookFonts('exam', 'paper:exam-2'));
    expect(next.result.current.sheetsReady).toBe(true);
    expect(next.result.current.fallback).toBe(true);
    next.unmount();
  });

  it('대체 글꼴로 바꾼 디자인은 다른 디자인을 거쳐 돌아와도 대체 글꼴 그대로 — 곧바로 그린다', async () => {
    const useLookFonts = await freshHook();
    const { result, rerender } = renderHook(({ look, doc }: Props) => useLookFonts(look, doc), {
      initialProps: { look: 'exam', doc: 'paper:exam' } as Props,
    });
    await flush(COVER_FONTS_TIMEOUT_MS + 100);
    expect(result.current.fallback).toBe(true);

    rerender({ look: 'school', doc: 'paper:school' });
    expect(result.current.fallback).toBe(false);
    loadAll(7);
    await flush();
    expect(result.current).toEqual(READY);

    rerender({ look: 'exam', doc: 'paper:exam' });
    expect(result.current.sheetsReady).toBe(true);
    expect(result.current.fallback).toBe(true);
    await flush();
    expect(result.current).toEqual(FALLBACK);
    expect(disabled(0, 7)).toBe(true);
  });

  it('고른 디자인의 시트만 켠다 — 다른 디자인·기본 디자인으로 바꾸거나 화면을 떠나면 끈다', async () => {
    const useLookFonts = await freshHook();
    const { result, rerender, unmount } = renderHook(({ look, doc }: Props) => useLookFonts(look, doc), {
      initialProps: { look: 'exam', doc: 'paper:exam' } as Props,
    });
    loadAll();
    await flush();
    expect(enabled(0, 7)).toBe(true);

    rerender({ look: 'school', doc: 'paper:school' });
    await flush();
    expect(disabled(0, 7)).toBe(true);
    expect(enabled(7, 10)).toBe(true);
    loadAll(7);
    await flush();
    expect(result.current.ready).toBe(true);

    rerender({ look: undefined, doc: 'paper:classic' });
    await flush();
    expect(disabled(0, 10)).toBe(true);

    rerender({ look: 'exam', doc: 'paper:exam' });
    await flush();
    expect(enabled(0, 7)).toBe(true);
    expect(disabled(7, 10)).toBe(true);

    unmount();
    expect(disabled(0, 10)).toBe(true);
  });

  it('다 받은 디자인에 돌아오면 곧바로 준비된다', async () => {
    const useLookFonts = await freshHook();
    const { result, rerender } = renderHook(({ look, doc }: Props) => useLookFonts(look, doc), {
      initialProps: { look: 'school', doc: 'paper:school' } as Props,
    });
    loadAll();
    await flush();
    rerender({ look: undefined, doc: 'paper:classic' });
    await flush();
    rerender({ look: 'school', doc: 'paper:school' });
    expect(result.current.sheetsReady).toBe(true);
    await flush();
    expect(result.current).toEqual(READY);
  });

  it('다 받은 디자인에 돌아오면 문서 앞의 `LookSheetsOn` 이 문서의 첫 측정(자식 레이아웃 효과) 전에 시트를 켠다 — 그리는 중에는 안 바꾼다(코덱스 9·10R)', async () => {
    const { useLookFonts, LookSheetsOn } = await freshModule();
    /** 문서가 처음 그려질 때 수능형 시트가 켜져 있었는가 — 그리는 중 · 레이아웃 효과(엔진의 첫 측정 자리) */
    const atRender: boolean[] = [];
    const atLayout: boolean[] = [];
    function Doc() {
      atRender.push(enabled(0, 7));
      useLayoutEffect(() => { atLayout.push(enabled(0, 7)); }, []);
      return null;
    }
    function Page({ look }: { look: PaperLook | undefined }) {
      const fonts = useLookFonts(look, look ? `paper:${look}` : 'paper:classic');
      if (!look || !fonts.sheetsReady) return null;
      return createElement(Fragment, { key: look }, createElement(LookSheetsOn, { look }), createElement(Doc));
    }
    const { rerender } = render(createElement(Page, { look: 'exam' }));
    loadAll();
    await flush();
    expect(atLayout).toEqual([true]);

    rerender(createElement(Page, { look: undefined }));
    await flush();
    expect(disabled(0, 7)).toBe(true);

    atRender.length = 0;
    rerender(createElement(Page, { look: 'exam' }));
    expect(atRender.every((on) => !on)).toBe(true);
    expect(atLayout).toEqual([true, true]);
    await flush();
    expect(enabled(0, 7)).toBe(true);
  });

  it('숨은 탭(rAF 가 안 도는)에서도 다 받은 디자인이 열린다 — 상한까지 멈춰 대체 글꼴로 바뀌지 않는다', async () => {
    fakeFonts();
    const useLookFonts = await freshHook();
    let ids = 0;
    const frame = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(() => { ids += 1; return ids; });
    const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame');
    try {
      const { result } = renderHook(() => useLookFonts('school', 'paper:school'));
      loadAll();
      await flush();
      // 조각 기다리기는 시트로 다시 그린 뒤에 시작하고, 프레임마다 상한(100ms)까지 기다린다 — 상한 8초보다 한참 앞
      await flush(600);
      expect(frame).toHaveBeenCalled();
      expect(result.current).toEqual(READY);
      // 상한이 이기면 청한 프레임을 걷는다 — 숨은 탭에 콜백이 쌓이지 않게(코덱스 20R)
      expect(cancel.mock.calls.map(([id]) => id)).toEqual(frame.mock.results.map((one) => one.value));
    } finally {
      frame.mockRestore();
      cancel.mockRestore();
    }
  });

  it('숨은 탭에서 프레임을 기다리는 중에 화면을 떠나면 그 프레임을 곧바로 걷는다 — 상한까지 남기지 않는다(코덱스 21R)', async () => {
    let ids = 0;
    const frame = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(() => { ids += 1; return ids; });
    const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame');
    try {
      fakeFonts();
      const useLookFonts = await freshHook();
      const { unmount } = renderHook(() => useLookFonts('school', 'paper:school'));
      loadAll();
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(ids).toBeGreaterThan(0);
      const pending = ids;
      expect(cancel).not.toHaveBeenCalledWith(pending);
      unmount();
      await act(async () => {});
      expect(cancel).toHaveBeenCalledWith(pending);
    } finally {
      frame.mockRestore();
      cancel.mockRestore();
    }
  });

  it('화면을 떠나면 조각 기다리기를 그만둔다 — 멈춘 조각이 뒤늦게 풀려도 프레임을 다시 청하지 않는다(코덱스 20R)', async () => {
    const fonts = fakeFonts();
    const useLookFonts = await freshHook();
    const finishStuck = fonts.startFace('school');
    const frame = vi.spyOn(globalThis, 'requestAnimationFrame');
    try {
      const { result, unmount } = renderHook(() => useLookFonts('school', 'paper:school'));
      loadAll();
      await flush(600);
      expect(result.current.ready).toBe(false);
      unmount();
      await flush();
      const asked = frame.mock.calls.length;
      act(() => finishStuck());
      await flush(600);
      expect(frame.mock.calls.length).toBe(asked);
    } finally {
      frame.mockRestore();
    }
  });

  it('제때 받으면 상한이 지나도 대체 글꼴로 바꾸지 않는다', async () => {
    const useLookFonts = await freshHook();
    const { result } = renderHook(() => useLookFonts('school', 'paper:school'));
    loadAll();
    await flush(COVER_FONTS_TIMEOUT_MS * 2);
    expect(result.current).toEqual(READY);
    expect(enabled(0, 3)).toBe(true);
  });

  it('디자인을 오가도 같은 주소를 두 번 붙이지 않고, 바꾼 디자인은 다시 기다린다', async () => {
    const useLookFonts = await freshHook();
    const { result, rerender } = renderHook(({ look, doc }: Props) => useLookFonts(look, doc), {
      initialProps: { look: 'exam', doc: 'paper:exam' } as Props,
    });
    loadAll();
    await flush();
    expect(result.current.ready).toBe(true);

    rerender({ look: 'school', doc: 'paper:school' });
    expect(result.current.sheetsReady).toBe(false);
    expect(links()).toHaveLength(10);
    loadAll(7);
    await flush();
    expect(result.current.ready).toBe(true);

    rerender({ look: 'exam', doc: 'paper:exam' });
    expect(links()).toHaveLength(10);
    await flush();
    expect(result.current.ready).toBe(true);

    rerender({ look: undefined, doc: 'paper:classic' });
    expect(result.current.ready).toBe(true);
  });
});
