import { describe, expect, it } from 'vitest';
import { lostMarks } from './lost-marks';

describe('lostMarks', () => {
  it('표시가 걸린 글자가 줄었으면 이름을 낸다', () => {
    expect(lostMarks('<p><span style="background-color: red">가</span></p>', '<p>가</p>')).toEqual(['배경색']);
    expect(lostMarks('<p><u>가 나</u><code>다</code></p>', '<p><u>가</u></p>')).toEqual(['밑줄', '네모']);
  });

  it('글 없는 칸의 테두리색·배경색과 정렬도 센다', () => {
    const cell = (style: string) => `<table><tbody><tr><td${style}><p></p></td></tr></tbody></table>`;
    expect(lostMarks(cell(' style="border-top-color: red; background-color: blue"'), cell(''))).toEqual(['칸 테두리색', '배경색']);
    expect(lostMarks('<p style="text-align: center">가</p>', '<p>가</p>')).toEqual(['정렬']);
  });

  it('나뉘거나 늘어난 것은 줄어든 것이 아니다', () => {
    expect(lostMarks('<u>가나</u>', '<u>가</u><br><u>나다</u>')).toEqual([]);
    expect(lostMarks('<p>가</p>', '<p><u>가</u></p>')).toEqual([]);
  });
});
