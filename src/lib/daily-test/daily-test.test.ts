import { describe, expect, it } from 'vitest';
import {
  DAILY_TEST_BOOKS, dailyTestHref, dailyTestPath, dailyTestSeriesGroups, dailyTestVolumeLabel, findDailyTestBook,
} from '.';

describe('데일리 테스트 책 목록', () => {
  it('책 이름과 주소가 겹치지 않는다', () => {
    expect(new Set(DAILY_TEST_BOOKS.map((b) => b.slug)).size).toBe(DAILY_TEST_BOOKS.length);
    expect(new Set(DAILY_TEST_BOOKS.map((b) => b.title)).size).toBe(DAILY_TEST_BOOKS.length);
  });

  it('주차는 1부터 빠짐없이 이어지고 주제가 비지 않는다', () => {
    for (const book of DAILY_TEST_BOOKS) {
      expect(book.weeks.map((w) => w.no)).toEqual(book.weeks.map((_, i) => i + 1));
      expect(book.weeks.every((w) => w.topic.trim() !== '')).toBe(true);
    }
  });

  it('책마다 테스트지 수와 차례를 세는 말이 맞는다', () => {
    expect(DAILY_TEST_BOOKS.map((b) => `${b.title} ${b.weeks.length}${b.unit}`)).toEqual([
      'THE ARA 어휘 17 20주', 'THE ARA 어휘 18 20주',
      'THE ARA 어휘 19 8주', 'THE ARA 어휘 20 4주', 'THE ARA 어휘 21 8주', 'THE ARA 어휘 22 4주', 'THE ARA 어휘 23 8주',
      '어휘 01 12주', '어휘 02 12주', '어휘 03 12주', '어휘 04 12주', '어휘 05 12주', '어휘 06 12주', '어휘 07 12주', '어휘 08 12주', '어휘 09 12주', '어휘 10 12주', '어휘 11 12주', '어휘 12 12주', '어휘 13 12주', '어휘 14 12주', '어휘 15 12주', '어휘 16 12주',
      '문학 01 8회', '문학 02 11회', '문학 03 12회', '문법 01 25회', '문법 02 39회',
    ]);
  });

  it('주소의 이름으로 책을 찾고, 모르는 이름이면 없다', () => {
    expect(findDailyTestBook('the-ara-vocab-02')?.title).toBe('THE ARA 어휘 18');
    expect(findDailyTestBook('nope')).toBeUndefined();
    expect(dailyTestHref({ slug: 'the-ara-vocab-01' })).toBe('/daily-tests/the-ara-vocab-01');
  });
});

describe('dailyTestSeriesGroups', () => {
  it('책을 하나도 빠뜨리지 않고 종류별로 묶는다', () => {
    const groups = dailyTestSeriesGroups();
    expect(groups.map((g) => `${g.series.title} ${g.books.length}`)).toEqual(['THE ARA 어휘 7', '어휘 16', '문학 3', '문법 2']);
    expect(groups.flatMap((g) => g.books)).toHaveLength(DAILY_TEST_BOOKS.length);
  });

  it('책이 없는 종류는 뺀다', () => {
    const munhak = DAILY_TEST_BOOKS.filter((b) => b.series === 'munhak');
    expect(dailyTestSeriesGroups(munhak).map((g) => g.series.id)).toEqual(['munhak']);
  });

  it('⚠️ 책 제목은 종류 이름으로 시작한다 — 메뉴에는 권 번호만 남는다', () => {
    for (const { series, books } of dailyTestSeriesGroups()) {
      for (const book of books) expect(dailyTestVolumeLabel(book, series)).toMatch(/^\d{2}$/);
    }
    expect(dailyTestVolumeLabel({ title: '한자 특강' }, { title: '어휘' })).toBe('한자 특강');
  });
});

describe('dailyTestPath', () => {
  const book = DAILY_TEST_BOOKS[0];

  it('주차는 두 자리로, 판은 r 뒤에 적는다', () => {
    expect(dailyTestPath(book, 3, 'test')).toBe('daily-tests/the-ara-vocab-01/r3/w03-test.pdf');
    expect(dailyTestPath(book, 20, 'answer')).toBe('daily-tests/the-ara-vocab-01/r3/w20-answer.pdf');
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
    expect(new Set(paths).size).toBe((20 * 2 + 32 + 12 * 16 + 8 + 11 + 12 + 25 + 39 + DAILY_TEST_BOOKS.length) * 2);
  });
});
