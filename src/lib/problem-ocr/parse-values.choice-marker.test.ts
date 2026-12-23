import { describe, expect, it } from 'vitest';
import { stripChoiceMarker } from './parse-values';

describe('stripChoiceMarker', () => {
  it('사진 경로는 아무것도 걷지 않는다(코덱스 18R)', () => {
    expect(stripChoiceMarker('(1) + (2)', true)).toBe('(1) + (2)');
    expect(stripChoiceMarker('②와 ③', true)).toBe('②와 ③');
    expect(stripChoiceMarker('1.5초', true)).toBe('1.5초');
    expect(stripChoiceMarker('① 가', true)).toBe('① 가');
  });

  it('PDF 경로는 예전 규칙 그대로', () => {
    expect(stripChoiceMarker('1.5초', false)).toBe('5초');
    expect(stripChoiceMarker('② 가', false)).toBe('가');
  });
});
