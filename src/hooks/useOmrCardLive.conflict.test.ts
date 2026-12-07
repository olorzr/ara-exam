import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

// 코덱스 73R — 버린 읽기와 어긋나 다시 읽어도, 열기를 허락하는 것은 누를 때의 **처음** 읽기다
const live = vi.fn();
vi.mock('@/lib/problem-paper/omr-cards', () => ({ fetchOmrCardLive: (id: string) => live(id) }));

const { useOmrCardLive } = await import('./useOmrCardLive');

const CARD = { id: '00000000-0000-4000-8000-000000000060', name: '객관식 60', perSheet: 60 };
const URL = 'https://x.supabase.co/storage/v1/object/public/omr/c60.pdf';

describe('useOmrCardLive.read — 어긋남 뒤 다시 읽기(코덱스 73R)', () => {
  it('누를 때의 읽기가 주소를 못 받았으면 다시 읽기가 주소를 받아도 열기를 허락하지 않는다', async () => {
    live.mockReset();
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });   // 열 때
    const { result } = renderHook(() => useOmrCardLive(CARD));
    await waitFor(() => expect(result.current.latestRead()).not.toBeNull());
    let finishClick: (v: unknown) => void = () => {};
    live.mockImplementationOnce(() => new Promise((r) => { finishClick = r; }));   // 누를 때 — 늦게 와서 주소 없음
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });   // 그 뒤 창 복귀 — 먼저 주소
    live.mockResolvedValue({ missing: false, perSheet: 60, fileUrl: URL });       // 어긋남 뒤 다시 읽기 — 주소
    let got: unknown = 'pending';
    await act(async () => {
      const pdf = result.current.read().then((r) => { got = r; });
      window.dispatchEvent(new Event('focus'));
      await new Promise((res) => { setTimeout(res, 0); });
      finishClick({ missing: false, perSheet: 60, fileUrl: null });
      await pdf;
    });
    expect(got).toEqual({ drift: null, fileUrl: null });
    expect(live).toHaveBeenCalledTimes(4);   // 어긋남은 다시 읽어 풀었다
    expect(result.current.pending?.()).toBe(false);
  });

  it('누를 때의 읽기가 주소를 받았으면 다시 읽기로 가린 가장 새 주소를 준다', async () => {
    live.mockReset();
    const NEW_URL = `${URL}?v=2`;
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });
    const { result } = renderHook(() => useOmrCardLive(CARD));
    await waitFor(() => expect(result.current.latestRead()).not.toBeNull());
    let finishClick: (v: unknown) => void = () => {};
    live.mockImplementationOnce(() => new Promise((r) => { finishClick = r; }));
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: NEW_URL });
    live.mockResolvedValue({ missing: false, perSheet: 60, fileUrl: NEW_URL });
    let got: unknown = 'pending';
    await act(async () => {
      const pdf = result.current.read().then((r) => { got = r; });
      window.dispatchEvent(new Event('focus'));
      await new Promise((res) => { setTimeout(res, 0); });
      finishClick({ missing: false, perSheet: 60, fileUrl: URL });
      await pdf;
    });
    expect(got).toEqual({ drift: null, fileUrl: NEW_URL, ownHadFileUrl: true });
  });
});
