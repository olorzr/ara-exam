import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { FACETS_REVALIDATE_MS, useFacetRevalidate } from './useFacetRevalidate';
import { ARCHIVE_FACETS_TTL_MS } from '@/lib/problem-bank/facets-cache';

/** 탭 보이기 상태를 바꾸고 알린다 */
function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

afterEach(() => {
  setVisibility('visible');
  vi.useRealTimers();
});

describe('useFacetRevalidate — 열린 화면의 패싯 다시 읽기(sql/121)', () => {
  it('간격은 탭 캐시 유효 시간보다 길다 — 다시 읽을 때 캐시가 이미 지나 있다', () => {
    expect(FACETS_REVALIDATE_MS).toBeGreaterThan(ARCHIVE_FACETS_TTL_MS);
  });

  it('보이는 동안은 간격마다 번호가 오른다', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useFacetRevalidate());
    expect(result.current).toBe(0);
    act(() => { vi.advanceTimersByTime(FACETS_REVALIDATE_MS); });
    expect(result.current).toBe(1);
    act(() => { vi.advanceTimersByTime(FACETS_REVALIDATE_MS); });
    expect(result.current).toBe(2);
  });

  it('숨긴 탭에서는 묻지 않고, 돌아왔을 때 간격이 지났으면 한 번 오른다', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useFacetRevalidate());
    act(() => { setVisibility('hidden'); });
    act(() => { vi.advanceTimersByTime(FACETS_REVALIDATE_MS * 3); });
    expect(result.current).toBe(0);
    act(() => { setVisibility('visible'); });
    expect(result.current).toBe(1);
  });

  it('잠깐 숨겼다 돌아오면 오르지 않는다', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useFacetRevalidate());
    act(() => { setVisibility('hidden'); });
    act(() => { vi.advanceTimersByTime(1_000); });
    act(() => { setVisibility('visible'); });
    expect(result.current).toBe(0);
  });
});
