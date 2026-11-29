import type { ProblemQuery } from './queries';

/**
 * '지문 없는 문항만' · '복합 지문 빼기' 필터 (순수 함수).
 *
 * 원장님(2026-11-29): "문법 문제의 경우 지문이 없는 그런 문제를 뽑아낼 수 있는 것도 / 문학 같은 경우에는 딱 1개의 문학만
 * 있는? (가) 지문 (나) 지문 함께 있는 애들 있잖아. 그런 거 없는 것만 고를 수 있는 기능도".
 * 사용자 결정: 복합 지문 = **지문에 등록된 작품이 둘 이상**(`passages.works` 길이). (가) 시 + (나) 평론처럼 작품이 하나만
 * 등록된 묶음 지문은 남긴다. 체크박스는 늘 보이고(축을 골라야 뜨는 `solo` 와 다르다) 기본은 꺼짐이다.
 *
 * ⚠️ '지문 없는 문항만' 은 문항의 제 칸(`passage_id is null`)이라 두 출발점 모두 체인이 건다. '복합 지문 빼기' 는 '다른 문제지에
 *    담긴 문항 빼기'(paper-exclusions.ts)와 같은 수다 — 표에서 출발하면 지문을 반조인으로 임베드해 빼고(두 번째 작품이 있는 지문,
 *    `works->1`), 작품·문법 함수에서 출발하면 임베드 필터가 안 걸려 인자 `p_composite_min_works` 로 넘긴다(archive-rpc.ts, sql/119).
 *    문항의 `work_titles` 로 세지 말 것 — 그것은 그 문항이 **묻는** 작품이라 (나)만 묻는 문항은 한 편이다(sql/33).
 * ⚠️ 문항·지문 표에 작품 수 칸을 더하지 말 것 — 기출 공유 사이트가 행 전체 글자로 판을 재서 모든 출처를 다시 가져가고, 복제 칸 +
 *    트리거는 다른 쓰기와 교착했고, 계산 칸은 인라인이 안 되어 13초였다(sql/119 머리말).
 *    비용(authenticated, 따뜻할 때): 출처만 19 ms · + 복합 빼기 51 ms · + 문제지 빼기 115 ms.
 */

/** 체크박스 이름 */
export const PASSAGE_TYPE_LABELS = {
  no_passage: '지문 없는 문항만',
  no_composite: '복합 지문 빼기',
} as const;

/** 체크박스 옆 설명(title) — 무엇이 남고 무엇이 빠지는지 */
export const PASSAGE_TYPE_HINTS = {
  no_passage: '지문에 딸리지 않은 문항만 보여요 — 문법 개념 문항처럼 문항만으로 풀 수 있는 것',
  no_composite: '작품이 둘 이상 실린 (가)(나) 지문의 문항을 빼요 — 작품이 하나뿐인 지문과 지문 없는 문항은 남아요',
} as const;

/** 이 수 이상의 작품이 등록된 지문을 복합 지문으로 본다 */
export const COMPOSITE_MIN_WORKS = 2;

/** 표 경로의 반조인 임베드 별칭 — 필터도 이 별칭을 쓴다(별칭을 주면 필터도 별칭이어야 한다, query-chain.ts) */
const COMPOSITE_EMBED = 'composite_passage';

/** 기준 수의 작품이 있는가 — 0부터 세므로 (기준 − 1)번째 원소가 있으면 기준 이상이다 */
const COMPOSITE_WORK_PATH = `${COMPOSITE_EMBED}.works->${COMPOSITE_MIN_WORKS - 1}`;

/**
 * '복합 지문 빼기' 가 켜졌으면 select 에 지문 반조인 임베드를 덧붙인다 — 표에서 출발할 때만 부른다.
 * 꺼져 있으면 글자 그대로 돌려준다(요청 주소가 달라지지 않게).
 * @param select - PostgREST select 문자열
 * @param query - 조회 조건
 * @returns 임베드를 덧붙인 select 문자열
 */
export function withCompositeEmbed(select: string, query: Pick<ProblemQuery, 'no_composite'>): string {
  return query.no_composite ? `${select}, ${COMPOSITE_EMBED}:passages!left(id)` : select;
}

/** 조건을 걸 수 있는 요청 — PostgREST 필터 빌더의 필요한 부분만 */
interface PassageTypeFilterable<T> {
  is(column: string, value: null): T;
  not(column: string, operator: string, value: null): T;
}

/**
 * 두 조건을 건다 — 켜진 것만.
 *
 * ⚠️ `no_composite` 는 **표 경로에서만** 여기까지 온다(함수 경로는 `splitArchiveRpc` 가 인자로 옮긴다) — select 가
 *    `withCompositeEmbed` 를 거쳤어야 한다. 반조인: 기준 수의 작품이 있는 지문만 임베드에 남기고, 임베드가 빈 문항만 고른다
 *    (지문 없는 문항·작품이 적은 지문의 문항이 남는다). `is.null` 이 문항을 떨어뜨린다 — 앞 조건만으로는 임베드만 빈다.
 * @param request - 필터 빌더
 * @param query - 조회 조건
 * @returns 조건을 건 빌더
 */
export function applyPassageType<T extends PassageTypeFilterable<T>>(
  request: T, query: Pick<ProblemQuery, 'no_passage' | 'no_composite'>,
): T {
  let next = request;
  if (query.no_passage) next = next.is('passage_id', null);
  if (query.no_composite) next = next.not(COMPOSITE_WORK_PATH, 'is', null).is(COMPOSITE_EMBED, null);
  return next;
}
