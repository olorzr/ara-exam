import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const { fetchImageBlob } = vi.hoisted(() => ({ fetchImageBlob: vi.fn() }));
vi.mock('@/lib/auto-ingest/review-client', () => ({ fetchImageBlob }));

import { AUTHED_IMAGE_CONCURRENCY, useAuthedImages } from './useAuthedImages';

describe('useAuthedImages', () => {
  let counter = 0;
  beforeEach(() => {
    counter = 0;
    fetchImageBlob.mockReset();
    vi.stubGlobal('URL', Object.assign(URL, {
      createObjectURL: vi.fn(() => `blob:${++counter}`),
      revokeObjectURL: vi.fn(),
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('빈 목록이면 받지 않는다', () => {
    const { result } = renderHook(() => useAuthedImages([]));
    expect(result.current.loading).toBe(false);
    expect(fetchImageBlob).not.toHaveBeenCalled();
  });

  it('받은 것은 주소로, 못 받은 것은 실패로', async () => {
    fetchImageBlob.mockImplementation(async (url: string) => (url.endsWith('bad') ? null : new Blob(['x'])));
    const reqs = [{ key: 'a', url: '/a' }, { key: 'b', url: '/bad' }];
    const { result } = renderHook(() => useAuthedImages(reqs));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.urls.get('a')).toMatch(/^blob:/);
    expect(result.current.failed.has('b')).toBe(true);
  });

  it('한 번에 정해진 수까지만 받는다', async () => {
    let active = 0;
    let peak = 0;
    fetchImageBlob.mockImplementation(async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active -= 1;
      return new Blob(['x']);
    });
    const reqs = Array.from({ length: 8 }, (_, i) => ({ key: String(i), url: `/p/${i}` }));
    const { result } = renderHook(() => useAuthedImages(reqs));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.urls.size).toBe(8);
    expect(peak).toBeLessThanOrEqual(AUTHED_IMAGE_CONCURRENCY);
  });

  it('떠나면 만든 주소를 돌려준다', async () => {
    fetchImageBlob.mockResolvedValue(new Blob(['x']));
    const reqs = [{ key: 'a', url: '/a' }];
    const { result, unmount } = renderHook(() => useAuthedImages(reqs));
    await waitFor(() => expect(result.current.loading).toBe(false));
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1');
  });
});
