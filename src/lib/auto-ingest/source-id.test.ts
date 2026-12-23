import { describe, expect, it, vi } from 'vitest';
import type { ExamSchemaClient } from '@/lib/supabase';
import {
  decideTextbook, examSourceId, examSourceKey, isCurriculum2022, isHighSchool, loadBankTextbooks, uuidv5,
} from './source-id';
import { SAMPLE_IDENTITY } from './test-fixtures';

describe('출처 id', () => {
  it('uuidv5 는 표준 값과 같다(URL 이름공간, python uuid.uuid5 로 확인)', () => {
    expect(uuidv5('http://python.org/')).toBe('4c565f0d-3f5a-5890-b41b-20cf47701c5e');
  });

  it('이름은 적재기 spec.key 와 같은 꼴 — 고등만 과목 꼬리', () => {
    expect(examSourceKey({ schoolName: '대원국제중학교', year: 2024, grade: '중3', semester: 2, examType: '기말' }, '국어'))
      .toBe('대원국제중학교|2024|중3|2학기|기말');
    expect(examSourceKey({ schoolName: '현대고등학교', year: 2025, grade: '고1', semester: 1, examType: '기말' }, '공통국어1'))
      .toBe('현대고등학교|2025|고1|1학기|기말|공통국어1');
  });

  it('출처 id 는 이름의 uuidv5', () => {
    expect(examSourceId(SAMPLE_IDENTITY, null)).toBe(uuidv5('검증중학교|2025|중2|1학기|중간'));
    expect(examSourceId(SAMPLE_IDENTITY, null)).toMatch(/^[0-9a-f-]{36}$/);
    expect(isHighSchool('고2')).toBe(true);
  });
});

describe('교과서', () => {
  it('2022 개정 판정 — 학년도 − 학년 ≥ 2024', () => {
    expect(isCurriculum2022(2025, '중1')).toBe(true);
    expect(isCurriculum2022(2025, '중2')).toBe(false);
    expect(isCurriculum2022(2026, '중2')).toBe(true);
    expect(isCurriculum2022(2027, '고1')).toBe(true);
    expect(isCurriculum2022(2025, '고3')).toBe(false);
  });

  it('은행 교과서가 한 가지일 때만 따른다', () => {
    expect(decideTextbook(['천재(노미숙)', '천재(노미숙)', ''], 2026, '중2')).toBe('천재(노미숙)');
    expect(decideTextbook(['천재(노미숙)', '해냄'], 2026, '중2')).toBeNull();
    expect(decideTextbook([], 2026, '중2')).toBeNull();
  });

  it('2015 개정이면 은행에 있어도 비운다', () => {
    expect(decideTextbook(['천재(노미숙)'], 2024, '중3')).toBeNull();
  });

  it('은행 조회 — 같은 학교·학년도·학년 내신기출, 오류면 빈 목록', async () => {
    const eq = vi.fn();
    const chain = { select: () => chain, eq: (...a: unknown[]) => { eq(...a); return chain; }, limit: async () => ({ data: [{ textbook: '해냄' }, { textbook: null }], error: null }) };
    const admin = { from: () => chain } as unknown as ExamSchemaClient;
    await expect(loadBankTextbooks(admin, SAMPLE_IDENTITY)).resolves.toEqual(['해냄', '']);
    expect(eq).toHaveBeenCalledWith('year', '2025');
    const bad = { select: () => bad, eq: () => bad, limit: async () => ({ data: null, error: { message: 'x' } }) };
    await expect(loadBankTextbooks({ from: () => bad } as unknown as ExamSchemaClient, SAMPLE_IDENTITY)).resolves.toEqual([]);
  });
});
