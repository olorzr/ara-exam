import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  designFromSearch, readBookletDuplex, readPaperDesign, readPaperPrintLayout, readPaperTrimWorks, subscribePaperTrimWorks,
  trimFromSearch, writeBookletDuplex, writePaperDesign, writePaperPrintLayout, writePaperTrimWorks,
} from './print-layout-pref';

/**
 * ⚠️ 이 테스트 환경의 `window.localStorage` 는 **메서드가 없는 빈 객체**다(jsdom 28 + vitest 4).
 *    그대로 두면 모든 호출이 예외로 떨어져 '기본값' 만 확인하게 되므로, 진짜 저장소를 흉내 내
 *    읽기·쓰기 경로를 본다. 접근 자체가 막히는 경우는 마지막 테스트가 따로 본다.
 */
function fakeStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => { map.delete(k); },
    setItem: (k: string, v: string) => { map.set(k, v); },
  };
}

function setStorage(value: unknown) {
  Object.defineProperty(window, 'localStorage', {
    value, configurable: true, writable: true,
  });
}

const original = Object.getOwnPropertyDescriptor(window, 'localStorage');

describe('print-layout-pref', () => {
  beforeEach(() => setStorage(fakeStorage()));
  afterEach(() => {
    if (original) Object.defineProperty(window, 'localStorage', original);
  });

  it('저장된 것이 없으면 낱장이다', () => {
    expect(readPaperPrintLayout()).toBe('single');
  });

  it('쓴 값을 그대로 읽는다 — 새로고침해도 고른 방식이 남는다', () => {
    writePaperPrintLayout('booklet');
    expect(readPaperPrintLayout()).toBe('booklet');
  });

  it('모르는 값이 저장돼 있으면 낱장으로 떨어진다', () => {
    window.localStorage.setItem('ara-paper-print-layout', 'a5');
    expect(readPaperPrintLayout()).toBe('single');
  });

  it('모르는 값은 저장하지 않는다 — 앞서 고른 것을 덮지 않는다', () => {
    writePaperPrintLayout('booklet');
    writePaperPrintLayout('a5' as never);
    expect(readPaperPrintLayout()).toBe('booklet');
  });

  it('저장소 접근이 막혀도(시크릿 모드) 던지지 않고 기본값으로 돈다', () => {
    setStorage({
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    });
    expect(readPaperPrintLayout()).toBe('single');
    expect(() => writePaperPrintLayout('booklet')).not.toThrow();
  });

  it('중철 양면 넘김 방향 — 처음엔 짧은 쪽, 긴 쪽을 고르면 새로고침해도 남는다', () => {
    expect(readBookletDuplex()).toBe('short');
    writeBookletDuplex('long');
    expect(readBookletDuplex()).toBe('long');
    expect(window.localStorage.getItem('ara-paper-booklet-duplex')).toBe('long');
  });

  it('중철 양면 넘김 방향 — 모르는 값은 읽을 때 짧은 쪽, 쓸 때는 무시한다', () => {
    window.localStorage.setItem('ara-paper-booklet-duplex', 'sideways');
    expect(readBookletDuplex()).toBe('short');
    writeBookletDuplex('long');
    writeBookletDuplex('sideways' as never);
    expect(readBookletDuplex()).toBe('long');
  });

  it('저장소가 막혀도 중철 양면 넘김 방향은 짧은 쪽으로 돈다', () => {
    setStorage({
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    });
    expect(readBookletDuplex()).toBe('short');
    expect(() => writeBookletDuplex('long')).not.toThrow();
  });

  it("'묻는 작품만 인쇄' 는 처음에 켜져 있다", () => {
    expect(readPaperTrimWorks()).toBe(true);
  });

  it("'묻는 작품만 인쇄' 를 끄면 새로고침해도 꺼져 있다", () => {
    writePaperTrimWorks(false);
    expect(readPaperTrimWorks()).toBe(false);
    writePaperTrimWorks(true);
    expect(readPaperTrimWorks()).toBe(true);
  });

  it("'묻는 작품만 인쇄' 의 모르는 값은 켜짐으로 읽는다", () => {
    window.localStorage.setItem('ara-paper-trim-works', 'yes');
    expect(readPaperTrimWorks()).toBe(true);
  });

  it("저장소가 막혀도 '묻는 작품만 인쇄' 는 켜짐으로 돈다", () => {
    setStorage({
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    });
    expect(readPaperTrimWorks()).toBe(true);
    expect(() => writePaperTrimWorks(false)).not.toThrow();
  });

  it("다른 탭에서 '묻는 작품만 인쇄' 를 바꾸면 알린다 — 다른 열쇠는 무시, 끊으면 멈춘다(코덱스 r30)", () => {
    const seen: boolean[] = [];
    const stop = subscribePaperTrimWorks((on) => seen.push(on));
    window.localStorage.setItem('ara-paper-trim-works', '0');
    window.dispatchEvent(new StorageEvent('storage', { key: 'ara-paper-trim-works' }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'ara-paper-design' }));
    stop();
    window.dispatchEvent(new StorageEvent('storage', { key: 'ara-paper-trim-works' }));
    expect(seen).toEqual([false]);
  });

  it('시험지 디자인 — 처음엔 기본, 고르면 새로고침해도 남는다', () => {
    expect(readPaperDesign()).toBe('classic');
    writePaperDesign('exam');
    expect(readPaperDesign()).toBe('exam');
    expect(window.localStorage.getItem('ara-paper-design')).toBe('exam');
    writePaperDesign('school');
    expect(readPaperDesign()).toBe('school');
  });

  it('시험지 디자인 — 모르는 값은 읽을 때 기본, 쓸 때는 무시한다', () => {
    window.localStorage.setItem('ara-paper-design', 'toeic');
    expect(readPaperDesign()).toBe('classic');
    writePaperDesign('school');
    writePaperDesign('toeic' as never);
    expect(readPaperDesign()).toBe('school');
  });

  it('저장소가 막혀도 시험지 디자인은 기본으로 돈다', () => {
    setStorage({
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    });
    expect(readPaperDesign()).toBe('classic');
    expect(() => writePaperDesign('exam')).not.toThrow();
  });
});

describe('designFromSearch', () => {
  it('주소의 아는 디자인만 읽는다', () => {
    expect(designFromSearch('?design=exam')).toBe('exam');
    expect(designFromSearch('?set=1&design=school')).toBe('school');
    expect(designFromSearch('?design=fancy')).toBeNull();
    expect(designFromSearch('')).toBeNull();
  });
});

describe('trimFromSearch', () => {
  it('주소의 1·0 만 읽고 나머지는 저장값에 맡긴다', () => {
    expect(trimFromSearch('?design=exam&trim=1')).toBe(true);
    expect(trimFromSearch('?trim=0')).toBe(false);
    expect(trimFromSearch('?trim=yes')).toBeNull();
    expect(trimFromSearch('')).toBeNull();
  });
});
