import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';

let search = '';
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(search) }));

import { usePaperPrintPrefs } from './usePaperPrintPrefs';
import { writePaperDesign, writePaperTrimWorks } from '@/lib/problem-paper/print-layout-pref';

/** 확정한 미니 모의고사 문제지(문제지 id 로 물은 답) */
const MINI = true;

/** 다른 탭이 '묻는 작품만' 을 바꾼 것처럼 — 저장하고 storage 이벤트를 보낸다 */
function otherTabTrim(on: boolean) {
  writePaperTrimWorks(on);
  window.dispatchEvent(new StorageEvent('storage', { key: null }));
}

/** 다른 탭이 시험지 디자인을 바꾼 것처럼 */
function otherTabDesign(design: Parameters<typeof writePaperDesign>[0]) {
  writePaperDesign(design);
  window.dispatchEvent(new StorageEvent('storage', { key: null }));
}

/** 이 테스트 환경의 localStorage 는 메서드 없는 빈 객체라 진짜처럼 흉내 낸다(print-layout-pref.test 와 같다) */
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
const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
afterEach(() => { if (original) Object.defineProperty(window, 'localStorage', original); });

beforeEach(() => {
  search = '';
  Object.defineProperty(window, 'localStorage', { value: fakeStorage(), configurable: true, writable: true });
  writePaperDesign('classic');
  writePaperTrimWorks(false);
});

describe('usePaperPrintPrefs', () => {
  it('확정한 미니 모의고사 문제지는 주소가 없어도 수능형 + 묻는 작품만으로 연다(코덱스 r36)', () => {
    const { result } = renderHook(() => usePaperPrintPrefs(MINI));
    expect(result.current.design).toBe('exam');
    expect(result.current.trimWorks).toBe(true);
  });

  it('보통 문제지는 기억한 값 — 제목이 미니 모의고사 꼴이어도(코덱스 r38)', () => {
    const { result } = renderHook(() => usePaperPrintPrefs(false));
    expect(result.current.design).toBe('classic');
    expect(result.current.trimWorks).toBe(false);
  });

  it('미니 모의고사 여부를 늦게 알아도 문제지가 정한 값으로 바뀐다', () => {
    const { result, rerender } = renderHook(({ t }) => usePaperPrintPrefs(t), { initialProps: { t: undefined as boolean | undefined } });
    expect(result.current.design).toBe('classic');
    rerender({ t: MINI });
    expect(result.current.design).toBe('exam');
    expect(result.current.trimWorks).toBe(true);
  });

  it('주소·문제지가 정한 화면은 다른 탭의 바꿈에 안 덮인다(코덱스 r36)', () => {
    search = 'design=exam&trim=1';
    const { result } = renderHook(() => usePaperPrintPrefs(false));
    act(() => otherTabTrim(false));
    expect(result.current.trimWorks).toBe(true);
    const mini = renderHook(() => usePaperPrintPrefs(MINI));
    act(() => otherTabTrim(false));
    expect(mini.result.current.trimWorks).toBe(true);
  });

  it('정한 것이 없는 화면은 다른 탭을 따라간다 — 이 화면에서 고른 뒤에도(코덱스 r31)', () => {
    const { result } = renderHook(() => usePaperPrintPrefs(false));
    act(() => result.current.changeTrimWorks(true));
    expect(result.current.trimWorks).toBe(true);
    act(() => otherTabTrim(false));
    expect(result.current.trimWorks).toBe(false);
  });

  it('디자인도 정한 것이 없는 화면만 다른 탭을 따라간다(코덱스 r37)', () => {
    const { result } = renderHook(() => usePaperPrintPrefs(false));
    act(() => result.current.changeDesign('exam'));
    act(() => otherTabDesign('school'));
    expect(result.current.design).toBe('school');
    search = 'design=exam';
    const fixed = renderHook(() => usePaperPrintPrefs(false));
    act(() => otherTabDesign('classic'));
    expect(fixed.result.current.design).toBe('exam');
    search = '';
    const mini = renderHook(() => usePaperPrintPrefs(MINI));
    act(() => otherTabDesign('school'));
    expect(mini.result.current.design).toBe('exam');
  });

  it('이 화면에서 고르면 문제지가 정한 값보다 먼저다', () => {
    const { result } = renderHook(() => usePaperPrintPrefs(MINI));
    act(() => { result.current.changeDesign('school'); result.current.changeTrimWorks(false); });
    expect(result.current.design).toBe('school');
    expect(result.current.trimWorks).toBe(false);
  });

  it('미니 모의고사인지 못 물었으면 인쇄를 잠그고, 주소가 둘 다 정했거나 그대로 인쇄를 고르면 푼다(코덱스 r66)', () => {
    expect(renderHook(() => usePaperPrintPrefs(undefined)).result.current.identityBlocked).toBe(false);
    expect(renderHook(() => usePaperPrintPrefs(false)).result.current.identityBlocked).toBe(false);
    const unknown = renderHook(() => usePaperPrintPrefs(null));
    expect(unknown.result.current.identityBlocked).toBe(true);
    expect(unknown.result.current.design).toBe('classic');
    act(() => unknown.result.current.skipIdentity());
    expect(unknown.result.current.identityBlocked).toBe(false);
    search = 'design=exam';
    expect(renderHook(() => usePaperPrintPrefs(null)).result.current.identityBlocked).toBe(true);
    search = 'design=exam&trim=1';
    expect(renderHook(() => usePaperPrintPrefs(null)).result.current.identityBlocked).toBe(false);
  });
});
