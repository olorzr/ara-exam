import { describe, expect, it } from 'vitest';
import { araTextbookColor } from './textbook-colors';

describe('araTextbookColor', () => {
  it('교과서와 학년으로 표지 색을 찾는다', () => {
    expect(araTextbookColor({ source_key: '아라교재|천재(정호웅)|중2-1-정호웅-아라교재-1-1|개념|90' })).toBe('#ADDDAA');
    expect(araTextbookColor({ source_key: '아라교재|천재(정호웅)|중3-1-정호웅-아라교재-1-1|개념|90' })).toBe('#7DC988');
  });

  it('표지가 없는 교과서 · 우리 교재가 아닌 글은 색이 없다', () => {
    expect(araTextbookColor({ source_key: '아라교재|천재(정호웅)|중1-1-정호웅-아라교재-1-1|개념|90' })).toBeUndefined();
    expect(araTextbookColor({ source_key: '평가문제집|천재(정호웅)|중2-1|묶음|1' })).toBeUndefined();
    expect(araTextbookColor({ source_key: null })).toBeUndefined();
  });
});
