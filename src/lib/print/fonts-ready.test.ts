import { afterEach, describe, expect, it } from 'vitest';
import { areFontsReady, loadingFontFaces } from './fonts-ready';

const setFonts = (value: unknown) => Object.defineProperty(document, 'fonts', { configurable: true, value });

describe('areFontsReady', () => {
  afterEach(() => { Reflect.deleteProperty(document, 'fonts'); });

  it('글꼴을 받는 중이면 아니다', () => {
    setFonts({ status: 'loading' });
    expect(areFontsReady()).toBe(false);
  });

  it('다 받았으면 그렇다', () => {
    setFonts({ status: 'loaded' });
    expect(areFontsReady()).toBe(true);
  });

  it('전체 상태가 받는 중이어도 목록에 받는 글꼴이 없으면 끝났다 — 꺼 둔 시트의 멈춘 글꼴은 목록에서 빠진다(크롬 실측)', () => {
    const faces = [{ status: 'loaded' }, { status: 'error' }];
    setFonts({ status: 'loading', forEach: (cb: (f: unknown) => void) => faces.forEach(cb) });
    expect(areFontsReady()).toBe(true);
    expect(loadingFontFaces()).toEqual([]);
  });

  it('목록에 받는 글꼴이 있으면 그것만 돌려준다', () => {
    const loading = { status: 'loading' };
    setFonts({ status: 'loading', forEach: (cb: (f: unknown) => void) => [{ status: 'loaded' }, loading].forEach(cb) });
    expect(areFontsReady()).toBe(false);
    expect(loadingFontFaces()).toEqual([loading]);
  });

  it('받는 중인데 목록을 훑을 수 없으면 모른다(null) — 끝나지 않은 것으로 본다', () => {
    setFonts({ status: 'loading' });
    expect(loadingFontFaces()).toBeNull();
  });

  it('글꼴 API 가 없는 환경에서는 끝난 것으로 본다 — 쪼개기가 영영 안 돌면 안 된다', () => {
    expect(areFontsReady()).toBe(true);
  });
});
