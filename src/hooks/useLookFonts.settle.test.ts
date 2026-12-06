import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { COVER_FONTS_TIMEOUT_MS } from '@/lib/problem-paper/cover-fonts';
import {
  fakeFonts, flush, freshHook, links, loadAll, setupLookFontsSandbox, type LookFontsProps as Props,
} from '@/test-utils/look-fonts-kit';

/** 둘째 단계 — 그린 문서(판)가 청한 글꼴 조각을 기다리는 `ready`, 늦은 물결·상한에 걸리면 대체 글꼴 */
setupLookFontsSandbox();

const READY = { sheetsReady: true, ready: true, fallback: false };
const FALLBACK = { sheetsReady: true, ready: true, fallback: true };

describe('useLookFonts — 그린 문서의 글꼴 조각(코덱스 1R)', () => {
  it('다 기다린 뒤 새로 받기 시작한 글꼴(늦은 물결)이 끝내 안 오면 상한 뒤 대체 글꼴로 바꾼다(코덱스 8R)', async () => {
    const fonts = fakeFonts();
    const useLookFonts = await freshHook();
    const { result } = renderHook(() => useLookFonts('exam', 'paper:exam'));
    loadAll();
    await flush();
    expect(result.current).toEqual(READY);

    act(() => fonts.startLoading('exam'));
    await flush();
    expect(result.current.ready).toBe(false);
    await flush(COVER_FONTS_TIMEOUT_MS);
    // 시트를 끄면 멈춘 디자인 글꼴이 목록에서 빠지고, 다시 그린 문서의 글꼴을 기다린 뒤 열린다
    await flush(600);
    expect(result.current).toEqual(FALLBACK);
    expect(links().every((link) => link.disabled)).toBe(true);

    // 뒤늦게 와도 되돌리지 않는다 — 대체 글꼴로 다시 그린 문서를 늦은 글꼴이 바꾸지 않게
    act(() => fonts.finish());
    await flush();
    expect(result.current).toEqual(FALLBACK);
  });

  it('늦은 물결이 상한 안에 다 오면 대체 글꼴로 바꾸지 않고 다시 준비된다', async () => {
    const fonts = fakeFonts();
    const useLookFonts = await freshHook();
    const { result } = renderHook(() => useLookFonts('exam', 'paper:exam'));
    loadAll();
    await flush();
    act(() => fonts.startLoading());
    await flush(COVER_FONTS_TIMEOUT_MS - 1000);
    expect(result.current.ready).toBe(false);
    act(() => fonts.finish());
    await flush(COVER_FONTS_TIMEOUT_MS);
    expect(result.current).toEqual(READY);
  });

  it('문서가 없으면(불러오는 중) 스타일시트를 받아도 인쇄 준비가 아니다', async () => {
    const useLookFonts = await freshHook();
    const { result, rerender } = renderHook(({ look, doc }: Props) => useLookFonts(look, doc), {
      initialProps: { look: 'exam', doc: null } as Props,
    });
    loadAll();
    await flush();
    expect(result.current.sheetsReady).toBe(true);
    expect(result.current.ready).toBe(false);
    rerender({ look: 'exam', doc: 'paper:exam' });
    await flush();
    expect(result.current.ready).toBe(true);
  });

  it('스타일시트를 먼저 받은 뒤 문서가 그려지며 조각을 받으면, 그 조각이 올 때까지 잠근다', async () => {
    const fonts = fakeFonts();
    const useLookFonts = await freshHook();
    const { result, rerender } = renderHook(({ look, doc }: Props) => useLookFonts(look, doc), {
      initialProps: { look: 'exam', doc: null } as Props,
    });
    loadAll();
    await flush();
    // 문서가 그려지고 조각을 청한다
    rerender({ look: 'exam', doc: 'paper:exam' });
    act(() => fonts.startLoading());
    await flush();
    expect(result.current.ready).toBe(false);
    act(() => fonts.finish());
    await flush();
    expect(result.current.ready).toBe(true);
  });

  it('같은 디자인에서 판을 바꾸면 그 판의 조각을 다시 기다린다 — 그 사이 받는 글꼴이 있으면 잠근다', async () => {
    const fonts = fakeFonts();
    const useLookFonts = await freshHook();
    const { result, rerender } = renderHook(({ look, doc }: Props) => useLookFonts(look, doc), {
      initialProps: { look: 'school', doc: 'paper:school' } as Props,
    });
    loadAll();
    await flush();
    expect(result.current.ready).toBe(true);

    rerender({ look: 'school', doc: 'key:school' });
    expect(result.current.ready).toBe(false);
    act(() => fonts.startLoading());
    await flush();
    expect(result.current.ready).toBe(false);
    act(() => fonts.finish());
    await flush();
    expect(result.current.ready).toBe(true);
  });

  it('다른 판의 기다림이 끝나기 전에 돌아와도 옛 기록으로 열지 않는다 — 새로 마운트된 문서의 조각을 다시 기다린다(코덱스 3R)', async () => {
    const fonts = fakeFonts();
    const useLookFonts = await freshHook();
    const { result, rerender } = renderHook(({ look, doc }: Props) => useLookFonts(look, doc), {
      initialProps: { look: 'school', doc: 'paper:school' } as Props,
    });
    loadAll();
    await flush();
    expect(result.current.ready).toBe(true);

    // 교사용으로 가서 조각을 받는 중에(기다림이 안 끝난 채) 학생용으로 돌아온다
    rerender({ look: 'school', doc: 'teacher:school' });
    act(() => fonts.startLoading());
    rerender({ look: 'school', doc: 'paper:school' });
    expect(result.current.ready).toBe(false);
    act(() => fonts.finish());
    await flush();
    expect(result.current.ready).toBe(true);
  });

  it('그린 문서의 조각이 상한 안에 안 오면 대체 글꼴로 바꾼다 — 조각이 하나만 와도 기다림은 남은 조각을 본다(코덱스 6·8R)', async () => {
    const fonts = fakeFonts();
    const useLookFonts = await freshHook();
    const { result } = renderHook(() => useLookFonts('exam', 'paper:exam'));
    // 문서가 그려지며 조각 둘을 청한 채 스타일시트가 온다
    const finishBody = fonts.startFace('exam');
    fonts.startFace('exam');
    loadAll();
    await flush();
    act(() => finishBody());
    await flush(COVER_FONTS_TIMEOUT_MS - 500);
    expect(result.current.ready).toBe(false);
    await flush(400);
    await flush(600);
    expect(result.current).toEqual(FALLBACK);
  });

  it('시트는 다 왔는데 디자인 글꼴 조각 하나를 못 받으면 곧바로 디자인째 대체 글꼴로 — 그 글자만 기기 글꼴로 찍지 않는다(코덱스 16R)', async () => {
    const fonts = fakeFonts();
    const useLookFonts = await freshHook();
    const { result } = renderHook(() => useLookFonts('school', 'paper:school'));
    const failBody = fonts.startFace('school', '"Nanum Gothic"');
    loadAll();
    await flush();
    act(() => failBody('error'));
    await flush(600);
    expect(result.current).toEqual(FALLBACK);
    expect(links().every((link) => link.disabled)).toBe(true);
  });

  it('준비된 뒤 늦게 청한 디자인 글꼴 조각이 실패해도 상한을 기다리지 않고 디자인째 대체 글꼴로(코덱스 17R)', async () => {
    const fonts = fakeFonts();
    const useLookFonts = await freshHook();
    const { result } = renderHook(() => useLookFonts('school', 'paper:school'));
    loadAll();
    await flush();
    expect(result.current).toEqual(READY);
    let failLate: (status?: 'loaded' | 'error') => void = () => {};
    act(() => { failLate = fonts.startFace('school', '"Nanum Gothic"'); });
    await flush();
    expect(result.current.ready).toBe(false);
    act(() => failLate('error'));
    await flush(600);
    expect(result.current).toEqual(FALLBACK);
  });

  it('다른 디자인의 글꼴 실패는 지금 디자인을 바꾸지 않는다 — 바꾸는 순간 앞 디자인의 실패가 목록에 남아 있어도', async () => {
    const fonts = fakeFonts();
    const useLookFonts = await freshHook();
    const failExam = fonts.startFace(undefined, '"Nanum Myeongjo"');
    failExam('error');
    const { result } = renderHook(() => useLookFonts('school', 'paper:school'));
    loadAll();
    await flush(600);
    expect(result.current).toEqual(READY);
  });

  it('디자인 글꼴이 아닌 조각(화면의 Pretendard)을 못 받은 것은 디자인을 바꾸지 않는다', async () => {
    const fonts = fakeFonts();
    const useLookFonts = await freshHook();
    const { result } = renderHook(() => useLookFonts('school', 'paper:school'));
    const failScreen = fonts.startFace();
    loadAll();
    await flush();
    act(() => failScreen('error'));
    await flush(600);
    expect(result.current).toEqual(READY);
  });

  it('조각이 제때 다 오면 대체 글꼴로 바꾸지 않는다 — 전체 상태가 받는 중으로 남아도 목록에 받는 조각이 없으면 끝이다', async () => {
    const fonts = fakeFonts();
    const useLookFonts = await freshHook();
    const { result } = renderHook(() => useLookFonts('school', 'paper:school'));
    const finishOne = fonts.startFace();
    loadAll();
    await flush();
    // 크롬은 꺼 둔 시트의 멈춘 글꼴 때문에 전체 상태를 'loading' 으로 남긴다 — 조각만 끝낸다
    act(() => finishOne());
    await flush(COVER_FONTS_TIMEOUT_MS * 2);
    expect(fonts.status).toBe('loading');
    expect(result.current).toEqual(READY);
  });

  it('판을 바꾼 뒤 상한에 걸려도 그 디자인 전체를 대체 글꼴로 — 앞 판의 조각을 기다리지 않는다', async () => {
    const fonts = fakeFonts();
    const useLookFonts = await freshHook();
    const { result, rerender } = renderHook(({ look, doc }: Props) => useLookFonts(look, doc), {
      initialProps: { look: 'exam', doc: 'paper:exam' } as Props,
    });
    loadAll();
    await flush();
    expect(result.current.ready).toBe(true);

    rerender({ look: 'exam', doc: 'teacher:exam' });
    act(() => { fonts.startFace('exam'); });
    await flush();
    await flush(COVER_FONTS_TIMEOUT_MS);
    await flush(600);
    expect(result.current).toEqual(FALLBACK);

    // 다른 판으로 돌아오면 그 판(대체 글꼴로 다시 그린 문서)이 쓰는 옛한글 글꼴을 한 번 더 살핀 뒤 연다
    rerender({ look: 'exam', doc: 'paper:exam' });
    expect(result.current.fallback).toBe(true);
    await flush();
    expect(result.current).toEqual(FALLBACK);
  });

  it('대체 글꼴이면 받는 중인 전역 글꼴이 있어도 곧바로 준비 — 대체 글꼴 문서는 웹 글꼴을 안 쓰고 쪼개기도 안 기다린다(코덱스 10R)', async () => {
    const fonts = fakeFonts();
    const useLookFonts = await freshHook();
    const { result } = renderHook(() => useLookFonts('exam', 'paper:exam'));
    loadAll();
    await flush();
    // 디자인 글꼴과 전역 글꼴(화면의 Pretendard 등)이 함께 멈춘다
    act(() => { fonts.startFace('exam'); });
    fonts.startFace();
    await flush(COVER_FONTS_TIMEOUT_MS + 600);
    expect(result.current).toEqual(FALLBACK);
    expect(fonts.status).toBe('loading');
  });

  it('대체 글꼴 문서는 옛한글 글꼴(그 문서가 쓰는 유일한 웹 글꼴)이 오기 전에는 열지 않는다(코덱스 11R)', async () => {
    const fonts = fakeFonts();
    const useLookFonts = await freshHook();
    const { result } = renderHook(() => useLookFonts('exam', 'paper:exam'));
    loadAll();
    await flush();
    act(() => { fonts.startFace('exam'); });
    fonts.startFace();
    const finishYet = fonts.startFace(undefined, '"Nanum Myeongjo YetHangul"');
    await flush(COVER_FONTS_TIMEOUT_MS + 600);
    expect(result.current.fallback).toBe(true);
    expect(result.current.ready).toBe(false);
    act(() => finishYet());
    await flush(600);
    expect(result.current).toEqual(FALLBACK);
  });

  it('옛한글 글꼴마저 상한 안에 안 오면 연다 — 같은 출처 글꼴이 멈춘 것은 앱 서버가 멈춘 경우다(fail-open)', async () => {
    const fonts = fakeFonts();
    const useLookFonts = await freshHook();
    const { result } = renderHook(() => useLookFonts('exam', 'paper:exam'));
    loadAll();
    await flush();
    act(() => { fonts.startFace('exam'); });
    fonts.startFace(undefined, '"Nanum Barun Gothic YetHangul"');
    await flush(COVER_FONTS_TIMEOUT_MS + 600);
    expect(result.current.fallback).toBe(true);
    expect(result.current.ready).toBe(false);
    await flush(COVER_FONTS_TIMEOUT_MS);
    expect(result.current).toEqual(FALLBACK);
  });

  it('문서가 내려갔다 같은 판으로 다시 그려지면 조각을 다시 기다린다(코덱스 2R — 표지 다시 읽기·판 감시)', async () => {
    const fonts = fakeFonts();
    const useLookFonts = await freshHook();
    const { result, rerender } = renderHook(({ look, doc }: Props) => useLookFonts(look, doc), {
      initialProps: { look: 'exam', doc: 'paper:exam' } as Props,
    });
    loadAll();
    await flush();
    expect(result.current.ready).toBe(true);

    rerender({ look: 'exam', doc: null });
    await flush();
    expect(result.current.ready).toBe(false);

    rerender({ look: 'exam', doc: 'paper:exam' });
    expect(result.current.ready).toBe(false);
    act(() => fonts.startLoading());
    await flush();
    expect(result.current.ready).toBe(false);
    act(() => fonts.finish());
    await flush();
    expect(result.current.ready).toBe(true);
  });
});
