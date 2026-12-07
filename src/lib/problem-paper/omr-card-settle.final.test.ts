import { describe, expect, it, vi } from 'vitest';
import { FINAL_ASK_ROUNDS, OMR_CARD_SETTLE_TIMEOUT_MS, askHoldAgain, settleNewerWithin } from './omr-card-settle';

// 코덱스 100R — 마지막 상태 물음 고리: 물음 앞에서 잡은 카드 차례 · 기한 하나

describe('askHoldAgain — 기한 하나(코덱스 99·100R)', () => {
  it('첫 물음에서 아무것도 반영하지 않았으면 기한을 넘겨도 끝이다 — 멈춘 물음이 인쇄를 막지 않는다(24R)', () => {
    const started = Date.now() - OMR_CARD_SETTLE_TIMEOUT_MS * 2;
    expect(askHoldAgain(false, 0, started)).toBe('done');
  });

  it('반영했으면 다시 묻고, 상한 횟수면 busy', () => {
    expect(askHoldAgain(true, 0, Date.now())).toBe('again');
    expect(askHoldAgain(true, FINAL_ASK_ROUNDS - 1, Date.now())).toBe('busy');
  });

  it('다시 물은 뒤에는 기한이 지났으면 반영한 것이 없어도 busy — 다시 묻기가 기한을 새로 받지 않는다', () => {
    const started = Date.now() - OMR_CARD_SETTLE_TIMEOUT_MS;
    expect(askHoldAgain(false, 1, started)).toBe('busy');
    expect(askHoldAgain(true, 0, started)).toBe('busy');
    expect(askHoldAgain(false, 1, Date.now())).toBe('done');
  });
});

describe('settleNewerWithin — 물음 앞에서 잡은 차례(코덱스 100R)', () => {
  it('물음을 기다리는 사이 끝난 카드 읽기(같은 결과라도)를 반영한 것으로 센다', async () => {
    let applied = 0;
    const card = { settle: async (since?: number) => since !== undefined && applied > since, mark: () => applied };
    const since = card.mark();                                   // 마지막 상태 물음 앞
    applied += 1;                                                // 물음이 오는 사이 카드 읽기가 끝났다
    expect(await settleNewerWithin([card])).toBe(false);         // 물음 뒤에 잡으면 놓친다(고치기 전 — 대조)
    expect(await settleNewerWithin([card], undefined, { since: [since] })).toBe(true);
  });

  it('빈 칸은 그 순간의 차례 — 상태 물음 제 반영을 다시 묻는 까닭으로 세지 않는다', async () => {
    let held = 5;
    const hold = { settle: async (since?: number) => since !== undefined && held > since, mark: () => held };
    const card = { settle: async () => false, mark: () => 0 };
    expect(await settleNewerWithin([card, hold], undefined, { since: [0] })).toBe(false);
    held += 1;
    expect(await settleNewerWithin([card, hold], undefined, { since: [0, 5] })).toBe(true);
  });

  it('공용 기한의 끝(until)까지만 기다린다', async () => {
    vi.useFakeTimers();
    try {
      const stuck = { settle: () => new Promise<boolean>(() => {}), mark: () => 0 };
      let got: unknown = 'pending';
      void settleNewerWithin([stuck], undefined, { until: Date.now() + 1000 }).then((v) => { got = v; });
      await vi.advanceTimersByTimeAsync(999);
      expect(got).toBe('pending');
      await vi.advanceTimersByTimeAsync(1);
      expect(got).toBe('timeout');
    } finally {
      vi.useRealTimers();
    }
  });
});
