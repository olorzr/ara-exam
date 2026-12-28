import { describe, expect, it } from 'vitest';
import { DAILY_TEST_BOOKS, dailyTestHref, dailyTestPath, findDailyTestBook } from '.';

describe('데일리 테스트 책 목록', () => {
  it('책 이름과 주소가 겹치지 않는다', () => {
    expect(new Set(DAILY_TEST_BOOKS.map((b) => b.slug)).size).toBe(DAILY_TEST_BOOKS.length);
    expect(new Set(DAILY_TEST_BOOKS.map((b) => b.title)).size).toBe(DAILY_TEST_BOOKS.length);
  });

  it('주차는 1부터 빠짐없이 이어지고 주제가 비지 않는다', () => {
    for (const book of DAILY_TEST_BOOKS) {
      expect(book.weeks.map((w) => w.no)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
      expect(book.weeks.every((w) => w.topic.trim() !== '')).toBe(true);
    }
  });

  it('주소의 이름으로 책을 찾고, 모르는 이름이면 없다', () => {
    expect(findDailyTestBook('the-ara-vocab-02')?.title).toBe('THE ARA 어휘 02');
    expect(findDailyTestBook('nope')).toBeUndefined();
    expect(dailyTestHref({ slug: 'the-ara-vocab-01' })).toBe('/daily-tests/the-ara-vocab-01');
  });
});

describe('dailyTestPath', () => {
  const book = DAILY_TEST_BOOKS[0];

  it('주차는 두 자리로, 판은 r 뒤에 적는다', () => {
    expect(dailyTestPath(book, 3, 'test')).toBe('daily-tests/the-ara-vocab-01/r1/w03-test.pdf');
    expect(dailyTestPath(book, 20, 'answer')).toBe('daily-tests/the-ara-vocab-01/r1/w20-answer.pdf');
    expect(dailyTestPath({ ...book, rev: 2 }, 'all', 'test')).toBe('daily-tests/the-ara-vocab-01/r2/all-test.pdf');
  });

  it('없는 주차와 저장소가 못 받는 이름은 거절한다', () => {
    expect(() => dailyTestPath(book, 0, 'test')).toThrow('없는 주차');
    expect(() => dailyTestPath(book, 21, 'test')).toThrow('없는 주차');
    expect(() => dailyTestPath({ ...book, slug: '어휘 01' }, 1, 'test')).toThrow('책 이름');
  });

  it('모든 책의 파일 경로가 서로 다르다', () => {
    const paths = DAILY_TEST_BOOKS.flatMap((b) => [...b.weeks.map((w) => w.no), 'all' as const]
      .flatMap((part) => [dailyTestPath(b, part, 'test'), dailyTestPath(b, part, 'answer')]));
    expect(new Set(paths).size).toBe(84);
  });
});
