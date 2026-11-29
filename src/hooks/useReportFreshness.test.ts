import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  paper: vi.fn<(id: string) => Promise<string | null>>(async () => 'rev-now'),
  problem: vi.fn<(id: string) => Promise<unknown>>(async () => ({ problem: 'u1', source: 's1', passage: 'g1' })),
}));
vi.mock('@/lib/problem-report/queries', () => ({ fetchPaperRevision: m.paper, fetchProblemRevisions: m.problem }));

const { FRESHNESS_TIMEOUT_MS, useReportFreshness } = await import('./useReportFreshness');

describe('useReportFreshness', () => {
  it('문제지 번호판·판 없는 문항은 견주지 않는다', () => {
    expect(renderHook(() => useReportFreshness({ kind: 'paper', paperId: 'x', revision: 'r' })).result.current).toBe('fresh');
    expect(renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'p', label: '' })).result.current).toBe('fresh');
  });

  it('저장 항목 — 문제지 판이 다르면 stale, 같으면 fresh(읽는 동안은 checking)', async () => {
    const item = { kind: 'paperItem' as const, paperId: 'pp', itemId: 'i', problemId: null, label: '' };
    const stale = renderHook(() => useReportFreshness({ ...item, revision: 'rev-old' }));
    expect(stale.result.current).toBe('checking');
    await waitFor(() => expect(stale.result.current).toBe('stale'));
    const fresh = renderHook(() => useReportFreshness({ ...item, revision: 'rev-now' }));
    await waitFor(() => expect(fresh.result.current).toBe('fresh'));
  });

  it('문항 — 카드를 띄운 판과 다르면 changed, 못 읽으면 unknown', async () => {
    const changed = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'p', label: '', seen: { problem: 'u0' } }));
    await waitFor(() => expect(changed.result.current).toBe('changed'));
    m.problem.mockRejectedValueOnce(new Error('x'));
    const unknown = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'q', label: '', seen: { problem: 'u0' } }));
    await waitFor(() => expect(unknown.result.current).toBe('unknown'));
  });

  it('화면이 본 칸만 견준다 — 출처가 고쳐졌으면 changed, 카드(지문 안 봄)는 지문만 고쳐져도 fresh, 상세 창은 지문도 본다', async () => {
    const source = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'a', label: '', seen: { problem: 'u1', source: 's0' } }));
    await waitFor(() => expect(source.result.current).toBe('changed'));
    const card = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'b', label: '', seen: { problem: 'u1', source: 's1' } }));
    await waitFor(() => expect(card.result.current).toBe('fresh'));
    const detail = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'c', label: '', seen: { problem: 'u1', source: 's1', passage: 'g0' } }));
    await waitFor(() => expect(detail.result.current).toBe('changed'));
    const unlinked = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'd', label: '', seen: { problem: 'u1', source: 's1', passage: null } }));
    await waitFor(() => expect(unlinked.result.current).toBe('changed'));
  });

  it('문항이 지워졌으면 gone(고쳐짐과 가른다), 저장 항목의 문제지가 없으면 stale', async () => {
    m.problem.mockResolvedValueOnce(null);
    const gone = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'g', label: '', seen: { problem: 'u1' } }));
    await waitFor(() => expect(gone.result.current).toBe('gone'));
    m.paper.mockResolvedValueOnce(null);
    const missing = renderHook(() => useReportFreshness({ kind: 'paperItem', paperId: 'gone', itemId: 'i', revision: 'r', problemId: null, label: '' }));
    await waitFor(() => expect(missing.result.current).toBe('stale'));
  });

  it('확인이 멈추면 기한 뒤 unknown(막지 않는다), 늦게 온 답이 바뀜이면 그 값으로 바꾼다', async () => {
    vi.useFakeTimers();
    try {
      let resolve: (v: unknown) => void = () => {};
      m.problem.mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
      const hook = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'slow', label: '', seen: { problem: 'u0' } }));
      expect(hook.result.current).toBe('checking');
      act(() => { vi.advanceTimersByTime(FRESHNESS_TIMEOUT_MS); });
      expect(hook.result.current).toBe('unknown');
      await act(async () => { resolve(null); });
      expect(hook.result.current).toBe('gone');
    } finally {
      vi.useRealTimers();
    }
  });
});
