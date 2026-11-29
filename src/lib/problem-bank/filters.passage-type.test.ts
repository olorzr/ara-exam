import { describe, it, expect } from 'vitest';
import { EMPTY_FILTERS, filtersFromParams, filtersToQueryString, hasActiveFilters, paperExclusionsOf, toProblemQuery } from './filters';

/** '지문 없는 문항만' · '복합 지문 빼기' 필터 칸(filters.test.ts 가 300줄을 넘어 갈라 냈다) */

describe("'지문 없는 문항만' · '복합 지문 빼기' (2026-11-29, sql/119)", () => {
  it('주소에 nopsg=1 · nocomp=1 로 싣고 되읽는다 — 꺼져 있으면 싣지 않는다', () => {
    const on = { ...EMPTY_FILTERS, no_passage: true, no_composite: true };
    expect(filtersToQueryString(on)).toBe('?nopsg=1&nocomp=1');
    expect(filtersFromParams(new URLSearchParams('nopsg=1&nocomp=1'))).toEqual(on);
    expect(filtersToQueryString(EMPTY_FILTERS)).toBe('');
    expect(filtersFromParams(new URLSearchParams('nopsg=0'))).toMatchObject({ no_passage: false, no_composite: false });
  });

  it('켜졌을 때만 조회 조건이 된다', () => {
    expect(toProblemQuery({ ...EMPTY_FILTERS, no_passage: true })).toMatchObject({ no_passage: true });
    expect(toProblemQuery({ ...EMPTY_FILTERS, no_composite: true })).toMatchObject({ no_composite: true });
    const off = toProblemQuery(EMPTY_FILTERS);
    expect(off).not.toHaveProperty('no_passage');
    expect(off).not.toHaveProperty('no_composite');
  });

  it("축이 없어도 조건이다 — '조건 지우기' 를 띄운다(`solo` 와 다르다)", () => {
    expect(hasActiveFilters({ ...EMPTY_FILTERS, no_passage: true })).toBe(true);
    expect(hasActiveFilters({ ...EMPTY_FILTERS, no_composite: true })).toBe(true);
  });

  it('지문 모양 두 칸은 빼기 조건 묶음에도 실린다 — 지문 담기·상세 창·비율 담기가 받는다(코덱스 7·11R)', () => {
    expect(paperExclusionsOf({ ...EMPTY_FILTERS, no_composite: true })).toEqual({ no_composite: true });
    expect(paperExclusionsOf({ ...EMPTY_FILTERS, no_passage: true })).toEqual({ no_passage: true });
  });

  it('빈 필터는 둘 다 꺼짐이다', () => {
    expect(EMPTY_FILTERS).toMatchObject({ no_passage: false, no_composite: false });
  });
});
