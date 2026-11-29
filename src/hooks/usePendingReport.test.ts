import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  submit: vi.fn<(...args: unknown[]) => Promise<string>>(async () => 'r1'),
  announce: vi.fn(async () => undefined),
  user: 'u-me' as string | null,
}));
class FakeSubmitError extends Error { code: string; constructor(msg: string, code: string) { super(msg); this.code = code; } }
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock('@/lib/problem-report/queries', () => ({
  submitProblemReport: m.submit, ReportSubmitError: FakeSubmitError, currentUserId: async () => m.user,
}));
vi.mock('@/components/problem-report/report-submit', () => ({
  announceReport: m.announce,
  provesNotSaved: (e: unknown) => e instanceof FakeSubmitError && ['40001', '23514', 'P0002'].includes(e.code),
}));

const { usePendingReport } = await import('./usePendingReport');
const input = { category: 'answer' as const, note: '처음 글', problemId: 'p1', requestId: 'req-1' };

describe('usePendingReport', () => {
  it('남은 저장이 없으면 unknown(보낼 것이 없다)', async () => {
    const { result } = renderHook(() => usePendingReport(vi.fn()));
    let r: unknown = null;
    await act(async () => { r = await result.current.settle(); });
    expect(r).toEqual({ outcome: 'unknown' });
  });

  it('보낸 그대로 다시 보내 저장돼 있었으면 알리고 닫는다', async () => {
    const onClose = vi.fn();
    const { result } = renderHook(() => usePendingReport(onClose));
    act(() => { result.current.remember(input, 'u-me'); });
    let r: unknown = null;
    await act(async () => { r = await result.current.settle(); });
    expect(r).toEqual({ outcome: 'saved' });
    expect(m.submit).toHaveBeenLastCalledWith(input);
    expect(m.announce).toHaveBeenCalledWith('r1', true);
    expect(onClose).toHaveBeenCalled();
    expect(result.current.pending).toBeNull();
  });

  it('또 결과를 모르면 null 이고 남긴다, 서버가 답했으면(저장 안 됨) false 이고 지운다', async () => {
    const { result } = renderHook(() => usePendingReport(vi.fn()));
    act(() => { result.current.remember(input, 'u-me'); });
    m.submit.mockRejectedValueOnce(new FakeSubmitError('끊김', ''));
    let r: { outcome: string } = { outcome: '' };
    await act(async () => { r = await result.current.settle(); });
    expect(r.outcome).toBe('unknown');
    expect(result.current.pending).toEqual(input);
    // 인증 만료 같은 코드는 앞 저장에 대해 아무것도 말하지 않는다 — 남긴다
    m.submit.mockRejectedValueOnce(new FakeSubmitError('JWT expired', 'PGRST301'));
    await act(async () => { r = await result.current.settle(); });
    expect(r.outcome).toBe('unknown');
    expect(result.current.pending).toEqual(input);
    m.submit.mockRejectedValueOnce(new FakeSubmitError('거절', '40001'));
    await act(async () => { r = await result.current.settle(); });
    expect(r.outcome).toBe('notSaved');
    expect(result.current.pending).toBeNull();
  });

  it('브라우저에 보관하지 못한(계정을 모르는) 남은 저장이면 닫기 전에 묻는다', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { result } = renderHook(() => usePendingReport(vi.fn()));
    expect(result.current.confirmDiscard()).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    act(() => { result.current.remember(input, 'u-me'); });
    expect(result.current.confirmDiscard()).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });

  it('보낸 계정과 지금 계정이 다르면 다시 보내지 않고 남긴다', async () => {
    const { result } = renderHook(() => usePendingReport(vi.fn()));
    act(() => { result.current.remember(input, 'u-me'); });
    m.user = 'u-other';
    m.submit.mockClear();
    let r: { outcome: string } = { outcome: '' };
    await act(async () => { r = await result.current.settle(); });
    expect(r.outcome).toBe('unknown');
    expect(m.submit).not.toHaveBeenCalled();
    expect(result.current.pending).toEqual(input);
    m.user = 'u-me';
  });

  it('계정·대상마다 브라우저에 보관해, 창이 닫혀도 같은 계정이 같은 대상을 열면 되살린다 — 다른 계정은 못 본다', async () => {
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
    const mem = new Map<string, string>();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        get length() { return mem.size; }, key: (i: number) => [...mem.keys()][i] ?? null,
        getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); },
      },
    });
    const scope = { userId: 'u-me', targetKey: 'p:p1' };
    const first = renderHook(() => usePendingReport(vi.fn(), scope));
    act(() => { first.result.current.remember(input, 'u-me'); });
    expect(first.result.current.confirmDiscard()).toBe(true); // 보관됐으니 묻지 않고 닫는다
    first.unmount();
    const again = renderHook(() => usePendingReport(vi.fn(), scope));
    expect(again.result.current.pending).toEqual(input);
    const other = renderHook(() => usePendingReport(vi.fn(), { userId: 'u-other', targetKey: 'p:p1' }));
    expect(other.result.current.pending).toBeNull();
    let r: { outcome: string } = { outcome: '' };
    await act(async () => { r = await again.result.current.settle(); });
    expect(r.outcome).toBe('saved');
    expect(mem.has('ara-report-pending:u-me:p:p1:req-1')).toBe(false);
    // 보내기 전에 보관만(화면 상태는 그대로) — 응답 전에 탭을 닫아도 다시 열면 되살아난다, 결과가 나면 지운다(54R)
    act(() => { again.result.current.stage({ ...input, requestId: 'req-2' }, 'u-me'); });
    expect(again.result.current.pending).toBeNull();
    const reopened = renderHook(() => usePendingReport(vi.fn(), scope));
    expect(reopened.result.current.pending?.requestId).toBe('req-2');
    act(() => { again.result.current.unstage({ ...input, requestId: 'req-2' }, 'u-me'); });
    expect(mem.has('ara-report-pending:u-me:p:p1:req-2')).toBe(false);
    if (original) Object.defineProperty(window, 'localStorage', original);
  });

  it('범위(계정)가 바뀌면 메모리의 남은 저장도 그 범위 것으로 바꾼다(A 의 것을 B 에게 안 보인다)', () => {
    const { result, rerender } = renderHook(({ uid }) => usePendingReport(vi.fn(), { userId: uid, targetKey: 'p:z' }), { initialProps: { uid: 'u-a' } });
    act(() => { result.current.remember(input, 'u-a'); });
    expect(result.current.pending).toEqual(input);
    rerender({ uid: 'u-b' });
    expect(result.current.pending).toBeNull();
  });

  it('계정이 바뀐 뒤 늦게 온 앞 계정의 결과는 화면을 안 바꾸고, 앞 계정 범위에만 보관한다', () => {
    const { result, rerender } = renderHook(({ uid }) => usePendingReport(vi.fn(), { userId: uid, targetKey: 'p:late' }), { initialProps: { uid: 'u-a' } });
    rerender({ uid: 'u-b' });
    act(() => { result.current.remember(input, 'u-a'); });
    expect(result.current.pending).toBeNull();
  });

  it('확정한 뒤 같은 범위에 남은 다음 저장(다른 탭)을 불러온다', async () => {
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
    const mem = new Map<string, string>();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        get length() { return mem.size; }, key: (i: number) => [...mem.keys()][i] ?? null,
        getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); },
      },
    });
    const scope = { userId: 'u-me', targetKey: 'p:two' };
    const a = renderHook(() => usePendingReport(vi.fn(), scope));
    act(() => { a.result.current.remember({ ...input, requestId: 'r-a' }, 'u-me'); });
    const b = renderHook(() => usePendingReport(vi.fn(), scope));
    act(() => { b.result.current.stage({ ...input, requestId: 'r-b' }, 'u-me'); });
    const reopened = renderHook(() => usePendingReport(vi.fn(), scope));
    expect(reopened.result.current.pending?.requestId).toBe('r-a');
    m.submit.mockRejectedValueOnce(new FakeSubmitError('거절', '40001'));
    await act(async () => { await reopened.result.current.settle(); });
    expect(reopened.result.current.pending?.requestId).toBe('r-b');
    if (original) Object.defineProperty(window, 'localStorage', original);
  });
});
