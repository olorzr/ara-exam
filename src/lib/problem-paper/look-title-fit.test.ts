import { describe, expect, it } from 'vitest';
import { fitLookTitle, lookTitleWidthPx } from './look-title-fit';

describe('lookTitleWidthPx', () => {
  it('자간은 글자마다 붙는다', () => {
    expect(lookTitleWidthPx('가나다', 10, 0)).toBeCloseTo(31.8, 5);
    expect(lookTitleWidthPx('가나다', 10, 4)).toBeCloseTo(43.8, 5);
    expect(lookTitleWidthPx('  가나다  ', 10, 4)).toBeCloseTo(43.8, 5);
  });
});

describe('fitLookTitle — 수능형', () => {
  it('시안의 짧은 제목은 가장 큰 단계 그대로이고 귀퉁이 상자와 겹치지 않는다', () => {
    expect(fitLookTitle('exam', '소리의 길이')).toEqual({ fontPx: 48, letterSpacingPx: 12, wide: false });
  });

  it('긴 제목일수록 단계가 내려간다', () => {
    const short = fitLookTitle('exam', '음운의 변동 1주차');
    const long = fitLookTitle('exam', '2026 중3 1학기 기말 대비 음운의 변동 종합 문제지');
    expect(short.fontPx).toBeGreaterThan(long.fontPx);
    expect(long.fontPx).toBeGreaterThanOrEqual(20);
  });

  it('귀퉁이 상자와 겹칠 폭이면 제목을 내리라고 알린다', () => {
    expect(fitLookTitle('exam', '음운의 변동 1주차 문제지').wide).toBe(true);
  });

  it('어느 단계에도 안 들어가면 가장 작은 단계다 — 줄은 CSS 가 바꾼다', () => {
    const fit = fitLookTitle('exam', '가'.repeat(60));
    expect(fit).toEqual({ fontPx: 20, letterSpacingPx: 1, wide: true });
  });

  it('고른 단계는 들어가는 폭 안이다(가장 작은 단계 제외)', () => {
    for (const title of ['품사', '형태소와 단어', '2026 중2 문법 종합', '동백꽃·봄봄 비교 감상 문제지']) {
      const fit = fitLookTitle('exam', title);
      expect(lookTitleWidthPx(title, fit.fontPx, fit.letterSpacingPx)).toBeLessThanOrEqual(640);
    }
  });
});

describe('fitLookTitle — 내신형', () => {
  it('시안의 짧은 제목은 19px · 자간 3px', () => {
    expect(fitLookTitle('school', '소리의 길이')).toEqual({ fontPx: 19, letterSpacingPx: 3, wide: false });
  });

  it('칸에 안 들어가면 단계가 내려가고, 끝까지 안 들어가면 줄을 바꾼다', () => {
    expect(fitLookTitle('school', '음운의 변동 1주차 문제지').fontPx).toBeLessThan(19);
    expect(fitLookTitle('school', '2026 중3 1학기 기말 대비 음운의 변동 종합 문제지')).toEqual({
      fontPx: 13, letterSpacingPx: 0, wide: true,
    });
  });
});
