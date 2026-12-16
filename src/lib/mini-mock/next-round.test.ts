import { describe, expect, it } from 'vitest';
import { MINI_MOCK_LAST_YEAR, MINI_MOCK_MAX_ROUND, academicYearOf, suggestNextRound } from './next-round';

describe('suggestNextRound — [이번 회차 뽑기] 처음 값', () => {
  const today = '2027-03-10';

  it('아무것도 없으면 학원연도 1회', () => {
    expect(suggestNextRound([], today)).toEqual({ year: 2027, round: 1 });
    expect(suggestNextRound([], '2026-12-15')).toEqual({ year: 2027, round: 1 });
  });

  it('가장 최근 학원연도의 다음 회차', () => {
    expect(suggestNextRound([{ year: 2027, round: 1 }, { year: 2027, round: 4 }], today)).toEqual({ year: 2027, round: 5 });
  });

  it('마지막 회차까지 찼으면 그해의 빈 회차 — 상한(60)을 넘기지 않는다', () => {
    const sets = [{ year: 2027, round: 1 }, { year: 2027, round: MINI_MOCK_MAX_ROUND }];
    expect(suggestNextRound(sets, today)).toEqual({ year: 2027, round: 2 });
  });

  it('그해 회차가 다 차면 다음 해 1회', () => {
    const sets = Array.from({ length: MINI_MOCK_MAX_ROUND }, (_, i) => ({ year: 2027, round: i + 1 }));
    expect(suggestNextRound(sets, today)).toEqual({ year: 2028, round: 1 });
  });

  it('받는 마지막 해(2099)가 다 차면 다음 해가 아니라 없음 — 화면·API·SQL 이 2100 을 거절한다', () => {
    const full = Array.from({ length: MINI_MOCK_MAX_ROUND }, (_, i) => ({ year: MINI_MOCK_LAST_YEAR, round: i + 1 }));
    expect(suggestNextRound(full, today)).toBeNull();
    expect(suggestNextRound([{ year: MINI_MOCK_LAST_YEAR, round: 3 }], today)).toEqual({ year: MINI_MOCK_LAST_YEAR, round: 4 });
    expect(suggestNextRound([], '2100-03-10')).toBeNull();
  });
});

describe('academicYearOf — 수요일 주 기준 학원연도(학원 시스템 academyYearForWeek 와 같다)', () => {
  it('1월 1일이 든 주의 수요일부터 새 학원연도', () => {
    // 2027-01-01 은 금요일 → 그 주는 2026-12-30(수)부터
    expect(academicYearOf('2026-12-29')).toBe(2026);
    expect(academicYearOf('2026-12-30')).toBe(2027);
    expect(academicYearOf('2027-01-05')).toBe(2027);
  });

  it('12월이라고 다 다음 해가 아니다', () => {
    expect(academicYearOf('2026-12-01')).toBe(2026);
    expect(academicYearOf('2026-12-15')).toBe(2026);
  });

  it('1월 1일이 수요일이면 그날부터', () => {
    // 2031-01-01 은 수요일
    expect(academicYearOf('2030-12-31')).toBe(2030);
    expect(academicYearOf('2031-01-01')).toBe(2031);
  });

  it('형식이 아니면 던진다', () => {
    expect(() => academicYearOf('2026/12/01')).toThrow();
  });
});
