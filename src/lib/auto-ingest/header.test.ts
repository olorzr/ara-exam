import { describe, expect, it } from 'vitest';
import { compareHeader, draftSubject, headerCall, parseHeader, schoolStem, type HeaderReading } from './header';
import { SAMPLE_IDENTITY } from './test-fixtures';

const read = (over: Partial<HeaderReading> = {}): HeaderReading => ({
  school: '검증중학교', year: 2025, gradeNumber: 2, semester: 1, exam: '중간', subject: '국어', ...over,
});

describe('parseHeader', () => {
  it('모양이 맞으면 읽고 이상한 값은 null', () => {
    const raw = JSON.stringify({ school: ' 검증중 ', year: 2025, grade_number: 2, semester: 3, exam: '1차', subject: '' });
    expect(parseHeader(raw)).toEqual({ school: '검증중', year: 2025, gradeNumber: 2, semester: null, exam: null, subject: null });
    expect(parseHeader('x')).toBeNull();
    expect(parseHeader('[]')).toBeNull();
  });
});

describe('compareHeader', () => {
  it('같으면 mismatch 없음', () => {
    expect(compareHeader(read(), SAMPLE_IDENTITY)).toEqual({ mismatch: false, differs: [], schoolDiffers: false });
  });

  it('학년도·학년·학기·시험이 다르면 mismatch', () => {
    expect(compareHeader(read({ year: 2024, exam: '기말' }), SAMPLE_IDENTITY)).toMatchObject({ mismatch: true, differs: ['year', 'exam'] });
    expect(compareHeader(read({ gradeNumber: 3 }), SAMPLE_IDENTITY).differs).toEqual(['grade']);
  });

  it('안 보이는 칸은 다름이 아니다', () => {
    expect(compareHeader(read({ year: null, gradeNumber: null, semester: null, exam: null, school: null }), SAMPLE_IDENTITY).mismatch).toBe(false);
  });

  it('학교 이름 차이는 경고만 — 줄임 표기는 같게 본다', () => {
    expect(compareHeader(read({ school: '검증중' }), SAMPLE_IDENTITY).schoolDiffers).toBe(false);
    expect(compareHeader(read({ school: '다른중학교' }), SAMPLE_IDENTITY)).toMatchObject({ mismatch: false, schoolDiffers: true });
    expect(schoolStem('검증 중학교')).toBe('검증중');
  });
});

describe('draftSubject', () => {
  it('분석의 과목이 먼저, 없으면 고등만 머리글 과목', () => {
    expect(draftSubject('문학', '고2', read())).toBe('문학');
    expect(draftSubject(null, '고1', read({ subject: '공통국어1' }))).toBe('공통국어1');
    expect(draftSubject(null, '중2', read())).toBeNull();
    expect(draftSubject(null, '고1', null)).toBeNull();
  });

  it('호출 내용은 1쪽 한 장', () => {
    expect(headerCall('data:x')).toMatchObject({ images: ['data:x'], schemaName: 'exam_photo_header' });
  });
});
