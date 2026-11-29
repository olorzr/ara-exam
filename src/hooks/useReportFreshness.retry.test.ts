import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  paper: vi.fn<(id: string) => Promise<string | null>>(async () => 'rev-now'),
  problem: vi.fn<(id: string) => Promise<unknown>>(async () => ({ problem: 'u1', source: 's1', passage: 'g1' })),
}));
vi.mock('@/lib/problem-report/queries', () => ({ fetchPaperRevision: m.paper, fetchProblemRevisions: m.problem }));

const { FRESHNESS_TIMEOUT_MS, useReportFreshness } = await import('./useReportFreshness');

/** 보내기 직전 다시 확인·늦게 온 읽기·거절 뒤 — 본 테스트(useReportFreshness.test)가 300줄을 넘어 뗐다 */
describe('useReportFreshness 다시 확인', () => {
  it('확인이 멈추면 기한 뒤 unknown(막지 않는다), 늦게 온 답이 바뀜이면 그 값으로 바꾼다', async () => {
    vi.useFakeTimers();
    try {
      let resolve: (v: unknown) => void = () => {};
      m.problem.mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
      const hook = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'slow', label: '', seen: { problem: 'u0' } }));
      expect(hook.result.current.value).toBe('checking');
      act(() => { vi.advanceTimersByTime(FRESHNESS_TIMEOUT_MS); });
      expect(hook.result.current.value).toBe('unknown');
      await act(async () => { resolve(null); });
      expect(hook.result.current.value).toBe('gone');
    } finally {
      vi.useRealTimers();
    }
  });

  it('보내기 직전 다시 확인 — 새 바뀜이면 true(보내지 말 것), 이미 보여 준 바뀜이면 false, 못 읽으면 false', async () => {
    m.problem.mockResolvedValue({ problem: 'u0', source: 's1', passage: 'g1' });
    const hook = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'r', label: '', seen: { problem: 'u0' } }));
    await waitFor(() => expect(hook.result.current.value).toBe('fresh'));
    m.problem.mockResolvedValue({ problem: 'u1', source: 's1', passage: 'g1' });
    let outcome = '';
    await act(async () => { outcome = (await hook.result.current.recheck()).outcome; });
    expect(outcome).toBe('moved');
    expect(hook.result.current.value).toBe('changed');
    await act(async () => { outcome = (await hook.result.current.recheck()).outcome; });
    expect(outcome).toBe('ok'); // 안내를 보고 다시 누른 것
    // 다시 확인을 못 읽으면 처음엔 '확인 못 함' 을 보이고 멈춘다, 다음 누름은 보낸다
    m.problem.mockRejectedValueOnce(new Error('x'));
    await act(async () => { outcome = (await hook.result.current.recheck()).outcome; });
    expect(outcome).toBe('unverified');
    // 확인된 바뀜은 그대로 두고(머리 줄이 옛 값으로 돌아가지 않게) '확인 못 함' 만 덧붙인다(21R)
    expect(hook.result.current.value).toBe('changed');
    expect(hook.result.current.unverified).toBe(true);
    m.problem.mockRejectedValueOnce(new Error('x'));
    await act(async () => { outcome = (await hook.result.current.recheck()).outcome; });
    expect(outcome).toBe('ok');
    m.problem.mockResolvedValue({ problem: 'u1', source: 's1', passage: 'g1' });
  });

  it('누른 순간 보이던 판으로 견준다 — 기다리는 사이 늦게 온 안내는 새 바뀜이다', async () => {
    vi.useFakeTimers();
    try {
      let resolveOpen: (v: unknown) => void = () => {};
      m.problem.mockImplementationOnce(() => new Promise((r) => { resolveOpen = r; }));
      const hook = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'late', label: '', seen: { problem: 'u0' } }));
      act(() => { vi.advanceTimersByTime(FRESHNESS_TIMEOUT_MS); });
      expect(hook.result.current.value).toBe('unknown');
      let resolveRe: (v: unknown) => void = () => {};
      m.problem.mockImplementationOnce(() => new Promise((r) => { resolveRe = r; }));
      let pending: Promise<{ outcome: string }> = Promise.resolve({ outcome: 'ok' });
      act(() => { pending = hook.result.current.recheck(); });
      await act(async () => { resolveOpen({ problem: 'u1' }); });
      expect(hook.result.current.value).toBe('changed');
      let outcome = '';
      await act(async () => { resolveRe({ problem: 'u1' }); outcome = (await pending).outcome; });
      expect(outcome).toBe('moved');
    } finally {
      vi.useRealTimers();
    }
  });

  it('다시 확인이 실패해도 기다리는 사이 늦게 온 바뀜이면 true', async () => {
    vi.useFakeTimers();
    try {
      let resolveOpen: (v: unknown) => void = () => {};
      m.problem.mockImplementationOnce(() => new Promise((r) => { resolveOpen = r; }));
      const hook = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'late2', label: '', seen: { problem: 'u0' } }));
      act(() => { vi.advanceTimersByTime(FRESHNESS_TIMEOUT_MS); });
      let rejectRe: (e: unknown) => void = () => {};
      m.problem.mockImplementationOnce(() => new Promise((_r, j) => { rejectRe = j; }));
      let pending: Promise<{ outcome: string }> = Promise.resolve({ outcome: 'ok' });
      act(() => { pending = hook.result.current.recheck(); });
      await act(async () => { resolveOpen({ problem: 'u1' }); });
      let outcome = '';
      await act(async () => { rejectRe(new Error('x')); outcome = (await pending).outcome; });
      expect(outcome).toBe('moved');
    } finally {
      vi.useRealTimers();
    }
  });

  it('보내기 직전 확인이 읽은 뒤에 도착한 열 때 확인은 버린다(확인된 지워짐을 덮지 않는다)', async () => {
    let resolveOpen: (v: unknown) => void = () => {};
    m.problem.mockImplementationOnce(() => new Promise((r) => { resolveOpen = r; }));
    const hook = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'race', label: '', seen: { problem: 'u0' } }));
    m.problem.mockResolvedValueOnce(null);
    await act(async () => { await hook.result.current.recheck(); });
    expect(hook.result.current.value).toBe('gone');
    await act(async () => { resolveOpen({ problem: 'u0' }); });
    expect(hook.result.current.value).toBe('gone');
  });

  it('늦게 온 열 때 확인과 실패한 다시 확인이 한 묶음에 와도 바뀜을 놓치지 않는다', async () => {
    vi.useFakeTimers();
    try {
      let resolveOpen: (v: unknown) => void = () => {};
      m.problem.mockImplementationOnce(() => new Promise((r) => { resolveOpen = r; }));
      const hook = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'batch', label: '', seen: { problem: 'u0' } }));
      act(() => { vi.advanceTimersByTime(FRESHNESS_TIMEOUT_MS); });
      let rejectRe: (e: unknown) => void = () => {};
      m.problem.mockImplementationOnce(() => new Promise((_r, j) => { rejectRe = j; }));
      let pending: Promise<{ outcome: string }> = Promise.resolve({ outcome: 'ok' });
      act(() => { pending = hook.result.current.recheck(); });
      let outcome = '';
      await act(async () => {
        resolveOpen({ problem: 'u1' });
        rejectRe(new Error('x'));
        outcome = (await pending).outcome;
      });
      expect(outcome).toBe('moved');
    } finally {
      vi.useRealTimers();
    }
  });

  it('두 읽기가 엇갈리면(늦게 온 열 때 확인이 다른 바뀜) 이번 읽기로 덮지 않고 멈춘다', async () => {
    vi.useFakeTimers();
    try {
      let resolveOpen: (v: unknown) => void = () => {};
      m.problem.mockImplementationOnce(() => new Promise((r) => { resolveOpen = r; }));
      const hook = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'cross', label: '', seen: { problem: 'u0' } }));
      act(() => { vi.advanceTimersByTime(FRESHNESS_TIMEOUT_MS); });
      let resolveRe: (v: unknown) => void = () => {};
      m.problem.mockImplementationOnce(() => new Promise((r) => { resolveRe = r; }));
      let pending: Promise<{ outcome: string }> = Promise.resolve({ outcome: 'ok' });
      act(() => { pending = hook.result.current.recheck(); });
      await act(async () => { resolveOpen({ problem: 'u1' }); });
      let outcome = '';
      await act(async () => { resolveRe({ problem: 'u0' }); outcome = (await pending).outcome; });
      expect(outcome).toBe('moved');
      expect(hook.result.current.value).toBe('changed');
    } finally {
      vi.useRealTimers();
    }
  });

  it('기한을 넘긴 보내기 직전 확인도 늦게 오면 반영해 바뀜을 보인다 — 다음 누름의 실패는 한 번 멈춘다', async () => {
    vi.useFakeTimers();
    try {
      m.problem.mockResolvedValueOnce({ problem: 'u0' });
      const hook = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'late-re', label: '', seen: { problem: 'u0' } }));
      await act(async () => { await Promise.resolve(); });
      expect(hook.result.current.value).toBe('fresh');
      let resolveRe: (v: unknown) => void = () => {};
      m.problem.mockImplementationOnce(() => new Promise((r) => { resolveRe = r; }));
      let pending: Promise<{ outcome: string }> = Promise.resolve({ outcome: 'ok' });
      act(() => { pending = hook.result.current.recheck(); });
      let outcome = '';
      await act(async () => { vi.advanceTimersByTime(FRESHNESS_TIMEOUT_MS); outcome = (await pending).outcome; });
      expect(outcome).toBe('unverified');
      await act(async () => { resolveRe({ problem: 'u1' }); });
      expect(hook.result.current.value).toBe('changed');
      m.problem.mockRejectedValueOnce(new Error('x'));
      await act(async () => { outcome = (await hook.result.current.recheck()).outcome; });
      expect(outcome).toBe('unverified');
    } finally {
      vi.useRealTimers();
    }
  });

  it('보내기 직전 확인이 ok 면 화면이 본 칸만 고른 판들을 돌려준다(RPC 에 싣는다)', async () => {
    m.problem.mockResolvedValue({ problem: 'u0', source: 's0', passage: 'g0' });
    const hook = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'raw', label: '', seen: { problem: 'u0', source: 's0' } }));
    await waitFor(() => expect(hook.result.current.value).toBe('fresh'));
    let result: { outcome: string; seen?: unknown } = { outcome: '' };
    await act(async () => { result = await hook.result.current.recheck(); });
    expect(result).toEqual({ outcome: 'ok', seen: { problem: 'u0', source: 's0' } });
    m.problem.mockResolvedValue({ problem: 'u1', source: 's1', passage: 'g1' });
  });

  it('같은 판을 늦게 확인했을 뿐이면 다시 누르면 보냄 표시를 지킨다', async () => {
    vi.useFakeTimers();
    try {
      m.problem.mockResolvedValueOnce({ problem: 'u0' });
      const hook = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'keep', label: '', seen: { problem: 'u0' } }));
      await act(async () => { await Promise.resolve(); });
      let resolveRe: (v: unknown) => void = () => {};
      m.problem.mockImplementationOnce(() => new Promise((r) => { resolveRe = r; }));
      let pending: Promise<{ outcome: string }> = Promise.resolve({ outcome: 'ok' });
      act(() => { pending = hook.result.current.recheck(); });
      let outcome = '';
      await act(async () => { vi.advanceTimersByTime(FRESHNESS_TIMEOUT_MS); outcome = (await pending).outcome; });
      expect(outcome).toBe('unverified');
      await act(async () => { resolveRe({ problem: 'u0' }); });
      expect(hook.result.current.unverified).toBe(true);
      m.problem.mockImplementationOnce(() => new Promise(() => {}));
      act(() => { pending = hook.result.current.recheck(); });
      await act(async () => { vi.advanceTimersByTime(FRESHNESS_TIMEOUT_MS); outcome = (await pending).outcome; });
      expect(outcome).toBe('ok');
    } finally {
      vi.useRealTimers();
    }
  });

  it('누르기 전에 도착했지만 아직 안 그려진 바뀜도 새 바뀜이다(화면에 보인 판과 견준다)', async () => {
    vi.useFakeTimers();
    try {
      let resolveOpen: (v: unknown) => void = () => {};
      m.problem.mockImplementationOnce(() => new Promise((r) => { resolveOpen = r; }));
      const hook = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'unrendered', label: '', seen: { problem: 'u0' } }));
      act(() => { vi.advanceTimersByTime(FRESHNESS_TIMEOUT_MS); });
      expect(hook.result.current.value).toBe('unknown');
      m.problem.mockRejectedValueOnce(new Error('x'));
      let outcome = '';
      await act(async () => {
        resolveOpen({ problem: 'u1' });
        await Promise.resolve();
        await Promise.resolve();
        outcome = (await hook.result.current.recheck()).outcome;
      });
      expect(outcome).toBe('moved');
    } finally {
      vi.useRealTimers();
    }
  });

  it('확인한 바뀐 판(B) 뒤 배경에서 또 바뀌면(C) 다시 멈춘다', async () => {
    m.problem.mockResolvedValueOnce({ problem: 'uB' });
    const hook = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'bc', label: '', seen: { problem: 'u0' } }));
    await waitFor(() => expect(hook.result.current.value).toBe('changed'));
    m.problem.mockResolvedValueOnce({ problem: 'uB' });
    let outcome = '';
    await act(async () => { outcome = (await hook.result.current.recheck()).outcome; });
    expect(outcome).toBe('ok'); // 화면에 보인 B 를 확인하고 누른 것
    m.problem.mockResolvedValueOnce({ problem: 'uC' });
    await act(async () => { outcome = (await hook.result.current.recheck()).outcome; });
    expect(outcome).toBe('moved');
    m.problem.mockResolvedValueOnce({ problem: 'uC' });
    await act(async () => { outcome = (await hook.result.current.recheck()).outcome; });
    expect(outcome).toBe('ok');
  });

  it('누른 순간 잡은 확인한 판으로 견준다 — 그 뒤 늦게 커밋된 바뀜은 확인한 것이 아니다', async () => {
    vi.useFakeTimers();
    try {
      let resolveOpen: (v: unknown) => void = () => {};
      m.problem.mockImplementationOnce(() => new Promise((r) => { resolveOpen = r; }));
      const hook = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'click-ack', label: '', seen: { problem: 'u0' } }));
      act(() => { vi.advanceTimersByTime(FRESHNESS_TIMEOUT_MS); });
      const snap = hook.result.current.clickAck();
      await act(async () => { resolveOpen({ problem: 'u1' }); });
      expect(hook.result.current.value).toBe('changed');
      m.problem.mockResolvedValueOnce({ problem: 'u1' });
      let outcome = '';
      await act(async () => { outcome = (await hook.result.current.recheck(true, snap)).outcome; });
      expect(outcome).toBe('moved');
    } finally {
      vi.useRealTimers();
    }
  });
});
