import { describe, expect, it } from 'vitest';
import { isYetHangulPassage } from './passage-font';

/** ᄒᆞᆫ — 첫가끝 자모로 적은 옛한글 한 음절 */
const YET = 'ᄒᆞᆫ';

describe('isYetHangulPassage — 편집기도 정화한 글로 판정한다(코덱스 10R)', () => {
  it('작품이 있으면 통째로 명조, 빈 작품명은 없는 것으로 본다', () => {
    expect(isYetHangulPassage(`<p>${YET} 현대 국어 풀이</p>`, ['동동'])).toBe(true);
    expect(isYetHangulPassage(`<p>${YET} 가나 다라 마바 사아 자차 카타</p>`, ['', '  '])).toBe(false);
  });

  it('정화기가 지우는 글자는 세지 않는다', () => {
    expect(isYetHangulPassage(`<p>현대 국어</p><svg><text>${YET}</text></svg>`, ['작품'])).toBe(false);
    expect(isYetHangulPassage(`<p>현대 국어</p><script>${YET}</script>`, ['작품'])).toBe(false);
  });

  it('정화기가 지우는 요소 때문에 날값에서 현대 글자로 읽혀도 정화한 글로 본다(코덱스 12R)', () => {
    expect(isYetHangulPassage('<p>\u1100<svg><text>\u1161</text></svg> 현대 국어</p>', ['작품'])).toBe(true);
  });

  it('인쇄처럼 맨 위 날글자를 문단으로 감싼 뒤 센다 — <u>옛</u>은 은 한 낱말(코덱스 16R)', () => {
    expect(isYetHangulPassage(`<u>${YET}</u>은 중세 국어에서 쓰인 어미의 예다.`, [])).toBe(true);
  });

  it('옛 글자가 없으면 아니다', () => {
    expect(isYetHangulPassage('<p>현대 국어</p>', ['작품'])).toBe(false);
  });
});
