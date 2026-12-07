import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const rpc = vi.fn();
const toast = { error: vi.fn() };
const requestOmrCardListReload = vi.fn();
const registerCreatedPaper = vi.fn();
vi.mock('sonner', () => ({ toast }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock('@/lib/problem-paper/omr-card-refresh', async (orig) => ({
  ...(await orig<typeof import('@/lib/problem-paper/omr-card-refresh')>()),
  requestOmrCardListReload: () => requestOmrCardListReload(),
}));

const omrCardKept = vi.fn(async () => true);
vi.mock('@/lib/problem-paper/omr-card-kept', async (orig) => ({
  ...(await orig<typeof import('@/lib/problem-paper/omr-card-kept')>()),
  omrCardKept: (...a: unknown[]) => omrCardKept(...(a as [])),
}));
vi.mock('@/lib/problem-paper/create-grade-sync', () => ({
  registerCreatedPaper: (...a: unknown[]) => registerCreatedPaper(...a),
}));

const { usePaperCreateSave } = await import('./usePaperCreateSave');
const { DEFAULT_PAPER_SETTINGS } = await import('@/lib/problem-paper/settings');

const paper = {
  items: [{ problemId: 'q1', passageId: null }],
  title: '새 문제지',
  settings: { ...DEFAULT_PAPER_SETTINGS },
  omrPlan: null,
};

beforeEach(() => {
  rpc.mockReset();
  toast.error.mockReset();
  requestOmrCardListReload.mockReset();
  registerCreatedPaper.mockReset();
  registerCreatedPaper.mockResolvedValue(undefined);
});

describe('usePaperCreateSave', () => {
  it('만들면 id 를 돌려준다', async () => {
    rpc.mockResolvedValue({ data: 'paper-1', error: null });
    const { result } = renderHook(() => usePaperCreateSave(paper));
    let id: string | null = null;
    await act(async () => { id = await result.current.save(); });
    expect(id).toBe('paper-1');
    expect(rpc).toHaveBeenCalledWith('create_problem_paper', expect.objectContaining({ p_title: '새 문제지' }));
  });

  it('만든 뒤 성적 등록이 끝날 때까지 저장 중이다(코덱스 36R — 카드 문제지는 등록을 기다린다)', async () => {
    rpc.mockResolvedValue({ data: 'paper-1', error: null });
    let finish: () => void = () => {};
    registerCreatedPaper.mockReturnValue(new Promise<void>((r) => { finish = r; }));
    const { result } = renderHook(() => usePaperCreateSave(paper));
    let pending: Promise<string | null> = Promise.resolve(null);
    act(() => { pending = result.current.save(); });
    await vi.waitFor(() => expect(registerCreatedPaper).toHaveBeenCalledWith('paper-1', paper.settings));
    expect(result.current.saving).toBe(true);
    let id: string | null = null;
    await act(async () => { finish(); id = await pending; });
    expect(id).toBe('paper-1');
    expect(result.current.saving).toBe(false);
  });

  it('만들기가 실패하면 성적에 보내지 않는다', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '23514', hint: null, message: '같은 문항이 두 번 들어 있습니다' } });
    const { result } = renderHook(() => usePaperCreateSave(paper));
    await act(async () => { await result.current.save(); });
    expect(registerCreatedPaper).not.toHaveBeenCalled();
  });

  it('카드가 거절되면 카드 목록을 다시 읽게 한다(코덱스 14R)', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '23514', hint: 'omr_card', message: '고른 OMR 카드(객관식 30)를 쓸 수 없어요' } });
    const { result } = renderHook(() => usePaperCreateSave(paper));
    let id: string | null = 'x';
    await act(async () => { id = await result.current.save(); });
    expect(id).toBeNull();
    expect(requestOmrCardListReload).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith('고른 OMR 카드(객관식 30)를 쓸 수 없어요');
  });

  it('다른 실패는 목록을 다시 읽지 않는다', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '23514', hint: null, message: '같은 문항이 두 번 들어 있습니다' } });
    const { result } = renderHook(() => usePaperCreateSave(paper));
    await act(async () => { await result.current.save(); });
    expect(requestOmrCardListReload).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it('고른 카드가 저장되지 않았으면(sql/122 전의 DB) 알리고 카드 없는 문제지로 등록한다(코덱스 45R)', async () => {
    rpc.mockResolvedValue({ data: 'paper-1', error: null });
    omrCardKept.mockResolvedValueOnce(false);
    const card = { id: '00000000-0000-4000-8000-000000000030', name: '객관식 30', perSheet: 30 };
    const settings = { ...DEFAULT_PAPER_SETTINGS, omr: true, omrCard: card };
    const { result } = renderHook(() => usePaperCreateSave({ ...paper, settings }));
    await act(async () => { await result.current.save(); });
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('카드가 문제지에 저장되지 않았어요'), expect.anything());
    expect(registerCreatedPaper).toHaveBeenCalledWith('paper-1', expect.objectContaining({ omr: true, omrCard: undefined }));
  });
});
