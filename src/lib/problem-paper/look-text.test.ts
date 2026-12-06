import { describe, expect, it } from 'vitest';
import type { LookComposition } from './look-composition';
import {
  examNoticeLines, lookBrandLine, lookContentPages, lookContinueText, lookOrgLine, lookPageCountText, lookRangeParts,
  schoolNoticeLines,
} from './look-text';

const five: LookComposition = { total: 20, objective: 20, written: 0, kindLabel: '오지선다형', summary: '오지선다형 20문항' };
const mixed: LookComposition = { total: 20, objective: 17, written: 3, kindLabel: '선택·서답형', summary: '선택형 17 · 서답형 3' };
const written: LookComposition = { total: 5, objective: 0, written: 5, kindLabel: '서답형', summary: '서답형 5문항' };

describe('이름표', () => {
  it('교사용·답지는 판 이름을 붙이고 학생용은 붙이지 않는다', () => {
    expect(lookBrandLine('student')).toBe('아라국어논술 문제은행');
    expect(lookBrandLine('teacher')).toBe('아라국어논술 문제은행 · 교사용');
    expect(lookBrandLine('key')).toBe('아라국어논술 문제은행 · 답지');
  });

  it('학년도를 모르면 이름표만 찍는다', () => {
    expect(lookOrgLine('2026')).toBe('2026학년도 아라국어논술 문제은행');
    expect(lookOrgLine('')).toBe('아라국어논술 문제은행');
  });

  it('쪽 수 한 줄', () => {
    expect(lookPageCountText(1, 4)).toBe('4쪽 중 1쪽');
  });
});

describe('lookContinueText', () => {
  it("면 방향을 단정하지 않는다 — 홀수 쪽도 늘 '<다음 면에 계속>'(단면·중철·앞표지, 코덱스 1~3R), 마지막 쪽은 비운다", () => {
    expect(lookContinueText(1, 4)).toBe('<다음 면에 계속>');
    expect(lookContinueText(2, 4)).toBe('<다음 면에 계속>');
    expect(lookContinueText(3, 4)).toBe('<다음 면에 계속>');
    expect(lookContinueText(4, 4)).toBe('');
    expect(lookContinueText(1, 1)).toBe('');
  });
});

describe('examNoticeLines', () => {
  it('배점 줄 없이 성명·수험 번호 한 줄', () => {
    expect(examNoticeLines()).toEqual(['문제지의 해당란에 성명과 수험 번호를 쓰시오.']);
    expect(examNoticeLines(null).join(' ')).not.toContain('배점');
  });

  it('OMR 문제지는 카드 이름과 함께 답안지 안내를 싣는다', () => {
    const lines = examNoticeLines({ cardName: 'MC90A', sheets: 1, perSheet: 90 });
    expect(lines).toHaveLength(2);
    expect(lines[1]).toBe('객관식 답은 OMR 답안지(MC90A)에 표시하시오. 답이 여러 개인 문항은 해당 번호를 모두 표시하시오.');
  });

  it('답안지가 여러 장이면 장 수와 새 답안지 안내를 더한다', () => {
    const lines = examNoticeLines({ cardName: 'MC30', sheets: 3, perSheet: 30 });
    expect(lines[1]).toContain('OMR 답안지(MC30) 3장에 표시하시오.');
    expect(lines[2]).toBe('30문항마다 새 답안지의 1번 칸부터 표시하시오.');
  });
});

describe('schoolNoticeLines', () => {
  it('면 수를 알면 적고, 모르면 면 수 없이 같은 한 줄이다', () => {
    expect(schoolNoticeLines(five, 4)[0]).toBe('문제지 4면에 20개의 문항이 있는지 확인하시오.');
    expect(schoolNoticeLines(five, null)[0]).toBe('문제지에 20개의 문항이 있는지 확인하시오.');
    expect(schoolNoticeLines(five, null)).toHaveLength(schoolNoticeLines(five, 4).length);
  });

  it('구성에 따라 고르시오 · 쓰시오 · 고르거나 쓰시오', () => {
    expect(schoolNoticeLines(five, 4)[1]).toBe('이름을 쓴 뒤 답을 고르시오.');
    expect(schoolNoticeLines(written, 2)[1]).toBe('이름을 쓴 뒤 답을 쓰시오.');
    expect(schoolNoticeLines(mixed, 6)[1]).toBe('이름을 쓴 뒤 답을 고르거나 쓰시오.');
  });

  it('OMR 문제지는 둘째 줄이 답안지 안내다', () => {
    const lines = schoolNoticeLines(five, 4, { cardName: 'MC90A', sheets: 2, perSheet: 90 });
    expect(lines[1]).toContain('이름을 쓴 뒤 객관식 답은 OMR 답안지(MC90A) 2장에 표시하시오.');
    expect(lines[2]).toBe('90문항마다 새 답안지의 1번 칸부터 표시하시오.');
  });

  it('객관식이 없으면 OMR 안내를 싣지 않는다', () => {
    const lines = schoolNoticeLines(written, 2, { cardName: 'MC90A', sheets: 1, perSheet: 90 });
    expect(lines[1]).toBe('이름을 쓴 뒤 답을 쓰시오.');
  });
});

describe('lookRangeParts', () => {
  it('범위와 문항 수 — 한 문항이면 문항 수만', () => {
    expect(lookRangeParts(20)).toEqual(['1번~20번', '20문항']);
    expect(lookRangeParts(1)).toEqual(['1문항']);
  });
});

describe('lookContentPages', () => {
  it('블록이 놓인 가장 뒤 쪽까지 — 0부터 센 쪽이라 +1', () => {
    expect(lookContentPages([0, 0, 1, 2, 2])).toBe(3);
    expect(lookContentPages([0])).toBe(1);
  });

  it('어느 쪽에도 없는 블록(-1)은 세지 않는다', () => {
    expect(lookContentPages([0, -1, 1, -1])).toBe(2);
  });

  it('놓인 블록이 없으면 null — 안내는 면 수 없이 찍는다', () => {
    expect(lookContentPages([])).toBeNull();
    expect(lookContentPages([-1, -1])).toBeNull();
  });
});
