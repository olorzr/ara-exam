import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  paper: vi.fn<(id: string) => Promise<string | null>>(async () => 'rev-now'),
  problem: vi.fn<(id: string) => Promise<string | null>>(async () => 'u1'),
}));
vi.mock('@/lib/problem-report/queries', () => ({ fetchPaperRevision: m.paper, fetchProblemRevision: m.problem }));

const { useReportFreshness } = await import('./useReportFreshness');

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
    const changed = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'p', label: '', seenAt: 'u0' }));
    await waitFor(() => expect(changed.result.current).toBe('changed'));
    m.problem.mockRejectedValueOnce(new Error('x'));
    const unknown = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'q', label: '', seenAt: 'u0' }));
    await waitFor(() => expect(unknown.result.current).toBe('unknown'));
  });

  it('문항이 지워졌으면 gone(고쳐짐과 가른다), 저장 항목의 문제지가 없으면 stale', async () => {
    m.problem.mockResolvedValueOnce(null);
    const gone = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'g', label: '', seenAt: 'u1' }));
    await waitFor(() => expect(gone.result.current).toBe('gone'));
    m.paper.mockResolvedValueOnce(null);
    const missing = renderHook(() => useReportFreshness({ kind: 'paperItem', paperId: 'gone', itemId: 'i', revision: 'r', problemId: null, label: '' }));
    await waitFor(() => expect(missing.result.current).toBe('stale'));
  });
});
