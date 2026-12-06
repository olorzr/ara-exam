import { CAPACITY_SAFETY_PX } from './constants';

/**
 * 블록 앞에서 쪽을 강제로 넘기는 방식(책의 장 시작).
 * `'page'` 는 새 쪽에서, `'odd'` 는 홀수(오른쪽) 쪽에서 시작한다 — 필요하면 빈 쪽을 한 장 끼운다.
 * `'column'` 은 다음 단에서 시작한다 — 간격을 떼고 단 끝에 앉힌 문항 뒤를 비워 두는 데 쓴다(usePaperSplit).
 */
export type BreakBefore = 'page' | 'odd' | 'column' | false;

/** 한 페이지의 컬럼별 블록 인덱스 배치 */
export interface PagePlan {
  /** columns[c] = c 번 컬럼에 들어갈 블록 인덱스들 (원본 순서 유지) */
  columns: number[][];
  /**
   * 쪽 맞춤(`'odd'`)·배수 채움(`padPagesTo`)이 끼운 빈 쪽 — 머리글·푸터 없이 종이 한 장으로 그린다.
   * ⚠️ **빈 쪽에만 키를 둔다.** 보통 쪽에 `blank: false` 를 적으면 배치 서명(`JSON.stringify`)과
   *    기존 `toEqual` 테스트가 옵션을 안 쓰는 문서에서도 달라진다.
   */
  blank?: true;
}

export interface PaginateInput {
  /** 블록별 실측 높이(px). 순서 = 문서상 순서 */
  blockHeights: number[];
  columns: 1 | 2;
  /** 1페이지 본문 영역 높이 (전체 헤더가 커서 보통 더 작다) */
  firstPageBodyHeight: number;
  /** 2페이지 이후 본문 영역 높이 (컴팩트 헤더 기준) */
  laterPageBodyHeight: number;
  /** 매 페이지·매 컬럼 상단에 반복되는 헤더 높이 (단어장 컬럼 헤더 등) */
  columnHeaderHeight?: number;
  /** 블록별 '행 단위로 더 쪼갤 수 있음' 표시 (개념지의 표). 없으면 전부 불가 */
  splittable?: readonly boolean[];
  /** 블록별 강제 쪽 넘김 (책의 장 시작). `splittable` 과 같은 평행 배열 — 없으면 전부 `false` */
  breakBefore?: readonly BreakBefore[];
  /**
   * 블록별 '단 맨 위에 오면 세지 않는 위 여백'(px) — 블록 높이에 든 몫이다. 그리는 쪽은 단의 첫 블록에서
   * 그 여백을 0 으로 그린다(print-a4.css 의 `[data-gap-top]`). 단 머리에 빈 띠만 남거나, 여백 몫 때문에
   * 빈 단을 건너뛰지 않게 한다(답지의 '해설' 띠 위 여백). 없으면 전부 0 — 배치가 예전 그대로다
   */
  gapTop?: readonly number[];
  /**
   * 블록별 '단을 끝내면 세지 않는 아래 여백'(px) — 다음 블록과 띄우는 몫이라 단 끝에서는 띄울 것이 없다.
   * 그리는 쪽은 단의 마지막 블록에서 0 으로 그린다(`[data-gap-bottom]`). 그 여백만 안 들어가 블록이
   * 다음 단으로 밀리지 않게 한다(답지의 문항 해설 사이). 없으면 전부 0
   */
  gapBottom?: readonly number[];
  /**
   * 끝에 빈 쪽을 붙여 쪽 수를 이 배수로 맞춘다(무선제본 내지는 4). 정수 2 이상일 때만 — 그 밖은 그대로.
   * 블록이 하나도 없으면 채우지 않는다. 중철(`bookletSheets`)도 4의 배수로 맞추므로 함께 쓰면 중복일 뿐이다.
   */
  padPagesTo?: number;
  /**
   * 이 블록 앞에서 멈추고 그때의 상태를 결과의 `state` 로 돌려준다 — 결과의 쪽·축소·요청은 거기까지만이다.
   * 잘라 보기 탐색(`part-split-search.ts`)이 문항 앞까지를 한 번만 배치하려고 쓴다. 없으면 끝까지(예전 그대로)
   */
  snapshotAt?: number;
  /**
   * `snapshotAt` 으로 뜬 상태에서 `from` 번 블록부터 이어 배치한다 — 그 앞 블록들은 상태를 뜰 때와 같아야 한다.
   * ⚠️ 이때 블록별 배열(`blockHeights`·`splittable`·`breakBefore`·`gapTop`·`gapBottom`)은 **이어 놓을 블록만** 담는다
   * (0 번 칸 = `from` 번 블록) — 후보마다 문서 전체 배열을 복사하지 않으려고(코덱스 마지막 라운드 15). 결과의 블록 번호는
   * 문서 전체 번호이고, 축소·요청에는 `from` 앞 블록이 없다. 그리디라 앞 블록의 자리는 뒤 블록에 영향을 받지 않는다
   */
  resume?: { from: number; state: PaginateState };
}

/** 배치 도중의 상태 — 지금까지의 쪽들 · 지금 단 · 그 단의 남은 높이 */
export interface PaginateState {
  pages: readonly PagePlan[];
  colIdx: number;
  remaining: number;
}

/** 이어 쓸 쪽만 새로 — 앞 쪽들은 다시 쓰지 않으니 그대로 함께 쓴다 */
function continuePages(pages: readonly PagePlan[]): PagePlan[] {
  const last = pages[pages.length - 1];
  return last ? [...pages.slice(0, -1), { ...last, columns: last.columns.map((column) => [...column]) }] : [];
}

/**
 * 남은 공간에 안 들어간 분할 가능 블록 — 호출부가 앞 조각은 `firstCapacity`,
 * 나머지 조각은 `laterCapacity` 에 맞춰 쪼개면 지금 페이지를 채우고 다음으로 이어진다.
 */
export interface SplitRequest {
  index: number;
  /** 블록이 놓이려던 자리의 남은 높이(px). 0 이하일 수 있다(앞 블록이 넘친 뒤) */
  firstCapacity: number;
  /** 뒤 조각들이 놓일 칸의 용량(px) */
  laterCapacity: number;
}

export interface PaginateResult {
  pages: PagePlan[];
  /** 한 페이지에도 통째로 안 들어가 축소 배치한 블록 인덱스 */
  oversized: number[];
  /**
   * 남은 공간에 안 들어간 분할 가능 블록들 (문서 순서).
   * 첫 요청만 정확하다 — 앞 블록을 쪼개면 뒤 블록의 남은 공간이 바뀌므로 호출부는 한 번에 하나만 처리한다.
   */
  splitRequests: SplitRequest[];
  /** `snapshotAt` 을 줬을 때 그 블록 앞의 상태 */
  state?: PaginateState;
}

/**
 * 실측 높이를 받아 블록들을 페이지·컬럼에 그리디로 채운다.
 *
 * 블록 순서는 절대 재배열하지 않는다 — 문항 번호와 답안지 매핑이 어긋난다.
 * 채움 순서는 페이지 안에서 좌 → 우 컬럼, 그다음 새 페이지.
 */
export function paginate({
  blockHeights,
  columns,
  firstPageBodyHeight,
  laterPageBodyHeight,
  columnHeaderHeight = 0,
  splittable,
  breakBefore,
  gapTop,
  gapBottom,
  padPagesTo,
  snapshotAt,
  resume,
}: PaginateInput): PaginateResult {
  let pages: PagePlan[] = [];
  const oversized: number[] = [];
  const splitRequests: SplitRequest[] = [];
  if (blockHeights.length === 0) return { pages, oversized, splitRequests };

  const capFirst = Math.max(0, firstPageBodyHeight - columnHeaderHeight - CAPACITY_SAFETY_PX);
  const capLater = Math.max(0, laterPageBodyHeight - columnHeaderHeight - CAPACITY_SAFETY_PX);
  // 1단이면 뒤 조각은 반드시 다음 페이지 이후(컴팩트 헤더)에 놓인다.
  // 2단이면 같은 페이지의 오른쪽 칸일 수도 있어 어디에 놓여도 맞는 작은 쪽을 쓴다
  const laterCapacity = columns === 1 ? capLater : Math.min(capFirst, capLater);

  let colIdx = 0;
  let remaining = 0;

  const capOfCurrentPage = () => (pages.length <= 1 ? capFirst : capLater);
  const currentPage = () => pages[pages.length - 1];
  const pageHasContent = () => {
    const page = currentPage();
    return Boolean(page) && page.columns.some((col) => col.length > 0);
  };
  const openPage = () => {
    pages.push({ columns: Array.from({ length: columns }, () => [] as number[]) });
    colIdx = 0;
    remaining = capOfCurrentPage();
  };
  const commit = (index: number, height: number) => {
    currentPage().columns[colIdx].push(index);
    remaining -= height;
  };
  const blankPage = (): PagePlan => ({
    columns: Array.from({ length: columns }, () => [] as number[]),
    blank: true,
  });

  if (resume) {
    pages = continuePages(resume.state.pages);
    colIdx = resume.state.colIdx;
    remaining = resume.state.remaining;
  } else {
    openPage();
  }

  // 이어 배치면 블록별 배열의 0 번 칸이 `from` 번 블록이다
  const base = resume?.from ?? 0;
  for (let i = base; i < base + blockHeights.length; i++) {
    if (i === snapshotAt) {
      return { pages, oversized, splitRequests, state: { pages: continuePages(pages), colIdx, remaining } };
    }
    const height = blockHeights[i - base];
    const lead = gapTop?.[i - base] ?? 0;
    const trail = gapBottom?.[i - base] ?? 0;
    // 단 맨 위면 위 여백을 안 센다(그려지지도 않는다). 아래 여백은 단을 끝낼 때 안 그려지므로 들어가는지 볼 때 뺀다 —
    // 다 차지 않아도 이 블록이 단 끝이면 그 여백은 안 그려지고, 다음 블록은 남은 자리가 모자라 다음 단으로 간다
    const atColumnTop = () => currentPage().columns[colIdx].length === 0;
    const placedHeight = () => (atColumnTop() ? height - lead : height);
    const fits = () => placedHeight() - trail <= remaining;
    const place = () => commit(i, placedHeight());

    const brk = breakBefore?.[i - base];
    if (brk === 'column') {
      // 지금 단이 비어 있으면 이미 단 머리다 — 넘기면 빈 단이 생긴다
      if (currentPage().columns[colIdx].length > 0) {
        if (colIdx < columns - 1) {
          colIdx += 1;
          remaining = capOfCurrentPage();
        } else {
          openPage();
        }
      }
    } else if (brk) {
      // 지금 쪽에 내용이 있을 때만 넘긴다 — 첫 블록이면 1쪽이 비어 있고(홀수다) 앞에 빈 장을 만들지 않는다
      if (pageHasContent()) openPage();
      // 새 쪽이 짝수(왼쪽 면)면 그 쪽을 빈 쪽으로 못박고 한 쪽 더 연다. 1쪽은 늘 홀수라 빈 쪽이 될 일이 없다
      if (brk === 'odd' && pages.length % 2 === 0) {
        pages[pages.length - 1] = blankPage();
        openPage();
      }
    }

    if (fits()) {
      place();
      continue;
    }

    // 쪼갤 수 있는 블록이면 지금 자리를 채우도록 요청만 남기고, 배치는 아래 규칙대로 계속한다
    // (호출부가 쪼개기 전에도 레이아웃은 유효해야 한다)
    if (splittable?.[i - base]) splitRequests.push({ index: i, firstCapacity: remaining, laterCapacity });

    // 같은 페이지의 다음 컬럼들을 먼저 시도
    let placed = false;
    while (colIdx < columns - 1) {
      colIdx++;
      remaining = capOfCurrentPage();
      if (fits()) {
        place();
        placed = true;
        break;
      }
    }
    if (placed) continue;

    // 새 페이지 — 단, 지금 페이지가 완전히 비어 있으면 빈 장이 생기므로 열지 않는다
    if (pageHasContent()) {
      openPage();
      if (fits()) {
        place();
        continue;
      }
    }

    // 빈 페이지 한 장에도 안 들어가는 블록 → 단독 배치하고 렌더 단계에서 축소한다.
    // 페이지가 비어 있는데 컬럼만 넘어와 있으면 왼쪽 컬럼이 빈 채로 남으므로 되돌린다
    if (!pageHasContent()) colIdx = 0;
    oversized.push(i);
    commit(i, height);
    remaining = -1;
    colIdx = columns - 1; // 다음 블록은 반드시 새 페이지에서 시작
  }

  // 무선제본 내지는 쪽 수가 4의 배수여야 한다 — 끝에 빈 쪽을 붙인다(쪽 번호·`onLayout` 이 이 수를 그대로 쓴다)
  if (padPagesTo !== undefined && Number.isInteger(padPagesTo) && padPagesTo > 1) {
    while (pages.length % padPagesTo !== 0) pages.push(blankPage());
  }

  return { pages, oversized, splitRequests };
}

/** 페이지네이션 결과에서 블록이 배치된 페이지 번호(0-based)를 찾는다. 없으면 -1 */
export function findBlockPage(pages: PagePlan[], blockIndex: number): number {
  for (let p = 0; p < pages.length; p++) {
    if (pages[p].columns.some((col) => col.includes(blockIndex))) return p;
  }
  return -1;
}

/**
 * 블록마다 놓인 쪽(0-based) — 한 번에 다 센다(`findBlockPage` 를 블록마다 부르면 쪽 × 블록이다).
 * 배치 결과(`paginate`)는 그대로 두고 그 위에서 계산한다 — 엔진 출력의 바이트 동일성을 건드리지 않는다.
 * 책 목차가 장마다 시작 쪽을 찍는 데 쓴다.
 * @param pages - 배치 결과
 * @param blockCount - 블록 수 — 어느 쪽에도 없는 블록(배치 전·잘못된 인덱스)은 -1 로 채운다
 * @returns 블록 인덱스 → 쪽 인덱스. 인쇄 쪽 번호는 여기에 1을 더한 값이다
 */
export function blockPagesOf(pages: readonly PagePlan[], blockCount: number): number[] {
  const out = Array.from({ length: blockCount }, () => -1);
  pages.forEach((page, p) => {
    page.columns.forEach((column) => {
      column.forEach((index) => {
        if (index >= 0 && index < blockCount && out[index] === -1) out[index] = p;
      });
    });
  });
  return out;
}
