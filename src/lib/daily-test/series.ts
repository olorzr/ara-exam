import { DAILY_TEST_BOOKS, DAILY_TEST_SERIES, type DailyTestBook, type DailyTestSeries } from './catalog';

/** 한 종류와 그 종류의 책들 */
export interface DailyTestSeriesGroup {
  series: DailyTestSeries;
  books: DailyTestBook[];
}

/**
 * 책을 종류별로 묶는다. 종류는 `DAILY_TEST_SERIES` 차례, 책은 목록 차례이고 책이 없는 종류는 뺀다.
 * @param books - 묶을 책(기본은 올린 책 전부)
 * @returns 종류별 묶음
 */
export function dailyTestSeriesGroups(books: readonly DailyTestBook[] = DAILY_TEST_BOOKS): DailyTestSeriesGroup[] {
  return DAILY_TEST_SERIES
    .map((series) => ({ series, books: books.filter((book) => book.series === series.id) }))
    .filter((group) => group.books.length > 0);
}

/**
 * 종류 이름을 뗀 권 이름 — 종류 아래에 늘어놓을 때 쓴다(`어휘 01` → `01`).
 * @param book - 데일리 테스트 책
 * @param series - 그 책의 종류
 * @returns 권 이름. 제목이 종류 이름으로 시작하지 않으면 제목 그대로
 */
export function dailyTestVolumeLabel(book: Pick<DailyTestBook, 'title'>, series: Pick<DailyTestSeries, 'title'>): string {
  const prefix = `${series.title} `;
  return book.title.startsWith(prefix) ? book.title.slice(prefix.length) : book.title;
}
