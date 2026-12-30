import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { PaperItemSnapshot } from '@/types/problem-bank';
import { QuestionSource } from './PaperPrintParts';

const snapshot = {
  number: 24, source: { source_type: '모의고사', title: '', school_name: '', year: '2024', grade: '고1', exam_type: '6월', publisher: '교육청' },
} as unknown as PaperItemSnapshot;
const text = (s: PaperItemSnapshot, showAnswers = false) =>
  render(<QuestionSource snapshot={s} settings={{ showSource: false }} showAnswers={showAnswers} />).container.textContent ?? '';

describe('QuestionSource 의 origin_label', () => {
  it('오답 모음집 학생 책에는 원래 출처 대신 회차·번호가 찍힌다', () => {
    expect(text({ ...snapshot, origin_label: '1회 3번' })).toBe('1회 3번');
  });
  it('없으면 예전 그대로 — 출처를 숨기면 비고, 교사용은 출처를 찍는다', () => {
    expect(text(snapshot)).toBe('');
    expect(text({ ...snapshot, origin_label: '1회 3번' }, true)).toContain('2024');
  });
});
