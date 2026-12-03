import { describe, expect, it } from 'vitest';
import { CAPACITY_SAFETY_PX } from './constants';
import { blockPagesOf, findBlockPage, paginate } from './paginate';

/** 테스트 가독성을 위해 안전 마진을 미리 얹은 본문 높이 */
const body = (usable: number) => usable + CAPACITY_SAFETY_PX;

describe('paginate', () => {
  it('블록이 없으면 페이지도 없다', () => {
    const result = paginate({
      blockHeights: [],
      columns: 1,
      firstPageBodyHeight: body(100),
      laterPageBodyHeight: body(100),
    });
    expect(result.pages).toEqual([]);
    expect(result.oversized).toEqual([]);
  });

  it('용량 안이면 한 페이지에 모두 담는다', () => {
    const result = paginate({
      blockHeights: [30, 30, 30],
      columns: 1,
      firstPageBodyHeight: body(100),
      laterPageBodyHeight: body(100),
    });
    expect(result.pages).toHaveLength(1);
    expect(result.pages[0].columns[0]).toEqual([0, 1, 2]);
  });

  it('넘치면 다음 페이지로 넘기고 순서를 유지한다', () => {
    const result = paginate({
      blockHeights: [40, 40, 40, 40],
      columns: 1,
      firstPageBodyHeight: body(100),
      laterPageBodyHeight: body(100),
    });
    expect(result.pages).toHaveLength(2);
    expect(result.pages[0].columns[0]).toEqual([0, 1]);
    expect(result.pages[1].columns[0]).toEqual([2, 3]);
  });

  it('1페이지는 전체 헤더 때문에 용량이 작다', () => {
    const result = paginate({
      blockHeights: [40, 40, 40],
      columns: 1,
      firstPageBodyHeight: body(50),
      laterPageBodyHeight: body(100),
    });
    expect(result.pages[0].columns[0]).toEqual([0]);
    expect(result.pages[1].columns[0]).toEqual([1, 2]);
  });

  it('2단은 좌 → 우 컬럼 순으로 채운 뒤 다음 페이지로 간다', () => {
    const result = paginate({
      blockHeights: [60, 60, 60, 60, 60],
      columns: 2,
      firstPageBodyHeight: body(100),
      laterPageBodyHeight: body(100),
    });
    expect(result.pages).toHaveLength(3);
    expect(result.pages[0].columns).toEqual([[0], [1]]);
    expect(result.pages[1].columns).toEqual([[2], [3]]);
    expect(result.pages[2].columns).toEqual([[4], []]);
  });

  it('컬럼 헤더 높이는 모든 컬럼 용량에서 빠진다', () => {
    const result = paginate({
      blockHeights: [50, 50],
      columns: 1,
      firstPageBodyHeight: body(100),
      laterPageBodyHeight: body(100),
      columnHeaderHeight: 20,
    });
    // 용량 80 — 50 두 개는 못 들어간다
    expect(result.pages).toHaveLength(2);
  });

  it('한 페이지보다 큰 블록은 단독 배치하고 oversized 로 표시한다', () => {
    const result = paginate({
      blockHeights: [30, 500, 30],
      columns: 1,
      firstPageBodyHeight: body(100),
      laterPageBodyHeight: body(100),
    });
    expect(result.oversized).toEqual([1]);
    expect(result.pages).toHaveLength(3);
    expect(result.pages[0].columns[0]).toEqual([0]);
    expect(result.pages[1].columns[0]).toEqual([1]);
    expect(result.pages[2].columns[0]).toEqual([2]);
  });

  it('첫 블록이 커도 빈 페이지를 앞에 만들지 않는다', () => {
    const result = paginate({
      blockHeights: [500],
      columns: 1,
      firstPageBodyHeight: body(100),
      laterPageBodyHeight: body(100),
    });
    expect(result.pages).toHaveLength(1);
    expect(result.pages[0].columns[0]).toEqual([0]);
    expect(result.oversized).toEqual([0]);
  });

  it('2단에서 큰 블록을 단독 배치할 때 왼쪽 컬럼을 비워 두지 않는다', () => {
    const result = paginate({
      blockHeights: [500, 30],
      columns: 2,
      firstPageBodyHeight: body(100),
      laterPageBodyHeight: body(100),
    });
    expect(result.oversized).toEqual([0]);
    expect(result.pages[0].columns).toEqual([[0], []]);
    expect(result.pages[1].columns[0]).toEqual([1]);
  });

  it('모든 블록이 정확히 한 번씩만 배치된다', () => {
    const heights = Array.from({ length: 137 }, (_, i) => 20 + (i % 7) * 5);
    const result = paginate({
      blockHeights: heights,
      columns: 2,
      firstPageBodyHeight: body(400),
      laterPageBodyHeight: body(500),
    });
    const placed = result.pages.flatMap((page) => page.columns.flat());
    expect(placed).toHaveLength(heights.length);
    expect([...placed].sort((a, b) => a - b)).toEqual(heights.map((_, i) => i));
    expect(placed).toEqual([...placed].sort((a, b) => a - b)); // 순서 보존
  });
});

describe('paginate — 분할 요청', () => {
  it('남은 자리에 안 들어가면 그 자리 크기로 분할을 요청한다', () => {
    const result = paginate({
      blockHeights: [40, 80],
      columns: 1,
      firstPageBodyHeight: body(100),
      laterPageBodyHeight: body(120),
      splittable: [false, true],
    });
    // 40 을 쓰고 남은 60 이 앞 조각 용량, 뒤 조각은 2페이지 용량 120
    expect(result.splitRequests).toEqual([{ index: 1, firstCapacity: 60, laterCapacity: 120 }]);
  });

  it('쪼갤 수 없는 블록은 요청하지 않는다', () => {
    const result = paginate({
      blockHeights: [40, 80],
      columns: 1,
      firstPageBodyHeight: body(100),
      laterPageBodyHeight: body(120),
    });
    expect(result.splitRequests).toEqual([]);
  });

  it('다 들어가면 요청이 없다', () => {
    const result = paginate({
      blockHeights: [40, 40],
      columns: 1,
      firstPageBodyHeight: body(100),
      laterPageBodyHeight: body(100),
      splittable: [true, true],
    });
    expect(result.splitRequests).toEqual([]);
  });

  it('2단에서는 어느 칸에 놓여도 맞도록 작은 쪽 용량을 준다', () => {
    const result = paginate({
      blockHeights: [200],
      columns: 2,
      firstPageBodyHeight: body(100),
      laterPageBodyHeight: body(150),
      splittable: [true],
    });
    expect(result.splitRequests).toEqual([{ index: 0, firstCapacity: 100, laterCapacity: 100 }]);
  });

  it('한 페이지에도 안 들어가는 표는 축소 대상이면서 분할 요청도 남긴다', () => {
    const result = paginate({
      blockHeights: [500],
      columns: 1,
      firstPageBodyHeight: body(100),
      laterPageBodyHeight: body(100),
      splittable: [true],
    });
    expect(result.oversized).toEqual([0]);
    expect(result.splitRequests).toEqual([{ index: 0, firstCapacity: 100, laterCapacity: 100 }]);
  });

  it('요청은 문서 순서다', () => {
    const result = paginate({
      blockHeights: [80, 80, 80],
      columns: 1,
      firstPageBodyHeight: body(100),
      laterPageBodyHeight: body(100),
      splittable: [true, true, true],
    });
    expect(result.splitRequests.map((request) => request.index)).toEqual([1, 2]);
  });
});

describe('findBlockPage', () => {
  it('블록이 놓인 페이지 번호를 찾는다', () => {
    const { pages } = paginate({
      blockHeights: [40, 40, 40],
      columns: 1,
      firstPageBodyHeight: body(100),
      laterPageBodyHeight: body(100),
    });
    expect(findBlockPage(pages, 0)).toBe(0);
    expect(findBlockPage(pages, 2)).toBe(1);
    expect(findBlockPage(pages, 99)).toBe(-1);
  });
});

describe('blockPagesOf', () => {
  it('블록마다 findBlockPage 와 같은 쪽 — 2단·여러 쪽', () => {
    const blockHeights = [40, 40, 40, 40, 40, 40, 40, 40, 40, 40];
    const { pages } = paginate({ blockHeights, columns: 2, firstPageBodyHeight: 120, laterPageBodyHeight: 150 });
    const got = blockPagesOf(pages, blockHeights.length);
    expect(got).toEqual(blockHeights.map((_, i) => findBlockPage(pages, i)));
    expect(got.every((p) => p >= 0)).toBe(true);
  });

  it("'odd' 로 끼운 빈 쪽을 건너뛴 자리를 준다 — 목차의 장 시작 쪽", () => {
    const { pages } = paginate({
      blockHeights: [30, 30], columns: 1, firstPageBodyHeight: 100, laterPageBodyHeight: 100,
      breakBefore: [false, 'odd'], padPagesTo: 4,
    });
    expect(blockPagesOf(pages, 2)).toEqual([0, 2]);
  });

  it('어느 쪽에도 없는 블록은 -1', () => {
    expect(blockPagesOf([], 2)).toEqual([-1, -1]);
    expect(blockPagesOf([{ columns: [[0]] }], 3)).toEqual([0, -1, -1]);
  });
});

describe('paginate — 강제 쪽 넘김 · 빈 쪽 · 배수 채움', () => {
  const base = { columns: 1 as const, firstPageBodyHeight: body(100), laterPageBodyHeight: body(100) };

  it("'page' 는 남은 자리를 버리고 새 쪽에서 시작한다", () => {
    const { pages } = paginate({ ...base, blockHeights: [30, 30, 30], breakBefore: [false, false, 'page'] });
    expect(pages).toEqual([{ columns: [[0, 1]] }, { columns: [[2]] }]);
  });

  it("첫 블록의 'page'·'odd' 는 앞에 빈 쪽을 만들지 않는다", () => {
    expect(paginate({ ...base, blockHeights: [30], breakBefore: ['page'] }).pages).toEqual([{ columns: [[0]] }]);
    expect(paginate({ ...base, blockHeights: [30], breakBefore: ['odd'] }).pages).toEqual([{ columns: [[0]] }]);
  });

  it("'page' 가 연달아 와도 빈 쪽 없이 한 쪽씩이다", () => {
    const { pages } = paginate({ ...base, blockHeights: [30, 30], breakBefore: ['page', 'page'] });
    expect(pages).toEqual([{ columns: [[0]] }, { columns: [[1]] }]);
  });

  it("'odd' 인데 다음 쪽이 짝수면 빈 쪽을 끼워 홀수 쪽에서 시작한다", () => {
    const { pages } = paginate({ ...base, blockHeights: [30, 30], breakBefore: [false, 'odd'] });
    expect(pages).toEqual([{ columns: [[0]] }, { columns: [[]], blank: true }, { columns: [[1]] }]);
    expect(findBlockPage(pages, 1) % 2).toBe(0); // 0-based 2 = 3쪽(홀수)
  });

  it("'odd' 인데 다음 쪽이 이미 홀수면 빈 쪽이 없다", () => {
    // 블록 0·1 이 1·2쪽을 채우고 블록 2 는 3쪽에서 시작한다
    const { pages } = paginate({ ...base, blockHeights: [80, 80, 30], breakBefore: [false, false, 'odd'] });
    expect(pages).toEqual([{ columns: [[0]] }, { columns: [[1]] }, { columns: [[2]] }]);
  });

  it("2단에서 'page' 는 오른쪽 칸이 비어 있어도 새 쪽 왼쪽 칸에서 시작한다", () => {
    const { pages } = paginate({
      ...base, columns: 2, blockHeights: [30, 30], breakBefore: [false, 'page'],
    });
    expect(pages).toEqual([{ columns: [[0], []] }, { columns: [[1], []] }]);
  });

  it('빈 쪽도 단 수만큼 빈 칸을 가진다', () => {
    const { pages } = paginate({
      ...base, columns: 2, blockHeights: [30, 30], breakBefore: [false, 'odd'],
    });
    expect(pages[1]).toEqual({ columns: [[], []], blank: true });
  });

  it("한 쪽보다 큰 블록 뒤의 'page' 는 쪽을 하나만 늘린다", () => {
    const { pages, oversized } = paginate({ ...base, blockHeights: [500, 30], breakBefore: [false, 'page'] });
    expect(oversized).toEqual([0]);
    expect(pages).toEqual([{ columns: [[0]] }, { columns: [[1]] }]);
  });

  it("쪼갤 수 있는 블록이 'page' 로 시작하면 앞 조각 용량이 새 쪽 전체다", () => {
    const { splitRequests } = paginate({
      ...base, blockHeights: [30, 300], breakBefore: [false, 'page'], splittable: [false, true],
    });
    expect(splitRequests).toEqual([{ index: 1, firstCapacity: 100, laterCapacity: 100 }]);
  });

  it('padPagesTo — 끝에 빈 쪽을 붙여 배수로 맞춘다', () => {
    const five = paginate({ ...base, blockHeights: [80, 80, 80, 80, 80], padPagesTo: 4 }).pages;
    expect(five).toHaveLength(8);
    expect(five.slice(5).every((p) => p.blank === true)).toBe(true);
    expect(paginate({ ...base, blockHeights: [80, 80, 80, 80], padPagesTo: 4 }).pages).toHaveLength(4);
    expect(paginate({ ...base, blockHeights: [], padPagesTo: 4 }).pages).toEqual([]);
    for (const pad of [undefined, 0, 1, 2.5]) {
      expect(paginate({ ...base, blockHeights: [80, 80, 80], padPagesTo: pad }).pages).toHaveLength(3);
    }
  });

  it("'odd' 로 끼운 빈 쪽도 배수 채움에서 센다", () => {
    const { pages } = paginate({
      ...base, blockHeights: [30, 30], breakBefore: [false, 'odd'], padPagesTo: 4,
    });
    expect(pages.map((p) => Boolean(p.blank))).toEqual([false, true, false, true]);
  });

  it('옵션을 안 쓰거나 전부 false 면 배치가 글자 하나까지 같고 blank 키가 없다', () => {
    const heights = Array.from({ length: 137 }, (_, i) => 20 + (i % 7) * 5);
    const input = { blockHeights: heights, columns: 2 as const, firstPageBodyHeight: body(400), laterPageBodyHeight: body(500) };
    const plain = paginate(input);
    const allFalse = paginate({ ...input, breakBefore: heights.map(() => false as const) });
    expect(JSON.stringify(allFalse)).toBe(JSON.stringify(plain));
    expect(plain.pages.some((page) => 'blank' in page)).toBe(false);
  });
});

describe('paginate — 다음 단에서 시작(`column`)', () => {
  const input = { firstPageBodyHeight: 300 + CAPACITY_SAFETY_PX, laterPageBodyHeight: 300 + CAPACITY_SAFETY_PX };

  it('자리가 남아도 다음 단으로 간다', () => {
    const { pages } = paginate({ ...input, columns: 2, blockHeights: [100, 100], breakBefore: [false, 'column'] });
    expect(pages).toEqual([{ columns: [[0], [1]] }]);
  });

  it('마지막 단이면 새 쪽으로 간다', () => {
    const { pages } = paginate({ ...input, columns: 1, blockHeights: [100, 100], breakBefore: [false, 'column'] });
    expect(pages).toEqual([{ columns: [[0]] }, { columns: [[1]] }]);
  });

  it('단 머리에서는 넘기지 않는다 — 빈 단을 만들지 않는다', () => {
    const { pages } = paginate({ ...input, columns: 2, blockHeights: [100], breakBefore: ['column'] });
    expect(pages).toEqual([{ columns: [[0], []] }]);
  });
});

/**
 * 답지의 '해설' 띠 위 여백·문항 해설 사이 여백(2026-12-04) — 단 경계에서 여백 몫 때문에 블록이 밀리지 않게.
 * 그리는 쪽은 print-a4.css 가 단의 첫·마지막 블록에서 같은 여백을 0 으로 그린다(코덱스 1R).
 */
describe('paginate — 단 경계에서 세지 않는 여백(`gapTop`·`gapBottom`)', () => {
  const input = { columns: 2 as const, firstPageBodyHeight: body(100), laterPageBodyHeight: body(100) };

  it('옵션이 없으면 예전 배치 그대로다', () => {
    const plain = paginate({ ...input, blockHeights: [60, 50, 50] });
    const zeros = paginate({ ...input, blockHeights: [60, 50, 50], gapTop: [0, 0, 0], gapBottom: [0, 0, 0] });
    expect(zeros).toEqual(plain);
  });

  it('아래 여백만 안 들어가면 그 블록은 단 끝에 앉고, 다음 블록은 다음 단으로 간다', () => {
    // 60 + 50 = 110 > 100 이지만 둘째 블록의 아래 여백 16 을 빼면 94 — 단 끝이라 여백은 안 그려진다
    const r = paginate({ ...input, blockHeights: [60, 50, 30], gapBottom: [16, 16, 16] });
    expect(r.pages).toEqual([{ columns: [[0, 1], [2]] }]);
    // 여백이 없었으면 둘째 블록부터 오른쪽 단이다
    expect(paginate({ ...input, blockHeights: [60, 50, 30] }).pages).toEqual([{ columns: [[0], [1, 2]] }]);
  });

  it('위 여백은 단 맨 위에서만 뺀다 — 여백 몫 때문에 빈 단을 건너뛰지 않는다', () => {
    // 오른쪽 단이 비었고 블록 높이 110 중 위 여백 18 을 빼면 92 라 들어간다
    const r = paginate({ ...input, blockHeights: [90, 110], gapTop: [0, 18] });
    expect(r.pages).toEqual([{ columns: [[0], [1]] }]);
    expect(r.oversized).toEqual([]);
    // 같은 단 가운데라면 위 여백도 센다: 50 + 60 = 110 > 100 이라 다음 단으로
    expect(paginate({ ...input, blockHeights: [50, 60], gapTop: [0, 18] }).pages).toEqual([{ columns: [[0], [1]] }]);
  });

  it('단 맨 위에 앉은 블록은 위 여백을 뺀 높이만 차지한다', () => {
    // 첫 블록 40(위 여백 18 → 22) 뒤에 78 이 들어간다(22 + 78 = 100)
    const r = paginate({ ...input, blockHeights: [40, 78], gapTop: [18, 0] });
    expect(r.pages).toEqual([{ columns: [[0, 1], []] }]);
  });
});
