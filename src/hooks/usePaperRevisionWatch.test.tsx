import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

let result: { data: unknown; error: unknown } = { data: { updated_at: 'v1' }, error: null };
let hang = false;
let deferred: ((v: unknown) => void) | null = null;
let deferNext = false;
let lastSignal: AbortSignal | null = null;
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => {
      const chain = { select: () => chain, eq: () => chain, abortSignal: (s: AbortSignal) => { lastSignal = s; return chain; }, maybeSingle: () => {
        if (hang) return new Promise(() => {});
        if (deferNext) { deferNext = false; return new Promise((r) => { deferred = r; }); }
        return Promise.resolve(result);
      } };
      return chain;
    },
  },
}));

const { usePaperRevisionWatch, PAPER_REVISION_CHECK_TIMEOUT_MS, PAPER_REVISION_GONE } = await import('./usePaperRevisionWatch');

beforeEach(() => { result = { data: { updated_at: 'v1' }, error: null }; hang = false; deferNext = false; deferred = null; });

describe('usePaperRevisionWatch', () => {
  it('다른 문제지로 옮긴 뒤 끝난 앞 문제지의 늦은 확인이 새 문제지를 바뀐 것으로 붙들지 않는다(코덱스 95R)', async () => {
    const { result: hook, rerender } = renderHook(({ id, rev }) => usePaperRevisionWatch(id, rev), { initialProps: { id: 'pA', rev: 'vA' } });
    deferNext = true;
    let late: Promise<unknown> | undefined;
    act(() => { late = hook.current.check(); });
    rerender({ id: 'pB', rev: 'vB' });
    let got: unknown;
    await act(async () => { deferred?.({ data: { updated_at: 'vA' }, error: null }); got = await late; });
    expect(got).toBe('unavailable');
    expect(hook.current.stale).toBe(false);
    expect(hook.current.staleNow()).toBe(false);
    result = { data: { updated_at: 'vB' }, error: null };
    await act(async () => { got = await hook.current.check(); });
    expect(got).toBe(false);
  });

  it('A 를 바뀐 것으로 붙든 뒤 B 로 옮기면 A 의 늦은 확인은 바뀜이 아니라 못 확인함이다(코덱스 96R)', async () => {
    const { result: hook, rerender } = renderHook(({ id, rev }) => usePaperRevisionWatch(id, rev), { initialProps: { id: 'pA', rev: 'vA' } });
    deferNext = true;
    let late: Promise<unknown> | undefined;
    act(() => { late = hook.current.check(); });
    act(() => { hook.current.noteRevision(PAPER_REVISION_GONE); });
    expect(hook.current.staleNow()).toBe(true);
    rerender({ id: 'pB', rev: 'vB' });
    let got: unknown;
    await act(async () => { deferred?.({ data: { updated_at: 'vA2' }, error: null }); got = await late; });
    expect(got).toBe('unavailable');
    expect(hook.current.stale).toBe(false);
    expect(hook.current.staleNow()).toBe(false);
  });

  it('판이 그대로면 바뀐 것이 아니다', async () => {
    const { result: hook } = renderHook(() => usePaperRevisionWatch('p1', 'v1'));
    await act(async () => { await hook.current.check(); });
    expect(hook.current.stale).toBe(false);
  });

  it('창으로 돌아왔을 때 판이 바뀌었으면 알린다', async () => {
    const { result: hook } = renderHook(() => usePaperRevisionWatch('p1', 'v1'));
    result = { data: { updated_at: 'v2' }, error: null };
    await act(async () => { window.dispatchEvent(new Event('focus')); await new Promise((r) => setTimeout(r, 0)); });
    expect(hook.current.stale).toBe(true);
  });

  it('문제지가 지워졌으면 바뀐 것으로, 조회가 실패하면 판단하지 않는다', async () => {
    result = { data: null, error: null };
    const gone = renderHook(() => usePaperRevisionWatch('p1', 'v1'));
    await act(async () => { await gone.result.current.check(); });
    expect(gone.result.current.stale).toBe(true);

    result = { data: null, error: new Error('끊김') };
    const failed = renderHook(() => usePaperRevisionWatch('p1', 'v1'));
    await act(async () => { await failed.result.current.check(); });
    expect(failed.result.current.stale).toBe(false);
  });

  it('새 판을 다시 읽으면(새로 고침) 경고가 풀린다', async () => {
    const { result: hook, rerender } = renderHook(({ rev }) => usePaperRevisionWatch('p1', rev), { initialProps: { rev: 'v1' } });
    result = { data: { updated_at: 'v2' }, error: null };
    await act(async () => { await hook.current.check(); });
    expect(hook.current.stale).toBe(true);
    rerender({ rev: 'v2' });
    expect(hook.current.stale).toBe(false);
  });

  it('결과를 셋으로 답한다 — 그대로 false · 바뀜 true · 실패 \'unavailable\'(코덱스 21R)', async () => {
    const { result: hook } = renderHook(() => usePaperRevisionWatch('p1', 'v1'));
    let got: unknown;
    await act(async () => { got = await hook.current.check(); });
    expect(got).toBe(false);
    result = { data: null, error: new Error('끊김') };
    await act(async () => { got = await hook.current.check(); });
    expect(got).toBe('unavailable');
    result = { data: { updated_at: 'v2' }, error: null };
    await act(async () => { got = await hook.current.check(); });
    expect(got).toBe(true);
  });

  it('조회가 멈추면 기한 뒤 \'unavailable\' 로 끝난다 — 경고는 띄우지 않는다', async () => {
    vi.useFakeTimers();
    try {
      hang = true;
      const { result: hook } = renderHook(() => usePaperRevisionWatch('p1', 'v1'));
      let got: unknown = 'pending';
      await act(async () => {
        const p = hook.current.check().then((v) => { got = v; });
        await vi.advanceTimersByTimeAsync(PAPER_REVISION_CHECK_TIMEOUT_MS - 1);
        expect(got).toBe('pending');
        await vi.advanceTimersByTimeAsync(1);
        await p;
      });
      expect(got).toBe('unavailable');
      expect(hook.current.stale).toBe(false);
      expect(lastSignal?.aborted).toBe(true);   // 멈춘 요청도 끊는다(코덱스 49R)
    } finally {
      vi.useRealTimers();
    }
  });

  it('바뀜을 확인한 뒤 늦게 온 옛 응답은 \'그대로\' 로 뒤집지 못한다(코덱스 23R)', async () => {
    const { result: hook } = renderHook(() => usePaperRevisionWatch('p1', 'v1'));
    deferNext = true;
    let late: unknown = 'pending';
    let p: Promise<void> = Promise.resolve();
    act(() => { p = hook.current.check().then((v) => { late = v; }); });   // 누를 때의 확인 — 응답이 늦는다
    result = { data: { updated_at: 'v2' }, error: null };
    await act(async () => { await hook.current.check(); });              // 1분 감시가 먼저 바뀜을 확인했다
    expect(hook.current.stale).toBe(true);
    await act(async () => { deferred?.({ data: { updated_at: 'v1' }, error: null }); await p; });   // 옛 판을 늦게 받았다
    expect(late).toBe(true);
    let again: unknown;
    await act(async () => { again = await hook.current.check(); });
    expect(again).toBe(true);
  });

  it('바뀜을 확인했지만 아직 안 그렸으면 beforeprint 에서 그 자리에 그린다 — 모든 모드(코덱스 48R)', async () => {
    const { render } = await import('@testing-library/react');
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { createRef, useImperativeHandle } = await import('react');
    type Watch = ReturnType<typeof usePaperRevisionWatch>;
    function Probe({ ref }: { ref: React.Ref<Watch> }) {
      const watch = usePaperRevisionWatch('p1', 'v1');
      useImperativeHandle(ref, () => watch, [watch]);
      return <p data-testid="probe">{watch.stale ? 'stale' : 'fresh'}</p>;
    }
    const api = createRef<Watch>();
    const { getByTestId } = render(<Probe ref={api} />);
    result = { data: { updated_at: 'v2' }, error: null };
    await api.current!.check();   // act 밖 — 상태는 아직 커밋 전이다
    expect(getByTestId('probe').textContent).toBe('fresh');
    window.dispatchEvent(new Event('beforeprint'));
    expect(getByTestId('probe').textContent).toBe('stale');
    errors.mockRestore();
  });
});

describe('usePaperRevisionWatch — 다른 읽기가 본 판(코덱스 77R)', () => {
  const A = '2026-12-06T02:30:00.123456+00:00';
  const B = '2026-12-06 02:30:00.123457+00';

  it('더 새 판을 알리면 바뀐 것으로 붙들고 확인도 조회 없이 바뀜이다', async () => {
    const { result: hook } = renderHook(() => usePaperRevisionWatch('p1', A));
    act(() => { hook.current.noteRevision(B); });
    expect(hook.current.stale).toBe(true);
    expect(hook.current.staleNow()).toBe(true);
    hang = true;                                                     // 조회가 멈춰 있어도
    await act(async () => { expect(await hook.current.check()).toBe(true); });
  });

  it('같거나 옛 판·못 읽는 글자는 아무것도 바꾸지 않는다', () => {
    const { result: hook } = renderHook(() => usePaperRevisionWatch('p1', B));
    act(() => {
      hook.current.noteRevision('2026-12-06T02:30:00.123457+00:00');  // 같은 순간의 다른 표기
      hook.current.noteRevision(A);                                   // 열기 전에 시작한 물음의 옛 판
      hook.current.noteRevision('모름');
    });
    expect(hook.current.stale).toBe(false);
    expect(hook.current.staleNow()).toBe(false);
  });

  it('지워졌다는 알림(PAPER_REVISION_GONE)이면 판과 상관없이 바로 붙든다(코덱스 78R)', () => {
    const { result: hook } = renderHook(() => usePaperRevisionWatch('p1', A));
    act(() => { hook.current.noteRevision(PAPER_REVISION_GONE); });
    expect(hook.current.stale).toBe(true);
    expect(hook.current.staleNow()).toBe(true);
  });
});
