import { describe, expect, it } from 'vitest';
import { CAPACITY_SAFETY_PX } from './constants';
import { paginate, type PaginateInput } from './paginate';

/**
 * 멈췄다 이어 배치하기(`snapshotAt` · `resume`) — 잘라 보기 탐색이 문항 앞까지를 한 번만 배치하려고 쓴다.
 * 이어 배치한 결과는 처음부터 끝까지 배치한 결과와 같아야 한다(쪽·축소·요청).
 */

const body = (usable: number) => usable + CAPACITY_SAFETY_PX;

/** 이어 놓을 블록만 담은 입력 — 블록별 배열을 `from` 부터 자른다 */
const tail = (input: PaginateInput, from: number): PaginateInput => ({
  ...input,
  blockHeights: input.blockHeights.slice(from),
  splittable: input.splittable?.slice(from),
  breakBefore: input.breakBefore?.slice(from),
  gapTop: input.gapTop?.slice(from),
  gapBottom: input.gapBottom?.slice(from),
});

const CASES: Record<string, PaginateInput> = {
  '2단 · 쪼갤 수 있는 블록 · 축소': {
    blockHeights: [300, 500, 900, 1200, 200, 700, 400, 650, 100],
    columns: 2, firstPageBodyHeight: body(784), laterPageBodyHeight: body(981),
    splittable: [false, true, false, true, false, true, false, false, true],
  },
  '1단 · 단 넘김 · 여백': {
    blockHeights: [120, 400, 380, 90, 500, 60, 700, 300],
    columns: 1, firstPageBodyHeight: body(700), laterPageBodyHeight: body(900),
    breakBefore: [false, false, 'column', false, false, 'column', false, false],
    gapTop: [0, 10, 10, 0, 12, 0, 8, 8], gapBottom: [0, 6, 6, 0, 0, 4, 0, 0],
  },
  '2단 · 단 머리 · 빈 단에서 넘김': {
    blockHeights: [0, 784, 50, 981, 981, 10, 2000, 30],
    columns: 2, firstPageBodyHeight: body(784), laterPageBodyHeight: body(981),
    breakBefore: [false, 'column', 'column', false, 'column', false, false, 'column'],
  },
};

describe('paginate — 멈췄다 이어 배치하기', () => {
  for (const [name, input] of Object.entries(CASES)) {
    it(`${name} — 어느 블록에서 이어도 끝까지 배치한 결과와 같다`, () => {
      const whole = paginate(input);
      for (let from = 0; from <= input.blockHeights.length; from += 1) {
        const stopped = paginate({ ...input, snapshotAt: from });
        if (from === input.blockHeights.length) {
          expect(stopped.state).toBeUndefined();
          continue;
        }
        const state = stopped.state;
        if (!state) throw new Error('상태가 없다');
        const resumed = paginate({ ...tail(input, from), resume: { from, state } });
        expect(resumed.pages).toEqual(whole.pages);
        expect(resumed.oversized).toEqual(whole.oversized.filter((i) => i >= from));
        expect(resumed.splitRequests).toEqual(whole.splitRequests.filter((r) => r.index >= from));
      }
    });
  }

  it('이어 배치해도 뜬 상태는 그대로다 — 같은 상태에서 여러 번 이어 볼 수 있다', () => {
    const input = CASES['2단 · 쪼갤 수 있는 블록 · 축소'];
    const state = paginate({ ...input, snapshotAt: 3 }).state;
    if (!state) throw new Error('상태가 없다');
    const before = JSON.stringify(state);
    paginate({ ...tail(input, 3), resume: { from: 3, state } });
    paginate({ ...tail(input, 3), blockHeights: [10, 20], resume: { from: 3, state } });
    expect(JSON.stringify(state)).toBe(before);
  });

  it('안 주면 결과에 상태가 없다 — 예전 결과 그대로', () => {
    expect(paginate(CASES['1단 · 단 넘김 · 여백']).state).toBeUndefined();
    expect(Object.keys(paginate(CASES['1단 · 단 넘김 · 여백']))).toEqual(['pages', 'oversized', 'splitRequests']);
  });
});
