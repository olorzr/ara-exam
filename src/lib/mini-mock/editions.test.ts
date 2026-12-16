import { describe, expect, it } from 'vitest';
import {
  MINI_MOCK_GRADES, editionQuestionCount, isMiniMockGrade, isMiniMockSlot, miniMockPaperTitle, miniMockRoundLabel,
} from './editions';

describe('미니 모의고사 학년판', () => {
  it('문항 수 — 중3 12 · 중2 10 · 중1 10 (원장 결정)', () => {
    expect(MINI_MOCK_GRADES.map(editionQuestionCount)).toEqual([10, 10, 12]);
  });

  it('회차 표기는 학원 시스템 코드와 같은 두 자리 꼴', () => {
    expect(miniMockRoundLabel(2027, 3)).toBe('27-03회');
    expect(miniMockRoundLabel(2030, 41)).toBe('30-41회');
    expect(miniMockPaperTitle(2027, 1, '중3')).toBe('미니 모의고사 27-01회 · 중3');
  });

  it('이름 검사', () => {
    expect(isMiniMockSlot('독서2')).toBe(true);
    expect(isMiniMockSlot('언어')).toBe(false);
    expect(isMiniMockGrade('중2')).toBe(true);
    expect(isMiniMockGrade('고1')).toBe(false);
  });
});

describe('miniMockPrintDefaults', () => {
  it('확정 함수가 붙인 제목 꼴이면 수능형 + 묻는 작품만, 아니면 null(코덱스 r36)', async () => {
    const { miniMockPrintDefaults } = await import('./editions');
    expect(miniMockPrintDefaults(true)).toEqual({ design: 'exam', trim: true });
    expect(miniMockPrintDefaults(false)).toBeNull();
    expect(miniMockPrintDefaults(null)).toBeNull();
    expect(miniMockPrintDefaults(undefined)).toBeNull();
  });
});

describe('miniMockPaperHref', () => {
  it('확정 화면 링크가 수능형 · 묻는 작품만을 주소로 싣는다(코덱스 r55)', async () => {
    const { miniMockPaperHref } = await import('./editions');
    const { designFromSearch, trimFromSearch } = await import('@/lib/problem-paper/print-layout-pref');
    const href = miniMockPaperHref('p-1');
    const search = href.slice(href.indexOf('?'));
    expect(href.startsWith('/problems/papers/p-1?')).toBe(true);
    expect([designFromSearch(search), trimFromSearch(search)]).toEqual(['exam', true]);
  });
});
