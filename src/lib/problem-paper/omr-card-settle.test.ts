import { describe, expect, it, vi } from 'vitest';
import { OMR_CARD_SETTLE_TIMEOUT_MS, makeOmrCardDeadline, revisionAfterReads, settleNewerWithin } from './omr-card-settle';

describe('makeOmrCardDeadline', () => {
  it('기한이 지나면 timeout, 거두면 끝나지 않는다', async () => {
    vi.useFakeTimers();
    try {
      let a: unknown = 'pending';
      const first = makeOmrCardDeadline();
      void first.promise.then((v) => { a = v; });
      await vi.advanceTimersByTimeAsync(OMR_CARD_SETTLE_TIMEOUT_MS);
      expect(a).toBe('timeout');
      let b: unknown = 'pending';
      const second = makeOmrCardDeadline();
      void second.promise.then((v) => { b = v; });
      second.clear();
      await vi.advanceTimersByTimeAsync(OMR_CARD_SETTLE_TIMEOUT_MS * 2);
      expect(b).toBe('pending');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('revisionAfterReads — 기다리기 전체의 기한(코덱스 34R)', () => {
  it('새 물음이 끝없이 이어 들어와도 첫 기다림부터 기한이 지나면 busy', async () => {
    vi.useFakeTimers();
    try {
      const never = { settle: () => new Promise<boolean>(() => {}), mark: () => 0 };
      let got: unknown = 'pending';
      void revisionAfterReads([never], async () => false).then((v) => { got = v; });
      await vi.advanceTimersByTimeAsync(OMR_CARD_SETTLE_TIMEOUT_MS - 1);
      expect(got).toBe('pending');
      await vi.advanceTimersByTimeAsync(1);
      expect(got).toBe('busy');
    } finally {
      vi.useRealTimers();
    }
  });

  it('라운드마다 늦게 끝나는 읽기가 이어져도 기한 하나로 끊는다', async () => {
    vi.useFakeTimers();
    try {
      const slow = { settle: () => new Promise<boolean>((r) => { setTimeout(() => r(true), 3000); }), mark: () => 0 };
      let got: unknown = 'pending';
      void revisionAfterReads([slow], async () => false).then((v) => { got = v; });
      await vi.advanceTimersByTimeAsync(OMR_CARD_SETTLE_TIMEOUT_MS);
      expect(got).toBe('busy');
    } finally {
      vi.useRealTimers();
    }
  });

  it('끝나면 기다리던 읽기에 신호를 끊어 남은 고리를 멈춘다(코덱스 35R)', async () => {
    vi.useFakeTimers();
    try {
      const signals: AbortSignal[] = [];
      const never = { settle: (_s?: number, signal?: AbortSignal) => { if (signal) signals.push(signal); return new Promise<boolean>(() => {}); }, mark: () => 0 };
      const done = revisionAfterReads([never], async () => false);
      await vi.advanceTimersByTimeAsync(OMR_CARD_SETTLE_TIMEOUT_MS);
      expect(await done).toBe('busy');
      expect(signals).toHaveLength(1);
      expect(signals[0].aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('읽기가 끝나 더 기다릴 것이 없으면 판 확인 값을 돌려준다', async () => {
    const quiet = { settle: async () => false, mark: () => 0 };
    expect(await revisionAfterReads([quiet], async () => false)).toBe(false);
    expect(await revisionAfterReads([quiet], async () => 'unavailable')).toBe('unavailable');
  });

  it('읽기가 끝난 뒤 다시 보는 판 조회가 멈춰도 같은 기한에서 busy(코덱스 40R)', async () => {
    vi.useFakeTimers();
    try {
      let reads = 0;
      const once = { settle: () => new Promise<boolean>((r) => { reads += 1; setTimeout(() => r(reads === 1), 7000); }), mark: () => 0 };
      let calls = 0;
      const revision = () => { calls += 1; return calls === 1 ? Promise.resolve(false) : new Promise<boolean>(() => {}); };
      let got: unknown = 'pending';
      void revisionAfterReads([once], revision).then((v) => { got = v; });
      await vi.advanceTimersByTimeAsync(7000);
      expect(calls).toBe(2);                                    // 7초에 끝난 읽기 → 판을 다시 본다(멈춘다)
      expect(got).toBe('pending');
      await vi.advanceTimersByTimeAsync(OMR_CARD_SETTLE_TIMEOUT_MS - 7000);
      expect(got).toBe('busy');                                 // 첫 기다림부터 8초 — 15초까지 붙잡지 않는다
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('settleNewerWithin — 마지막 물음 뒤 더 새 물음 기다리기(코덱스 66R)', () => {
  it('부르는 순간의 차례를 넘기고, 멈추면 기한에서 timeout 이고 신호를 끊는다', async () => {
    vi.useFakeTimers();
    try {
      let since: number | undefined;
      let signal: AbortSignal | undefined;
      const stuck = { settle: (s?: number, sig?: AbortSignal) => { since = s; signal = sig; return new Promise<boolean>(() => {}); }, mark: () => 7 };
      let got: unknown = 'pending';
      void settleNewerWithin(stuck).then((v) => { got = v; });
      await vi.advanceTimersByTimeAsync(OMR_CARD_SETTLE_TIMEOUT_MS - 1);
      expect(got).toBe('pending');
      expect(since).toBe(7);
      await vi.advanceTimersByTimeAsync(1);
      expect(got).toBe('timeout');
      expect(signal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('기다릴 것이 없으면 그 답 그대로', async () => {
    expect(await settleNewerWithin({ settle: async () => false, mark: () => 0 })).toBe(false);
    let calls = 0;
    expect(await settleNewerWithin({ settle: async () => (calls++ === 0), mark: () => 0 })).toBe(true);
  });
});

describe('settleNewerWithin — 여러 읽기를 한 기한에(코덱스 67R)', () => {
  it('모두 끝날 때까지 기다리고, 하나라도 true 면 true', async () => {
    let releaseB: (v: boolean) => void = () => {};
    const a = { settle: async () => false, mark: () => 1 };
    let bCalls = 0;
    const b = { settle: () => (bCalls++ === 0 ? new Promise<boolean>((r) => { releaseB = r; }) : Promise.resolve(false)), mark: () => 2 };
    let got: unknown = 'pending';
    void settleNewerWithin([a, b]).then((v) => { got = v; });
    await new Promise((r) => setTimeout(r, 10));
    expect(got).toBe('pending');
    releaseB(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(got).toBe(true);
    expect(await settleNewerWithin([a, { settle: async () => false, mark: () => 0 }])).toBe(false);
  });

  it('하나라도 멈추면 기한에서 timeout 이고 모두에게 신호를 끊는다', async () => {
    vi.useFakeTimers();
    try {
      const signals: (AbortSignal | undefined)[] = [];
      const done = { settle: async (_s?: number, sig?: AbortSignal) => { signals.push(sig); return false; }, mark: () => 0 };
      const stuck = { settle: (_s?: number, sig?: AbortSignal) => { signals.push(sig); return new Promise<boolean>(() => {}); }, mark: () => 0 };
      let got: unknown = 'pending';
      void settleNewerWithin([done, stuck]).then((v) => { got = v; });
      await vi.advanceTimersByTimeAsync(OMR_CARD_SETTLE_TIMEOUT_MS);
      expect(got).toBe('timeout');
      expect(signals.every((sig) => sig?.aborted)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('settleNewerWithin — 먼저 끝난 읽기에 새 읽기가 들면 다시 기다린다(코덱스 68R)', () => {
  /** 돌고 있는 읽기를 드는 가짜 — `settle` 은 반영된 것보다 새 읽기가 끝날 때까지 기다린다 */
  function reader() {
    let applied = 0;
    const inflight = new Map<number, Promise<void>>();
    const resolvers = new Map<number, () => void>();
    let started = 0;
    return {
      start(): number {
        const seq = ++started;
        inflight.set(seq, new Promise<void>((r) => { resolvers.set(seq, r); }));
        return seq;
      },
      finish(seq: number): void { applied = Math.max(applied, seq); resolvers.get(seq)?.(); inflight.delete(seq); },
      settler: {
        mark: () => applied,
        settle: async (since?: number) => {
          let waited = false;
          for (;;) {
            const pending = [...inflight.entries()].filter(([s]) => s > applied).map(([, p]) => p);
            if (pending.length === 0) return waited || (since !== undefined && applied > since);
            waited = true;
            await Promise.race(pending);
          }
        },
      },
    };
  }

  it('카드 읽기가 먼저 끝나고 상태 물음을 기다리는 사이 새 카드 읽기가 시작되면 그것까지 기다린다', async () => {
    const card = reader();
    const status = reader();
    const s1 = status.start();
    let got: unknown = 'pending';
    void settleNewerWithin([card.settler, status.settler]).then((v) => { got = v; });
    await new Promise((r) => setTimeout(r, 0));
    const c2 = card.start(); // 카드 쪽은 이미 '기다릴 것 없음' 으로 끝난 뒤 시작한 창 복귀 읽기
    status.finish(s1);
    await new Promise((r) => setTimeout(r, 0));
    expect(got).toBe('pending');
    card.finish(c2);
    await new Promise((r) => setTimeout(r, 0));
    expect(got).toBe(true);
  });
});

describe('settleNewerWithin — 마지막 바퀴 뒤 동기 pending 도 본다(코덱스 69R)', () => {
  it('모두 \'기다릴 것 없음\' 으로 답을 모으는 사이 시작한 읽기가 돌면 그것까지 기다린다', async () => {
    let applied = 0;
    let started = 0;
    let release: () => void = () => {};
    let inflight: Promise<void> | null = null;
    const card = {
      mark: () => applied,
      pending: () => inflight !== null,
      settle: async () => {
        if (!inflight) return false;
        await inflight;
        return true;
      },
    };
    // 답을 돌려준 뒤 같은 마이크로태스크 줄에서 카드 읽기가 시작된다(다시 보낸 뒤 새로 고침 등)
    const trigger = {
      mark: () => 0,
      settle: async () => {
        queueMicrotask(() => {
          if (started > 0) return;
          started = 1;
          inflight = new Promise<void>((r) => { release = () => { applied = 1; inflight = null; r(); }; });
        });
        return false;
      },
    };
    let got: unknown = 'pending';
    void settleNewerWithin([card, trigger]).then((v) => { got = v; });
    await new Promise((r) => setTimeout(r, 0));
    expect(started).toBe(1);
    expect(got).toBe('pending');
    release();
    await new Promise((r) => setTimeout(r, 0));
    expect(got).toBe(true);
  });

  it('pending 이 돌아도 settle 이 늘 false 면 헛돌지 않고 timeout', async () => {
    const stuck = { mark: () => 0, pending: () => true, settle: async () => false };
    await expect(settleNewerWithin(stuck)).resolves.toBe('timeout');
  });
});
