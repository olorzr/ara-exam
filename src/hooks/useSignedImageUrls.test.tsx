import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const sign = vi.fn<(paths: string[]) => Promise<Map<string, string>>>();
vi.mock('@/lib/problem-bank/storage', () => ({ SIGN_TTL_SECONDS: 3600, signProblemFiles: (paths: string[]) => sign(paths) }));

const { useSignedImageUrls } = await import('./useSignedImageUrls');

beforeEach(() => {
  sign.mockReset();
  sign.mockImplementation(async (paths) => new Map(paths.map((p) => [p, `https://signed/${p}`])));
});

describe('useSignedImageUrls', () => {
  it('바라는 경로의 서명 URL 을 돌려준다', async () => {
    const { result } = renderHook(() => useSignedImageUrls(['a.jpg', 'b.jpg']));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect([...result.current.urls.keys()].sort()).toEqual(['a.jpg', 'b.jpg']);
    expect(result.current.missing).toEqual([]);
  });

  it('기한을 주면 멈춘 서명을 못 받은 것으로 내고, 다시 시도하면 받는다(코덱스 미니모의 r98)', async () => {
    sign.mockImplementationOnce(() => new Promise(() => {}));
    const { result } = renderHook(() => useSignedImageUrls(['a.jpg'], 10));
    await waitFor(() => expect(result.current).toMatchObject({ loading: false, missing: ['a.jpg'] }));
    act(() => result.current.reload());
    expect(result.current.loading).toBe(true); // 새 서명이 올 때까지 받는 중(코덱스 미니모의 r100)
    await waitFor(() => expect(result.current).toMatchObject({ loading: false, missing: [] }));
  });

  it('기한을 주면 서명이 만료되기 전에 스스로 새로 받는다 — 시계가 앞서면 창으로 돌아온 순간에도(코덱스 미니모의 r104)', async () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useSignedImageUrls(['a.jpg'], 10));
      renderHook(() => useSignedImageUrls(['b.jpg'])); // 기한이 없으면 예전 그대로
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(sign).toHaveBeenCalledTimes(2);
      await act(async () => { await vi.advanceTimersByTimeAsync(54 * 60_000); });
      expect(result.current).toMatchObject({ attempt: 0, loading: false });
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      await act(async () => { await vi.advanceTimersByTimeAsync(0); }); // 새 서명이 화면에 든다
      expect(sign).toHaveBeenCalledTimes(3);
      expect(result.current).toMatchObject({ attempt: 1, loading: false });
      vi.setSystemTime(Date.now() + 2 * 3600_000); // 맥이 잠들어 타이머가 멈췄다 깨어났다
      act(() => { window.dispatchEvent(new Event('focus')); });
      expect(result.current.loading).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('만료는 서명을 청한 때부터 센다 — 응답이 온 뒤 오래 멈췄다 깨어나면 바로 새로 받는다(코덱스 미니모의 r105)', async () => {
    vi.useFakeTimers();
    try {
      sign.mockImplementationOnce(async (paths) => {
        vi.setSystemTime(Date.now() + 2 * 3600_000); // 응답과 화면 반영 사이에 맥이 잠들었다
        return new Map(paths.map((p) => [p, `https://old/${p}`]));
      });
      const { result } = renderHook(() => useSignedImageUrls(['a.jpg'], 10_000));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(sign).toHaveBeenCalledTimes(2);
      expect(result.current.urls.get('a.jpg')).toBe('https://signed/a.jpg');
    } finally {
      vi.useRealTimers();
    }
  });

  it('기한이 없으면 다시 시도하는 동안 예전처럼 받아 둔 것을 그대로 낸다', async () => {
    const { result } = renderHook(() => useSignedImageUrls(['a.jpg']));
    await waitFor(() => expect(result.current.loading).toBe(false));
    sign.mockImplementationOnce(() => new Promise(() => {}));
    act(() => result.current.reload());
    expect(result.current).toMatchObject({ loading: false, missing: [] });
  });

  it('바라는 경로가 줄면 옛 URL 을 내주지 않는다 — 비면 빈 지도다', async () => {
    const { result, rerender } = renderHook(({ paths }) => useSignedImageUrls(paths), {
      initialProps: { paths: ['a.jpg', 'b.jpg'] },
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    rerender({ paths: ['a.jpg'] });
    expect([...result.current.urls.keys()]).toEqual(['a.jpg']);

    rerender({ paths: [] });
    expect(result.current.urls.size).toBe(0);
    expect(result.current.loading).toBe(false);
    expect(result.current.missing).toEqual([]);
  });

  it('바라는 것이 그대로면 같은 지도를 내준다 — 렌더마다 새 지도면 그걸 바라보는 확인이 공연히 다시 돈다', async () => {
    const { result, rerender } = renderHook(({ paths }) => useSignedImageUrls(paths), {
      initialProps: { paths: ['a.jpg'] },
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    const first = result.current.urls;
    rerender({ paths: ['a.jpg'] });
    expect(result.current.urls).toBe(first);

    rerender({ paths: [] });
    const empty = result.current.urls;
    rerender({ paths: [] });
    expect(result.current.urls).toBe(empty);
  });

  it('다시 서명을 기다리는 동안에도 렌더마다 새 지도를 내주지 않는다 — 인쇄 화면이 그 참조로 다시 쪼개 끝없이 돈다', async () => {
    const { result, rerender } = renderHook(({ paths }) => useSignedImageUrls(paths), {
      initialProps: { paths: ['a.jpg', 'b.jpg'] },
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    sign.mockImplementation(() => new Promise(() => {}));
    rerender({ paths: ['a.jpg'] });
    const first = result.current.urls;
    expect([...first.keys()]).toEqual(['a.jpg']);
    rerender({ paths: ['a.jpg'] });
    rerender({ paths: ['a.jpg'] });
    expect(result.current.urls).toBe(first);
  });
});
