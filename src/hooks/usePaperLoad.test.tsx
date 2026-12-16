import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const paperRow = {
  id: 'p1', title: '문제지', user_id: 'u1', settings: {}, created_at: '2026-10-25T00:00:00Z', updated_at: '2026-11-12T00:00:00Z',
};
let paperResult: { data: unknown; error: unknown } = { data: paperRow, error: null };
/** 문제지 행 읽기마다 차례로 돌려줄 값 — 비면 paperResult */
let paperQueue: { data: unknown; error: unknown }[] = [];
const itemResult = { data: [{ order_index: 0, snapshot: { kind: 'x' } }], error: null };
const fetchCreatorNames = vi.fn();
let miniMockAnswer: boolean | null = false;
/** 판별 물음마다 차례로 기다릴 답 — 비면 miniMockAnswer */
let miniMockQueue: Promise<boolean | null>[] = [];

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        order: () => chain,
        limit: () => Promise.resolve(itemResult),
        maybeSingle: () => Promise.resolve(table === 'problem_papers' ? (paperQueue.shift() ?? paperResult) : itemResult),
      };
      return chain;
    },
  },
}));
// 미니 모의고사 판별은 서버 라우트로 묻는다(코덱스 r41)
vi.mock('@/lib/auth-fetch', () => ({
  authFetch: async () => {
    const answer = miniMockQueue.length > 0 ? await miniMockQueue.shift() : miniMockAnswer;
    return new Response(JSON.stringify({ ok: true, miniMock: answer }), { status: 200 });
  },
}));
vi.mock('@/lib/creator-names', () => ({ fetchCreatorNames: (...a: unknown[]) => fetchCreatorNames(...a) }));
/** 주소의 조건 */
let query = '';
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(query) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

import { usePaperLoad } from './usePaperLoad';

describe('usePaperLoad', () => {
  beforeEach(() => {
    paperResult = { data: paperRow, error: null };
    paperQueue = [];
    miniMockAnswer = false;
    miniMockQueue = [];
    query = '';
    fetchCreatorNames.mockReset();
  });

  it('문제지·항목과 만든 선생님 이름을 함께 읽은 뒤에 loaded 를 켠다', async () => {
    fetchCreatorNames.mockResolvedValue(new Map([['u1', '송알']]));
    const { result } = renderHook(() => usePaperLoad('p1'));
    expect(result.current.loaded).toBe(false);
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.paper?.id).toBe('p1');
    expect(result.current.items).toHaveLength(1);
    expect(result.current.creatorName).toBe('송알');
    expect(fetchCreatorNames).toHaveBeenCalledWith(['u1']);
  });

  it('미니 모의고사 문제지인지는 문제지 id 로 물어 함께 싣는다(제목과 무관 — 코덱스 r38)', async () => {
    fetchCreatorNames.mockResolvedValue(new Map());
    miniMockAnswer = true;
    const { result } = renderHook(() => usePaperLoad('p1'));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.miniMock).toBe(true);
  });

  it('주소가 디자인·묻는 작품만을 둘 다 정했으면 판별을 기다리지 않고 열고, 답은 뒤에 싣는다(코덱스 r107)', async () => {
    fetchCreatorNames.mockResolvedValue(new Map());
    let answer: (v: boolean) => void = () => {};
    miniMockQueue = [new Promise((resolve) => { answer = resolve; })];
    query = 'design=exam&trim=1';
    const { result } = renderHook(() => usePaperLoad('p1'));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.miniMock).toBeNull();
    answer(true);
    await waitFor(() => expect(result.current.miniMock).toBe(true));
  });

  it('미니 모의고사인지 못 물었으면 null 로 싣고, 다시 물어 고친다(코덱스 r66)', async () => {
    fetchCreatorNames.mockResolvedValue(new Map());
    miniMockAnswer = null;
    const { result } = renderHook(() => usePaperLoad('p1'));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.miniMock).toBeNull();
    miniMockAnswer = true;
    act(() => result.current.recheckMiniMock());
    await waitFor(() => expect(result.current.miniMock).toBe(true));
  });

  it('주소의 id 가 대문자여도 다시 물은 답을 반영한다(코덱스 r76 — DB 는 소문자로 돌려준다)', async () => {
    fetchCreatorNames.mockResolvedValue(new Map());
    miniMockAnswer = null;
    const { result } = renderHook(() => usePaperLoad('P1'));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    miniMockAnswer = true;
    act(() => result.current.recheckMiniMock());
    await waitFor(() => expect(result.current.miniMock).toBe(true));
  });

  it('다시 묻기가 겹치면 가장 늦게 시작한 물음의 답만 반영한다(코덱스 r67)', async () => {
    fetchCreatorNames.mockResolvedValue(new Map());
    miniMockAnswer = null;
    const { result } = renderHook(() => usePaperLoad('p1'));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    let answerFirst: (v: boolean | null) => void = () => {};
    let answerSecond: (v: boolean | null) => void = () => {};
    miniMockQueue = [
      new Promise((r) => { answerFirst = r; }),
      new Promise((r) => { answerSecond = r; }),
    ];
    act(() => result.current.recheckMiniMock());
    act(() => result.current.recheckMiniMock());
    await act(async () => { answerSecond(true); });
    await waitFor(() => expect(result.current.miniMock).toBe(true));
    await act(async () => { answerFirst(null); });
    await new Promise((r) => setTimeout(r, 0));
    expect(result.current.miniMock).toBe(true);
  });

  it("'이대로 인쇄' 로 다시 묻기를 버리면 늦게 온 답을 반영하지 않는다(코덱스 r68)", async () => {
    fetchCreatorNames.mockResolvedValue(new Map());
    miniMockAnswer = null;
    const { result } = renderHook(() => usePaperLoad('p1'));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    let answer: (v: boolean | null) => void = () => {};
    miniMockQueue = [new Promise((r) => { answer = r; })];
    act(() => result.current.recheckMiniMock());
    act(() => result.current.dropMiniMockRecheck());
    await act(async () => { answer(true); });
    await new Promise((r) => setTimeout(r, 0));
    expect(result.current.miniMock).toBeNull();
  });

  it('이름을 못 읽으면 빈 이름으로 그대로 연다', async () => {
    fetchCreatorNames.mockResolvedValue(new Map());
    const { result } = renderHook(() => usePaperLoad('p1'));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.paper).not.toBeNull();
    expect(result.current.creatorName).toBe('');
  });

  it('조회가 실패하면 문제지 없이 loaded', async () => {
    paperResult = { data: null, error: new Error('network') };
    const { result } = renderHook(() => usePaperLoad('p1'));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.paper).toBeNull();
    expect(fetchCreatorNames).not.toHaveBeenCalled();
  });

  it('항목을 읽는 사이 문제지가 고쳐졌으면 다시 읽어 같은 판으로 연다(섞인 문제지를 인쇄하지 않는다)', async () => {
    fetchCreatorNames.mockResolvedValue(new Map());
    const v2 = { ...paperRow, title: '고친 문제지', updated_at: '2026-11-12T01:00:00Z' };
    paperQueue = [
      { data: paperRow, error: null }, { data: { updated_at: v2.updated_at }, error: null }, // 1차: 판이 바뀜
      { data: v2, error: null }, { data: { updated_at: v2.updated_at }, error: null }, // 2차: 같음
    ];
    const { result } = renderHook(() => usePaperLoad('p1'));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.paper?.title).toBe('고친 문제지');
  });
});

