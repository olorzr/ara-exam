import { describe, expect, it } from 'vitest';
import { inEssaySection, problemSlotKey, problemSlotLabel, slotKeyOf } from './problem-slot';

describe('problem-slot', () => {
  it('서술형은 구역 이름을 붙이고 나머지는 번호만', () => {
    expect(problemSlotKey('서술형', 1, undefined)).toBe('서술형 1');
    expect(problemSlotKey('객관식', 1, undefined)).toBe('1');
    expect(problemSlotKey('주관식', 12, undefined)).toBe('12');
  });
  it('구역 표시로 만든 열쇠도 같다', () => {
    expect(slotKeyOf(true, 3)).toBe(problemSlotKey('서술형', 3, undefined));
    expect(slotKeyOf(false, 3)).toBe(problemSlotKey('객관식', 3, undefined));
  });
  it('이름에 번을 붙인다', () => {
    expect(problemSlotLabel('서술형', 2, undefined)).toBe('서술형 2번');
    expect(problemSlotLabel('객관식', 2, undefined)).toBe('2번');
  });
  it('인쇄된 서답형 구역의 단답형은 유형과 상관없이 서술형 구역 자리다(코덱스 12R)', () => {
    expect(problemSlotKey('주관식', 1, true)).toBe('서술형 1');
    expect(problemSlotKey('주관식', 1, false)).toBe('1');
    expect(problemSlotKey('서술형', 1, false)).toBe('서술형 1');
    expect(inEssaySection('주관식', undefined)).toBe(false);
    expect(problemSlotLabel('주관식', 1, true)).toBe('서술형 1번');
  });
});
