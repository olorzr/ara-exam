import { describe, expect, it } from 'vitest';
import { DAILY_TEST_BOOKS } from './catalog';
import { dailyTestPickLabel } from './pick';

describe('고른 테스트지 이름', () => {
  const [book] = DAILY_TEST_BOOKS;

  it('주차와 주제, 전체를 읽을 수 있게 적는다', () => {
    expect(dailyTestPickLabel(book, { part: 3, kind: 'test' })).toBe('3주 테스트지 · 모양과 촉감');
    expect(dailyTestPickLabel(book, { part: 'all', kind: 'answer' })).toBe('전체 정답 · 20주');
  });

  it('단원마다 보는 책은 회로 적는다', () => {
    const munhak = DAILY_TEST_BOOKS.find((b) => b.slug === 'munhak-03')!;
    expect(dailyTestPickLabel(munhak, { part: 1, kind: 'test' })).toMatch(/^1회 테스트지 · /);
    expect(dailyTestPickLabel(munhak, { part: 'all', kind: 'answer' })).toBe('전체 정답 · 12회');
  });
});
