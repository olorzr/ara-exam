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
    expect(renderHook(() => useReportFreshness({ kind: 'paper', paperId: 'x', revision: 'r' })).result.current.value).toBe('fresh');
    expect(renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'p', label: '' })).result.current.value).toBe('fresh');
  });

  it('저장 항목 — 문제지 판이 다르면 stale, 같으면 fresh(읽는 동안은 checking)', async () => {
    const item = { kind: 'paperItem' as const, paperId: 'pp', itemId: 'i', problemId: null, label: '' };
    const stale = renderHook(() => useReportFreshness({ ...item, revision: 'rev-old' }));
    expect(stale.result.current.value).toBe('checking');
    await waitFor(() => expect(stale.result.current.value).toBe('stale'));
    const fresh = renderHook(() => useReportFreshness({ ...item, revision: 'rev-now' }));
    await waitFor(() => expect(fresh.result.current.value).toBe('fresh'));
  });

  it('문항 — 카드를 띄운 판과 다르면 changed, 못 읽으면 unknown', async () => {
    const changed = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'p', label: '', seen: { problem: 'u0' } }));
    await waitFor(() => expect(changed.result.current.value).toBe('changed'));
    m.problem.mockRejectedValueOnce(new Error('x'));
    const unknown = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'q', label: '', seen: { problem: 'u0' } }));
    await waitFor(() => expect(unknown.result.current.value).toBe('unknown'));
  });

  it('화면이 본 칸만 견준다 — 출처가 고쳐졌으면 changed, 카드(지문 안 봄)는 지문만 고쳐져도 fresh, 상세 창은 지문도 본다', async () => {
    const source = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'a', label: '', seen: { problem: 'u1', source: 's0' } }));
    await waitFor(() => expect(source.result.current.value).toBe('changed'));
    const card = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'b', label: '', seen: { problem: 'u1', source: 's1' } }));
    await waitFor(() => expect(card.result.current.value).toBe('fresh'));
    const detail = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'c', label: '', seen: { problem: 'u1', source: 's1', passage: 'g0' } }));
    await waitFor(() => expect(detail.result.current.value).toBe('changed'));
    const unlinked = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'd', label: '', seen: { problem: 'u1', source: 's1', passage: null } }));
    await waitFor(() => expect(unlinked.result.current.value).toBe('changed'));
  });

  it('문항이 지워졌으면 gone(고쳐짐과 가른다), 저장 항목의 문제지가 없으면 stale', async () => {
    m.problem.mockResolvedValueOnce(null);
    const gone = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'g', label: '', seen: { problem: 'u1' } }));
    await waitFor(() => expect(gone.result.current.value).toBe('gone'));
    m.paper.mockResolvedValueOnce(null);
    const missing = renderHook(() => useReportFreshness({ kind: 'paperItem', paperId: 'gone', itemId: 'i', revision: 'r', problemId: null, label: '' }));
    await waitFor(() => expect(missing.result.current.value).toBe('stale'));
  });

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

  it('바뀜을 보여 주는 동안 changedAt 은 그 지금 판', async () => {
    m.problem.mockResolvedValueOnce({ problem: 'u9' });
    const hook = renderHook(() => useReportFreshness({ kind: 'problem', problemId: 'ch', label: '', seen: { problem: 'u0' } }));
    await waitFor(() => expect(hook.result.current.changedAt).toBe(JSON.stringify(['u9'])));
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
});
