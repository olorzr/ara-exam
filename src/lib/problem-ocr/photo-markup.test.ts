import { describe, expect, it } from 'vitest';
import { sanitizeInlineHTML, sanitizeProblemHTML } from '@/lib/sanitize-problem';
import { markupLost, photoEquivalentTags, preparedLost, sameMarkup } from './photo-markup';

const lostProblem = (raw: string) => markupLost(photoEquivalentTags(raw), sanitizeProblemHTML(photoEquivalentTags(raw)));
const lostInline = (raw: string) => markupLost(photoEquivalentTags(raw), sanitizeInlineHTML(photoEquivalentTags(raw)));

describe('photo-markup — 코덱스 21R', () => {
  it('같은 뜻의 허용 태그로 바꾼다', () => {
    expect(photoEquivalentTags('<b>가</b><I>나</I><del>다</del><strike>라</strike><br><blockquote>마</blockquote>'))
      .toBe('<strong>가</strong><em>나</em><s>다</s><s>라</s><br><blockquote>마</blockquote>');
  });

  it('정화가 첨자를 지우면 잃은 것이고, 허용 표기는 그대로다', () => {
    const sup = '<p>x<sup>2</sup></p>';
    expect(markupLost(sup, sanitizeProblemHTML(sup))).toBe(true);
    const kept = '<p><strong>가</strong> <u>나</u> &amp; <em>다</em><br>라</p><table><tr><th>가</th><td colspan="2">나</td></tr></table>';
    expect(markupLost(kept, sanitizeProblemHTML(kept))).toBe(false);
    expect(markupLost('<table><tr><td>가</td></tr></table>', sanitizeInlineHTML('<table><tr><td>가</td></tr></table>'))).toBe(true);
  });
});

describe('photo-markup — 정화가 지운 요소·속성은 모두 잃은 것(코덱스 26R)', () => {
  it('선지 안의 번호 목록, 빨간 글자, 지워지는 요소·속성은 막힌다', () => {
    expect(lostInline('<ol><li>갑</li><li>을</li></ol>')).toBe(true);
    expect(lostProblem('<p>다음 중 <span style="color: red">빨간</span> 낱말은?</p>')).toBe(true);
    expect(lostInline('<span style="color:red">갑</span>')).toBe(true);
    expect(lostProblem('<p class="x">가</p>')).toBe(true);
    expect(lostProblem('<p><font>가</font><div>나</div></p>')).toBe(true);
    expect(lostProblem('<p>가<sub>2</sub></p>')).toBe(true);
  });

  it('보통의 읽기는 막지 않는다 — 같은 뜻 태그·tbody 끼우기·속성 차례·글자 참조·대문자 태그·닫는 빗금', () => {
    expect(lostProblem('<p><b>가</b> <i>나</i> <del>다</del></p>')).toBe(false);
    expect(lostProblem('<TABLE><TR><TD ROWSPAN="2" style="text-align: center;background-color:#eee">가</TD></TR></TABLE>')).toBe(false);
    expect(lostProblem('<p>먼 길을<br/>홀로 갔다 &middot; 3 &lt; 5 &#x2460;</p>')).toBe(false);
    expect(lostProblem('<blockquote data-box="보기"><p>가</p></blockquote><figure data-figure="1"></figure><p></p>')).toBe(false);
    expect(lostProblem('<ol><li>갑</li><li>을</li></ol><ul><li>병</li></ul><hr>')).toBe(false);
    expect(lostInline('<u>갑</u> <strong>을</strong> <code>병</code>')).toBe(false);
    expect(lostProblem('<p>a < b</p>')).toBe(false);
  });

  it('sameMarkup 은 글자·요소·속성이 다르면 거짓', () => {
    expect(sameMarkup('<p>가</p>', '<p>가</p>')).toBe(true);
    expect(sameMarkup('<p>가</p>', '<p style="text-align:center">가</p>')).toBe(false);
    expect(sameMarkup('<p>가</p>', '<p>나</p>')).toBe(false);
  });
});

describe('photo-markup — style 선언 전체 · span 겹(코덱스 27R)', () => {
  it('정화가 !important 앞 선언만 지워 흰 칸이 되면 잃은 것이다', () => {
    const raw = '<table><tr><td style="background-color: red !important; background-color: white">가</td></tr></table>';
    expect(lostProblem(raw)).toBe(true);
    expect(lostProblem('<p style="text-align: center !important">가</p>')).toBe(true);
  });

  it('span 안팎이 뒤바뀐 두 칸은 같은 모양이 아니다', () => {
    const a = '<span style="color: red"><span style="color: blue">가</span></span>';
    const b = '<span style="color: blue"><span style="color: red">가</span></span>';
    expect(sameMarkup(a, b)).toBe(false);
    expect(sameMarkup(a, a)).toBe(true);
  });

  it('보통의 읽기는 그대로 통과 — 선언 하나·여럿, 꾸밈 겹', () => {
    expect(lostProblem('<table><tr><td style="text-align: center; background-color: #eee">가</td></tr></table>')).toBe(false);
    expect(lostProblem('<p><strong><u>가</u></strong> 나</p>')).toBe(false);
  });
});

describe('photo-markup — 다듬기가 지운 속성(코덱스 29R)', () => {
  it('다듬기가 블록의 속성을 지우면 잃은 것이다', () => {
    expect(preparedLost('<p style="background-color:yellow">&nbsp;</p>', '<p></p>')).toBe(true);
    expect(preparedLost('<table><tr><td style="text-align:center">가</td></tr></table>', '<table><tr><td>가</td></tr></table>')).toBe(true);
  });

  it('보통 경우 — 속성 없는 빈 문단 맞추기·상자 말머리 다듬기·배점 글자 지우기는 잃음이 아니다', () => {
    expect(preparedLost('<p><br></p><p> </p>', '<p></p><p></p>')).toBe(false);
    expect(preparedLost('<blockquote data-box="〈보기〉">가</blockquote>', '<blockquote data-box="보기">가</blockquote>')).toBe(false);
    expect(preparedLost('<p>알맞은 것은? <strong>[3점]</strong></p>', '<p>알맞은 것은? <strong></strong></p>')).toBe(false);
  });
});
