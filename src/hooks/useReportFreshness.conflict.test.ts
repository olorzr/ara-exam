import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  paper: vi.fn<(id: string) => Promise<string | null>>(async () => 'rev-now'),
  problem: vi.fn<(id: string) => Promise<unknown>>(async () => ({ problem: 'u1', source: 's1', passage: 'g1' })),
}));
vi.mock('@/lib/problem-report/queries', () => ({ fetchPaperRevision: m.paper, fetchProblemRevisions: m.problem }));

const { FRESHNESS_TIMEOUT_MS, useReportFreshness } = await import('./useReportFreshness');

/** 판을 실은 신고가 거절된 뒤 · 확인 실패로 보낼 때 싣는 판 */
describe('useReportFreshness 거절 뒤', () => {
  it('판을 실은 신고가 거절된 뒤에는 판을 제대로 읽기 전엔 ok 를 주지 않는다', async () => {
    m.problem.mockResolvedValueOnce({ problem: 'u0' });
    const hook = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'conf', label: '', seen: { problem: 'u0' } }));
    await waitFor(() => expect(hook.result.current.value).toBe('fresh'));
    act(() => { hook.result.current.markConflict(); });
    let outcome = '';
    for (let i = 0; i < 2; i += 1) {
      m.problem.mockRejectedValueOnce(new Error('x'));
      let needsRead: boolean | undefined;
      await act(async () => { const r = await hook.result.current.recheck(); outcome = r.outcome; needsRead = r.needsRead; });
      expect(outcome).toBe('unverified');
      expect(needsRead).toBe(true);
    }
    m.problem.mockResolvedValueOnce({ problem: 'u0' });
    await act(async () => { outcome = (await hook.result.current.recheck()).outcome; });
    expect(outcome).toBe('ok');
  });

  it('거절 뒤 늦게라도 판을 읽으면 막힘이 풀리고, 다음 누름은 그 판을 실어 보낸다', async () => {
    vi.useFakeTimers();
    try {
      m.problem.mockResolvedValueOnce({ problem: 'u0' });
      const hook = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'conf-late', label: '', seen: { problem: 'u0' } }));
      await act(async () => { await Promise.resolve(); });
      act(() => { hook.result.current.markConflict(); });
      let resolveRe: (v: unknown) => void = () => {};
      m.problem.mockImplementationOnce(() => new Promise((r) => { resolveRe = r; }));
      let pending: Promise<{ outcome: string; needsRead?: boolean }> = Promise.resolve({ outcome: 'ok' });
      act(() => { pending = hook.result.current.recheck(); });
      let r: { outcome: string; needsRead?: boolean; seen?: unknown } = { outcome: '' };
      await act(async () => { vi.advanceTimersByTime(FRESHNESS_TIMEOUT_MS); r = await pending; });
      expect(r).toMatchObject({ outcome: 'unverified', needsRead: true });
      await act(async () => { resolveRe({ problem: 'u0' }); });
      m.problem.mockImplementationOnce(() => new Promise(() => {}));
      let next: Promise<{ outcome: string; seen?: unknown }> = Promise.resolve({ outcome: '' });
      act(() => { next = hook.result.current.recheck(); });
      await act(async () => { vi.advanceTimersByTime(FRESHNESS_TIMEOUT_MS); r = await next; });
      expect(r).toEqual({ outcome: 'ok', seen: { problem: 'u0' } });
    } finally {
      vi.useRealTimers();
    }
  });

  it('거절 뒤 다시 읽기를 못 하면 needsRead 를 켜고, 판을 읽으면 끈다', async () => {
    m.problem.mockResolvedValueOnce({ problem: 'u0' });
    const hook = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'nr', label: '', seen: { problem: 'u0' } }));
    await waitFor(() => expect(hook.result.current.value).toBe('fresh'));
    act(() => { hook.result.current.markConflict(); });
    m.problem.mockRejectedValueOnce(new Error('x'));
    await act(async () => { await hook.result.current.recheck(); });
    expect(hook.result.current.needsRead).toBe(true);
    m.problem.mockResolvedValueOnce({ problem: 'u0' });
    await act(async () => { await hook.result.current.recheck(); });
    expect(hook.result.current.needsRead).toBe(false);
  });
  it('확인 실패로 보낼 때 읽어서 보여 준 판이 없으면 카드가 보여 준 판을 싣는다(서버가 견준다)', async () => {
    vi.useFakeTimers();
    try {
      m.problem.mockImplementationOnce(() => new Promise(() => {}));
      const hook = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'card-seen', label: '', seen: { problem: 'u0', source: 's0' } }));
      act(() => { vi.advanceTimersByTime(FRESHNESS_TIMEOUT_MS); });
      expect(hook.result.current.value).toBe('unknown');
      m.problem.mockRejectedValueOnce(new Error('x'));
      let r: { outcome: string; seen?: unknown } = { outcome: '' };
      await act(async () => { r = await hook.result.current.recheck(); });
      expect(r).toEqual({ outcome: 'ok', seen: { problem: 'u0', source: 's0' } });
    } finally {
      vi.useRealTimers();
    }
  });

  it('거절보다 먼저 시작한 읽기가 늦게 와도 막힘을 풀지 않는다 — 그 뒤에 시작한 읽기만 푼다', async () => {
    vi.useFakeTimers();
    try {
      m.problem.mockResolvedValueOnce({ problem: 'u0' });
      const hook = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'pre', label: '', seen: { problem: 'u0' } }));
      await act(async () => { await Promise.resolve(); });
      let resolveRe: (v: unknown) => void = () => {};
      m.problem.mockImplementationOnce(() => new Promise((r) => { resolveRe = r; }));
      let pending: Promise<{ outcome: string }> = Promise.resolve({ outcome: '' });
      act(() => { pending = hook.result.current.recheck(); });
      await act(async () => { vi.advanceTimersByTime(FRESHNESS_TIMEOUT_MS); await pending; });
      act(() => { hook.result.current.markConflict(); });
      await act(async () => { resolveRe({ problem: 'u0' }); });
      m.problem.mockRejectedValueOnce(new Error('x'));
      let r: { outcome: string; needsRead?: boolean } = { outcome: '' };
      await act(async () => { r = await hook.result.current.recheck(); });
      expect(r).toMatchObject({ outcome: 'unverified', needsRead: true });
      m.problem.mockResolvedValueOnce({ problem: 'u0' });
      await act(async () => { r = await hook.result.current.recheck(); });
      expect(r.outcome).toBe('ok');
      expect(hook.result.current.needsRead).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('거절 뒤 자동 다시 읽기가 도는 사이 누르면, 둘 다 같은 새 판을 읽어도 누름은 한 번 멈춘다', async () => {
    m.problem.mockResolvedValueOnce({ problem: 'u0' });
    const hook = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'auto', label: '', seen: { problem: 'u0' } }));
    await waitFor(() => expect(hook.result.current.value).toBe('fresh'));
    let resolveAuto: (v: unknown) => void = () => {};
    let resolveClick: (v: unknown) => void = () => {};
    m.problem.mockImplementationOnce(() => new Promise((r) => { resolveAuto = r; }));
    m.problem.mockImplementationOnce(() => new Promise((r) => { resolveClick = r; }));
    let auto: Promise<{ outcome: string }> = Promise.resolve({ outcome: '' });
    let click: Promise<{ outcome: string }> = Promise.resolve({ outcome: '' });
    act(() => { auto = hook.result.current.recheck(false); });
    act(() => { click = hook.result.current.recheck(); });
    let outcome = '';
    await act(async () => {
      resolveAuto({ problem: 'u1' });
      await auto;
      resolveClick({ problem: 'u1' });
      outcome = (await click).outcome;
    });
    expect(outcome).toBe('moved');
    // 멈추고 안내했으니 다음 누름은 보낸다
    m.problem.mockResolvedValueOnce({ problem: 'u1' });
    await act(async () => { outcome = (await hook.result.current.recheck()).outcome; });
    expect(outcome).toBe('ok');
  });

});
