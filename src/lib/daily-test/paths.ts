import type { DailyTestBook } from './catalog';

/** 학생이 푸는 테스트지인가, 선생님이 보는 정답인가 */
export type DailyTestKind = 'test' | 'answer';

/** 한 주치 또는 전체 주차를 한 파일로 묶은 것 */
export type DailyTestPart = number | 'all';

/** 저장소 경로 조각에 쓸 수 있는 글자 — 한글·공백이 들면 올리기가 거절된다 */
const SAFE_SLUG = /^[0-9a-z-]{1,64}$/;

/**
 * 테스트지 PDF 의 저장소 경로(버킷 `exam-problem-bank` 기준).
 * @param book - 데일리 테스트 책
 * @param part - 주차(1부터) 또는 전체
 * @param kind - 테스트지 또는 정답
 * @returns 버킷 기준 경로 — 예: `daily-tests/the-ara-vocab-01/r1/w03-test.pdf`
 */
export function dailyTestPath(
  book: Pick<DailyTestBook, 'slug' | 'rev' | 'weeks'>,
  part: DailyTestPart,
  kind: DailyTestKind,
): string {
  if (!SAFE_SLUG.test(book.slug)) {
    throw new Error(`저장소 경로로 쓸 수 없는 책 이름이에요: ${book.slug}`);
  }
  if (part !== 'all' && !book.weeks.some((week) => week.no === part)) {
    throw new Error(`없는 주차예요: ${part}`);
  }
  const name = part === 'all' ? 'all' : `w${String(part).padStart(2, '0')}`;
  return `daily-tests/${book.slug}/r${book.rev}/${name}-${kind}.pdf`;
}
