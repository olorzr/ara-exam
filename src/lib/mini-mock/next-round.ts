import type { MiniMockSetSummary } from './preview';

/**
 * [이번 회차 뽑기] 의 처음 값 (순수, 2026-12-15).
 *
 * 평소에는 학원 시스템 아침 브리핑이 3주 앞 회차를 저절로 뽑는다. 이 단추는 그 전에 손으로 뽑아 보거나 브리핑이
 * 못 뽑았을 때 쓴다. 처음 값은 '가장 최근 학원연도의 다음 회차' 이고, 아직 하나도 없으면 학원연도 첫 회다.
 */

/** 자동 조립을 시작한 학원연도 — 그 전 회차는 마더텅 시험지다(sql/138 표의 하한) */
export const MINI_MOCK_FIRST_YEAR = 2027;

/** 받는 학원연도의 끝 — sql/138 표 CHECK·`mini_mock_generate` 검사와 같다 */
export const MINI_MOCK_LAST_YEAR = 2099;

/** 학원 주는 수요일에 시작한다 — 학원 시스템 `getWeekStart` 와 같다 */
const WEEK_START_DAY = 3;
const DAY_MS = 86_400_000;
const DAYS_PER_WEEK = 7;
const KST_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 'YYYY-MM-DD' → 그날 UTC 자정의 밀리초(달력 날짜만 다룬다) */
function dayMs(date: string): number {
  const m = KST_DATE_RE.exec(date);
  if (!m) throw new Error(`날짜 형식이 아니에요: ${date}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** 그날이 든 학원 주(수~화)의 수요일 */
function weekStartMs(ms: number): number {
  const day = new Date(ms).getUTCDay();
  return ms - (((day - WEEK_START_DAY) + DAYS_PER_WEEK) % DAYS_PER_WEEK) * DAY_MS;
}

/** 학원연도 Y 의 첫 주 = 1월 1일이 든 주(학원 시스템 `miniMockAnchorWeekStart`) */
function anchorMs(year: number): number {
  return weekStartMs(Date.UTC(year, 0, 1));
}

/**
 * 그날이 속한 학원연도 — 1월 1일이 든 주부터 다음 해 1월 1일이 든 주 전까지(학원 시스템 `academyYearForWeek`).
 * @param todayKst - 한국 날짜 'YYYY-MM-DD'
 * @returns 학원연도
 */
export function academicYearOf(todayKst: string): number {
  const week = weekStartMs(dayMs(todayKst));
  const calendarYear = new Date(dayMs(todayKst)).getUTCFullYear();
  return week >= anchorMs(calendarYear + 1) ? calendarYear + 1 : calendarYear;
}

/** 목록에 싣는 최근 회차 수(한 해 50회 안팎, 두 해치) — 서버 조회와 화면이 채운 목록이 같이 쓴다 */
export const MINI_MOCK_LIST_LIMIT = 120;

/** 한 해 회차 상한 — sql/138 `mini_mock_generate` 의 검사와 같다 */
export const MINI_MOCK_MAX_ROUND = 60;

/**
 * 뽑을 회차의 처음 값.
 * @param sets - 이미 있는 회차들
 * @param todayKst - 오늘(한국 날짜 'YYYY-MM-DD')
 * @returns 연도·회차, 받는 범위(~2099년 60회) 안에 남은 회차가 없으면 null
 */
export function suggestNextRound(
  sets: readonly Pick<MiniMockSetSummary, 'year' | 'round'>[],
  todayKst: string,
): { year: number; round: number } | null {
  const academicYear = Math.max(MINI_MOCK_FIRST_YEAR, academicYearOf(todayKst));
  const latestYear = sets.reduce((max, s) => Math.max(max, s.year), 0);
  const year = Math.max(academicYear, latestYear);
  if (year > MINI_MOCK_LAST_YEAR) return null;
  const used = new Set(sets.filter((s) => s.year === year).map((s) => s.round));
  const next = Math.max(0, ...used) + 1;
  if (next <= MINI_MOCK_MAX_ROUND) return { year, round: next };
  // 마지막 회차까지 찼으면 그해의 빈 회차, 그것도 없으면 다음 해 1회
  for (let round = 1; round <= MINI_MOCK_MAX_ROUND; round += 1) {
    if (!used.has(round)) return { year, round };
  }
  return year < MINI_MOCK_LAST_YEAR ? { year: year + 1, round: 1 } : null;
}
