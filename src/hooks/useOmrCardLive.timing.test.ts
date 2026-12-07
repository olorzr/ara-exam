import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const live = vi.fn();
vi.mock('@/lib/problem-paper/omr-cards', () => ({ fetchOmrCardLive: (id: string, signal?: AbortSignal) => live(id, signal) }));

const { OMR_CARD_SETTLE_TIMEOUT_MS, revisionAfterCardReads, useOmrCardLive } = await import('./useOmrCardLive');

const CARD = { id: '00000000-0000-4000-8000-000000000060', name: '객관식 60', perSheet: 60 };
const URL = 'https://x.supabase.co/storage/v1/object/public/omr/c60.pdf';

describe('useOmrCardLive — 멈춘 읽기(코덱스 17R)', () => {
  it('먼저 시작해 멈춘 읽기도 기다린다 — 그 읽기가 제 기한(8초)에 물러나면 연다(코덱스 17·28·72R)', async () => {
    vi.useFakeTimers();
    try {
      live.mockReset();
      live.mockImplementationOnce(() => new Promise(() => {}));                  // 열 때 읽기 — 영영 안 온다
      live.mockResolvedValue({ missing: false, perSheet: 60, fileUrl: URL });    // 누를 때 읽기
      const { result } = renderHook(() => useOmrCardLive(CARD));
      await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
      let got: unknown = 'pending';
      let waited: unknown = 'pending';
      await act(async () => {
        const pdf = result.current.read().then((r) => { got = r; });
        await vi.advanceTimersByTimeAsync(3999);
        expect(got).toBe('pending');            // 먼저 시작한 읽기도 늦게 DB 에 닿아 더 새 값을 볼 수 있다
        await vi.advanceTimersByTimeAsync(1);   // 열 때 읽기가 제 기한에 물러났다
        await pdf;
        waited = await result.current.settle();
      });
      expect(got).toEqual({ drift: null, fileUrl: URL, ownHadFileUrl: true });
      expect(waited).toBe(false);
    } finally {
      live.mockReset();
      vi.useRealTimers();
    }
  });

  it('뒤에 시작한 읽기가 기한을 넘기면 주소를 주지 않는다 — 그 읽기는 제 기한에 물러나 뒤 판 확인을 묶지 않는다(코덱스 28R)', async () => {
    vi.useFakeTimers();
    try {
      live.mockReset();
      live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });  // 열 때
      const { result } = renderHook(() => useOmrCardLive(CARD));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });  // 누를 때(먼저 끝)
      live.mockImplementationOnce(() => new Promise(() => {}));                    // 그 뒤 창 복귀 읽기 — 멈춤
      let got: unknown = 'pending';
      let gate: unknown = 'pending';
      await act(async () => {
        const pdf = result.current.read().then((r) => { got = r; });
        void result.current.recheck();
        await vi.advanceTimersByTimeAsync(OMR_CARD_SETTLE_TIMEOUT_MS - 1);
        expect(got).toBe('pending');
        await vi.advanceTimersByTimeAsync(1);
        await pdf;
        const g = revisionAfterCardReads(result.current.settle, async () => false).then((v) => { gate = v; });
        await vi.advanceTimersByTimeAsync(OMR_CARD_SETTLE_TIMEOUT_MS);
        await g;
      });
      expect(got).toEqual({ drift: null, fileUrl: null, busy: true });
      expect(gate).toBe(false);   // 멈춘 읽기는 물러났다 — 남아 있으면 인쇄마다 그것을 기다려 'busy' 였다
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('useOmrCardLive — 멈춘 열 때 읽기가 뒤 인쇄를 묶지 않는다(코덱스 28R)', () => {
  it('열 때 읽기가 멈추고 인쇄 때 읽기가 곧바로 실패해도, 열 때 읽기의 기한 뒤에는 판 확인이 busy 가 아니다', async () => {
    vi.useFakeTimers();
    try {
      live.mockReset();
      live.mockImplementationOnce(() => new Promise(() => {}));     // 열 때 — 영영 안 온다
      live.mockRejectedValue(new Error('끊김'));                     // 인쇄 때마다 곧바로 실패
      const { result } = renderHook(() => useOmrCardLive(CARD));
      await act(async () => { await vi.advanceTimersByTimeAsync(OMR_CARD_SETTLE_TIMEOUT_MS); });
      for (let i = 0; i < 2; i += 1) {
        let own: unknown = 'pending';
        let gate: unknown = 'pending';
        await act(async () => {
          own = await result.current.recheck();
          gate = await revisionAfterCardReads(result.current.settle, async () => false, result.current.mark);
        });
        expect(own).toBeNull();
        expect(gate).toBe(false);
      }
    } finally {
      live.mockReset();
      vi.useRealTimers();
    }
  });
});

describe('useOmrCardLive — 기한·다시 고르기·판 확인 사이에 끝난 읽기(코덱스 18R)', () => {
  it('누를 때의 읽기 자체가 멈추면 기한 뒤 busy — 빈 탭·잠긴 인쇄가 남지 않는다', async () => {
    vi.useFakeTimers();
    try {
      live.mockReset();
      live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });  // 열 때
      const { result } = renderHook(() => useOmrCardLive(CARD));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      live.mockImplementation(() => new Promise(() => {}));                        // 누를 때 읽기 — 멈춤
      let got: unknown = 'pending';
      let print: unknown = 'pending';
      await act(async () => {
        const pdf = result.current.read().then((r) => { got = r; });
        const pr = result.current.recheck().then((r) => { print = r; });
        await vi.advanceTimersByTimeAsync(OMR_CARD_SETTLE_TIMEOUT_MS);
        await pdf;
        await pr;
      });
      expect(got).toEqual({ drift: null, fileUrl: null, busy: true });
      expect(print).toBe('busy');
    } finally {
      live.mockReset();
      vi.useRealTimers();
    }
  });

  it('먼저 시작한 읽기가 늦게 옛 주소를 가져오면 어긋남 — 한 번 더 읽어 가장 새 주소로 답한다(코덱스 18·72R)', async () => {
    live.mockReset();
    const NEW_URL = 'https://x.supabase.co/storage/v1/object/public/omr/c60-v2.pdf';
    live.mockResolvedValue({ missing: false, perSheet: 60, fileUrl: NEW_URL });   // 다시 읽기
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });  // 열 때
    const { result } = renderHook(() => useOmrCardLive(CARD));
    await waitFor(() => expect(result.current.latestRead()).not.toBeNull());
    let finishClick: (v: unknown) => void = () => {};
    let finishMiddle: (v: unknown) => void = () => {};
    let finishLast: (v: unknown) => void = () => {};
    live.mockImplementationOnce(() => new Promise((r) => { finishClick = r; }));   // 누를 때
    live.mockImplementationOnce(() => new Promise((r) => { finishMiddle = r; }));  // 창 복귀 — 늦게 온다
    live.mockImplementationOnce(() => new Promise((r) => { finishLast = r; }));    // 그 뒤 창 복귀
    let got: unknown = 'pending';
    await act(async () => {
      const pdf = result.current.read().then((r) => { got = r; });
      const middle = result.current.recheck();
      const last = result.current.recheck();
      finishClick({ missing: false, perSheet: 60, fileUrl: URL });
      await Promise.resolve();
      finishLast({ missing: false, perSheet: 60, fileUrl: NEW_URL });
      await new Promise((res) => { setTimeout(res, 0); });
      expect(got).toBe('pending');             // 먼저 시작한 가운데 읽기를 기다린다
      expect(result.current.pending?.()).toBe(true);
      finishMiddle({ missing: false, perSheet: 60, fileUrl: URL });   // 늦게 와서 옛 주소 — 어느 쪽이 새것인지 모른다
      await pdf;
      await middle;
      await last;
    });
    expect(got).toEqual({ drift: null, fileUrl: NEW_URL, ownHadFileUrl: true });
    expect(result.current.pending?.()).toBe(false);
    expect(live).toHaveBeenCalledTimes(5);
  });

  it('버린 읽기가 같은 값이면 어긋남이 아니다 — 다시 읽지 않는다(코덱스 72R)', async () => {
    live.mockReset();
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });  // 열 때
    const { result } = renderHook(() => useOmrCardLive(CARD));
    await waitFor(() => expect(result.current.latestRead()).not.toBeNull());
    let finishOld: (v: unknown) => void = () => {};
    live.mockImplementationOnce(() => new Promise((r) => { finishOld = r; }));
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });
    let got: unknown = 'pending';
    await act(async () => {
      const old = result.current.recheck();
      const pdf = result.current.read().then((r) => { got = r; });
      await new Promise((res) => { setTimeout(res, 0); });
      finishOld({ missing: false, perSheet: 60, fileUrl: URL });
      await pdf;
      await old;
    });
    expect(got).toEqual({ drift: null, fileUrl: URL, ownHadFileUrl: true });
    expect(live).toHaveBeenCalledTimes(3);
  });

  it('바탕 읽기(창 복귀)끼리 어긋나면 스스로 한 번 더 읽어 푼다(코덱스 72R)', async () => {
    live.mockReset();
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });  // 열 때
    const { result } = renderHook(() => useOmrCardLive(CARD));
    await waitFor(() => expect(result.current.latestRead()).not.toBeNull());
    const NEW_URL = 'https://x.supabase.co/storage/v1/object/public/omr/c60-v2.pdf';
    let finishFirst: (v: unknown) => void = () => {};
    live.mockImplementationOnce(() => new Promise((r) => { finishFirst = r; }));
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });
    live.mockResolvedValue({ missing: false, perSheet: 60, fileUrl: NEW_URL });   // 스스로 다시 읽기
    await act(async () => { window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(live).toHaveBeenCalledTimes(3));
    await act(async () => { finishFirst({ missing: false, perSheet: 60, fileUrl: NEW_URL }); });   // 먼저 시작해 늦게 와 새 주소
    await waitFor(() => expect(result.current.latestRead()).toEqual({ drift: null, fileUrl: NEW_URL }));
    await waitFor(() => expect(result.current.pending?.()).toBe(false));
    expect(live).toHaveBeenCalledTimes(4);
  });

  it('판을 보는 사이에 끝난 더 새 읽기가 있으면 판을 다시 본다', async () => {
    live.mockReset();
    live.mockResolvedValue({ missing: false, perSheet: 60, fileUrl: URL });
    const { result } = renderHook(() => useOmrCardLive(CARD));
    await waitFor(() => expect(result.current.latestRead()).not.toBeNull());
    let checks = 0;
    const check = async () => {
      checks += 1;
      if (checks === 1) {
        await result.current.recheck();   // 판 응답을 기다리는 사이 창 복귀 읽기가 끝났다(그 사이 다른 탭이 카드를 바꿈)
        return false;                     // 옛 판을 읽었다
      }
      return true;                        // 다시 보면 바뀐 판
    };
    let gate: unknown;
    await act(async () => { gate = await revisionAfterCardReads(result.current.settle, check, result.current.mark); });
    expect(gate).toBe(true);
    expect(checks).toBe(2);
  });
});

describe('useOmrCardLive — 누를 때의 읽기에 주소가 없으면(코덱스 19R)', () => {
  it('뒤 읽기가 주소를 가져와도 열지 않는다', async () => {
    live.mockReset();
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: null });  // 열 때
    const { result } = renderHook(() => useOmrCardLive(CARD));
    await waitFor(() => expect(result.current.latestRead()).not.toBeNull());
    let finishClick: (v: unknown) => void = () => {};
    let finishFocus: (v: unknown) => void = () => {};
    live.mockImplementationOnce(() => new Promise((r) => { finishClick = r; }));  // 누를 때 — 주소 없음
    live.mockImplementationOnce(() => new Promise((r) => { finishFocus = r; }));  // 그 뒤 창 복귀 — 주소 있음
    let got: unknown = 'pending';
    await act(async () => {
      const pdf = result.current.read().then((r) => { got = r; });
      void result.current.recheck();
      finishClick({ missing: false, perSheet: 60, fileUrl: null });
      await Promise.resolve();
      finishFocus({ missing: false, perSheet: 60, fileUrl: URL });
      await pdf;
    });
    expect(got).toEqual({ drift: null, fileUrl: null });
  });
});

describe('useOmrCardLive — 기한으로 끝난 기다림은 깨우기를 거둔다(코덱스 26R)', () => {
  it('멈춘 읽기 동안 여러 번 기한을 넘겨도 걸어 둔 깨우기가 남지 않는다', async () => {
    vi.useFakeTimers();
    const added = new Map<unknown, true>();   // Set 은 아래에서 엿보므로 Map 으로 센다
    const realAdd = Set.prototype.add;
    const realDelete = Set.prototype.delete;
    const addSpy = vi.spyOn(Set.prototype, 'add').mockImplementation(function (this: Set<unknown>, v: unknown) {
      if (typeof v === 'function') added.set(v, true);
      return realAdd.call(this, v);
    });
    const delSpy = vi.spyOn(Set.prototype, 'delete').mockImplementation(function (this: Set<unknown>, v: unknown) {
      if (typeof v === 'function') added.delete(v);
      return realDelete.call(this, v);
    });
    try {
      live.mockReset();
      live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });  // 열 때
      const { result } = renderHook(() => useOmrCardLive(CARD));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      live.mockImplementation(() => new Promise(() => {}));                        // 창 복귀 읽기 — 멈춤
      added.clear();
      // 읽기는 제 기한(8초)에 물러나므로(코덱스 28R), 기다리는 사이 새 읽기가 이어져야 기다림이 기한을 넘긴다
      for (let i = 0; i < 3; i += 1) {
        await act(async () => { void result.current.recheck(); });
        await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
        let got: unknown = 'pending';
        await act(async () => {
          const s = result.current.settle().then((v) => { got = v; });
          await vi.advanceTimersByTimeAsync(3000);
          void result.current.recheck();                       // 앞 읽기가 물러나기 전에 새 읽기가 시작된다
          await vi.advanceTimersByTimeAsync(OMR_CARD_SETTLE_TIMEOUT_MS - 3000);
          await s;
          await vi.advanceTimersByTimeAsync(OMR_CARD_SETTLE_TIMEOUT_MS);   // 남은 읽기를 물린다
        });
        expect(got).toBe('timeout');
      }
      expect(added.size).toBe(0);
    } finally {
      addSpy.mockRestore();
      delSpy.mockRestore();
      live.mockReset();
      vi.useRealTimers();
    }
  });

  it('기한을 넘긴 읽기는 요청도 끊는다(코덱스 49R — 멈춘 연결에서 창 복귀마다 요청이 쌓였다)', async () => {
    vi.useFakeTimers();
    try {
      live.mockReset();
      let signal: AbortSignal | undefined;
      live.mockImplementationOnce((_id: string, s?: AbortSignal) => { signal = s; return new Promise(() => {}); });
      renderHook(() => useOmrCardLive(CARD));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(signal?.aborted).toBe(false);
      await act(async () => { await vi.advanceTimersByTimeAsync(OMR_CARD_SETTLE_TIMEOUT_MS); });
      expect(signal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
