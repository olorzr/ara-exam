import { describe, expect, it } from 'vitest';
import { containsReading, identicalReading, toReading } from './reading-marks';

describe('reading-marks', () => {
  it('글자는 띄어쓰기를 한 칸으로 남기고 문단 시작·줄바꿈은 경계 글자로, 꾸밈은 종류^겹@자리로 남긴다', () => {
    expect(toReading('<p>가 나</p>\n<p>다&nbsp;라</p>')).toEqual({ text: '\u0007가 나\u0007다 라', marks: ['p^0@1-4', 'p^0@5-8'] });
    expect(toReading('<p>먼 길을<br>홀로 갔다</p>').text).toBe('\u0007먼 길을\u0006홀로 갔다');
    expect(toReading('<u>ㄱ</u>의 <strong>뜻</strong>').marks).toEqual(['b^0@3-4', 'u^0@0-1']);
    expect(toReading('<b>가</b><em>나</em><sup>2</sup>').marks).toEqual(['b^0@0-1', 'i^0@1-2', 'sup^0@2-3']);
    expect(toReading('<span style="color: red">가</span><span>나</span>').marks).toEqual(['span[style=color:red]^0@0-1']);
    expect(toReading('<blockquote data-box="보기">가</blockquote>').marks).toEqual(['blockquote[data-box=보기]^0@0-1']);
    expect(toReading('<u>안 닫힘').marks).toEqual(['u^0@0-4']);
  });

  it('품기 — 글자가 들어 있고 그 자리의 꾸밈이 모두 있어야 한다', () => {
    const big = toReading('<p>앞 <u>ㄱ</u>의 뜻</p>');
    expect(containsReading(big, toReading('<u>ㄱ</u>의'))).toBe(true);
    expect(containsReading(big, toReading('ㄱ의 뜻'))).toBe(true);
    expect(containsReading(toReading('ㄱ의 뜻'), toReading('<u>ㄱ</u>의'))).toBe(false);
    expect(containsReading(big, toReading('<u>ㄱ의</u>'))).toBe(false);
    expect(containsReading(big, toReading(''))).toBe(true);
    // 같은 글자가 두 번 나오면 꾸밈이 맞는 자리를 찾는다
    expect(containsReading(toReading('가나 <u>가나</u>'), toReading('<u>가나</u>'))).toBe(true);
  });

  it('표의 줄·칸 경계는 글자로 들어가 문단으로 읽은 표와 같지 않다(코덱스 18R)', () => {
    const table = toReading('<table><tr><th>시간</th><th>거리</th></tr><tr><td>1</td><td>10</td></tr><tr><td>2</td><td>20</td></tr></table>');
    const flat = toReading('<p>시간 거리 1 10 2 20</p>');
    expect(containsReading(table, flat)).toBe(false);
    expect(containsReading(flat, table)).toBe(false);
    // 앞 줄들만 읽은 표(쪽 끝에서 잘림)는 표가 닫힌 자리가 달라 막힌다(코덱스 26R — 느슨한 것은 맨 바깥 문단뿐)
    expect(containsReading(table, toReading('<table><tr><th>시간</th><th>거리</th></tr><tr><td>1</td><td>10</td></tr></table>'))).toBe(false);
    expect(containsReading(table, table)).toBe(true);
  });

  it('머리 칸(th)·합친 칸(rowspan·colspan)도 표 모양에 든다(코덱스 19R)', () => {
    const flat = toReading('<table><tr><td>시간</td><td>거리</td></tr></table>');
    expect(containsReading(flat, toReading('<table><tr><td rowspan="2">시간</td><td>거리</td></tr></table>'))).toBe(false);
    expect(containsReading(flat, toReading('<table><tr><td colspan=2>시간</td><td>거리</td></tr></table>'))).toBe(false);
    expect(containsReading(flat, toReading('<table><tr><th>시간</th><td>거리</td></tr></table>'))).toBe(false);
    expect(containsReading(flat, toReading('<table><tr><td rowspan="1">시간</td><td>거리</td></tr></table>'))).toBe(true);
  });

  it('줄바꿈을 잃은 읽기는 품지 못하고, 들어갈 쪽 맨 앞 문단 시작은 견주지 않는다(코덱스 20R)', () => {
    const two = toReading('<p>먼 길을<br>홀로 갔다</p>');
    const one = toReading('<p>먼 길을 홀로 갔다</p>');
    expect(containsReading(one, two)).toBe(false);
    expect(containsReading(two, one)).toBe(false);
    expect(containsReading(two, toReading('<p>먼 길을<br>홀로 갔다</p>'))).toBe(true);
    expect(containsReading(toReading('<p>앞 글 이어지는 글</p>'), toReading('<p>이어지는 글</p>'))).toBe(true);
    expect(containsReading(toReading('<p>앞 글</p><p>이어지는 글</p>'), toReading('<p>앞 글 이어지는 글</p>'))).toBe(false);
  });

  it('자리까지 똑같은가 — 앞에 같은 글이 한 번 더 있어도 맞지 않다', () => {
    const r = toReading('<p>후렴</p><p>가</p>');
    expect(identicalReading(r, toReading('<p>후렴</p><p>가</p>'))).toBe(true);
    expect(identicalReading(r, toReading('<p>후렴</p><p>가</p><p>후렴</p>'))).toBe(false);
    expect(identicalReading(toReading('<u>가</u>'), toReading('가'))).toBe(false);
  });

  it('그림 자리표시자도 그 자리에 넣고, 이름을 주면 어느 그림인지까지(코덱스 21R)', () => {
    expect(toReading('<p>가</p><figure data-figure="1"></figure>').text).toBe('\u0007가\u0008');
    const id = (n: number) => String(n);
    expect(toReading('<p>가</p><figure data-figure="2"></figure>', id).text).toBe('\u0007가\u00082');
    const a = toReading('<p>자료 A</p><figure data-figure="1"></figure><p>자료 B</p>');
    expect(containsReading(a, toReading('<p>자료 A</p><p>자료 B</p><figure data-figure="1"></figure>'))).toBe(false);
  });
});

describe('reading-marks — 정화가 남긴 요소·속성은 모두 견준다(코덱스 25R)', () => {
  const cell = (style: string) => toReading(`<p>색칠한 칸은?</p><table><tr><td${style}>가</td><td>나</td></tr></table>`);

  it('칸 바탕색이 다르면 서로 품지 못한다 — 속성 차례·띄어쓰기·대소문자만 다르면 같다', () => {
    const shaded = cell(' style="background-color: #EEE; text-align: center"');
    expect(containsReading(cell(''), shaded)).toBe(false);
    expect(containsReading(shaded, cell(' style="background-color: #fff"'))).toBe(false);
    expect(identicalReading(shaded, cell(' style="background-color:#eee;text-align:center"'))).toBe(true);
    expect(identicalReading(cell(' align="center" style="color:red"'), cell(' style="color:red" align="center"'))).toBe(true);
    expect(identicalReading(cell(' colspan="1"'), cell(''))).toBe(true);
  });

  it('번호 목록과 점 목록, 항목 경계가 다르면 서로 품지 못한다 — 같은 목록은 같다', () => {
    const ol = toReading('<ol><li>가</li><li>나</li></ol>');
    expect(containsReading(toReading('<ul><li>가</li><li>나</li></ul>'), ol)).toBe(false);
    expect(containsReading(toReading('<ol><li>가나</li></ol>'), ol)).toBe(false);
    expect(identicalReading(ol, toReading('<ol>\n  <li>가</li>\n  <li>나</li>\n</ol>'))).toBe(true);
  });

  it('같은 뜻 태그(b·strong, i·em)와 속성 없는 span 은 같게 본다', () => {
    expect(identicalReading(toReading('<b>가</b><i>나</i>'), toReading('<strong>가</strong><em>나</em>'))).toBe(true);
    expect(identicalReading(toReading('<span>가</span>'), toReading('가'))).toBe(true);
    expect(identicalReading(toReading('<p style="text-align:center">가</p>'), toReading('<p>가</p>'))).toBe(false);
  });

  it('이어지는 조각 맨 앞 문단은 속성이 없을 때만 견주지 않는다', () => {
    expect(containsReading(toReading('<p>앞 글 이어지는 글</p>'), toReading('<p>이어지는 글</p>'))).toBe(true);
    expect(containsReading(toReading('<p>앞 글 이어지는 글</p>'), toReading('<p style="text-align:center">이어지는 글</p>'))).toBe(false);
  });
});

describe('reading-marks — 블록은 구간·깊이, style 은 마지막 선언(코덱스 26R)', () => {
  it('표 칸 안의 글과 표 뒤의 글은 서로 품지 못한다', () => {
    const inCell = toReading('<table><tr><td>가나</td></tr></table>');
    const after = toReading('<table><tr><td>가</td></tr></table>나');
    expect(inCell.text).toBe(after.text);
    expect(containsReading(after, inCell)).toBe(false);
    expect(containsReading(inCell, after)).toBe(false);
  });

  it('목록 둘과 겹친 목록은 서로 품지 못한다 — 같은 목록은 품는다', () => {
    const two = toReading('<ol><li>가</li></ol><ol><li>나</li></ol>');
    const nested = toReading('<ol><li>가<ol><li>나</li></ol></li></ol>');
    expect(containsReading(two, nested)).toBe(false);
    expect(containsReading(nested, two)).toBe(false);
    expect(containsReading(nested, toReading('<ol><li>가<ol><li>나</li></ol></li></ol>'))).toBe(true);
    expect(toReading('<ol><li>가</li></ol>').marks).toEqual(['li^1@0-1', 'ol^0@0-1']);
  });

  it('이어지는 조각: 맨 앞 문단은 더 앞에서, 맨 끝 문단은 더 뒤에서 열리고 닫혀도 된다 — 가운데 문단은 그대로여야 한다', () => {
    const big = toReading('<p>앞 글 이어지는 글</p><p>가운데</p><p>끝 글 뒤에 더</p>');
    expect(containsReading(big, toReading('<p>이어지는 글</p><p>가운데</p><p>끝 글</p>'))).toBe(true);
    expect(containsReading(big, toReading('<p>앞 글 이어지는 글</p><p>가운데</p><p>끝 글</p>'))).toBe(true);
    // 가운데 문단을 둘로 나눈 읽기는 품지 못한다
    expect(containsReading(toReading('<p>앞</p><p>가운데 글</p><p>끝</p>'), toReading('<p>앞</p><p>가운데</p><p>글</p><p>끝</p>'))).toBe(false);
    // 상자 안 문단은 느슨하지 않다
    const boxed = toReading('<blockquote data-box="보기"><p>가 나</p></blockquote>');
    expect(containsReading(boxed, toReading('<blockquote data-box="보기"><p>나</p></blockquote>'))).toBe(false);
  });

  it('같은 칸의 바탕색을 거꾸로 적으면 다르다 — 띄어쓰기·대소문자·끝 쌍반점만 다르면 같다', () => {
    const cell = (style: string) => toReading(`<table><tr><td style="${style}">가</td></tr></table>`);
    const red = cell('background-color: white; background-color: red');
    const white = cell('background-color: red; background-color: white');
    expect(identicalReading(red, white)).toBe(false);
    expect(containsReading(red, white)).toBe(false);
    expect(identicalReading(white, cell('BACKGROUND-COLOR: Red ;background-color:WHITE;'))).toBe(true);
  });

  it('속성 없는 tbody(정화기가 끼운다)·주석·숫자 글자 참조·홀로 선 < 는 같게 읽는다', () => {
    expect(identicalReading(toReading('<table><tr><td>가</td></tr></table>'), toReading('<table><tbody><tr><td>가</td></tr></tbody></table>'))).toBe(true);
    expect(identicalReading(toReading('가<!-- 메모 -->나'), toReading('가나'))).toBe(true);
    expect(identicalReading(toReading('&#x2460; &middot;'), toReading('① ·'))).toBe(true);
    expect(toReading('a < b').text).toBe('a < b');
  });
});

describe('reading-marks — style 은 선언 전체 · 꾸밈은 겹까지(코덱스 27R)', () => {
  const cell = (style: string) => toReading(`<table><tr><td style="${style}">가</td></tr></table>`);

  it('!important 가 걸린 앞 선언을 지우면 다르다 — 마지막 값이 같아도', () => {
    const raw = cell('background-color: red !important; background-color: white');
    expect(identicalReading(raw, cell('background-color: white'))).toBe(false);
    expect(identicalReading(raw, cell('background-color:red!important;background-color:white'))).toBe(true);
    expect(identicalReading(cell('color: red !important'), cell('color: red'))).toBe(false);
  });

  it('겹친 선언을 하나로 접거나 선언 차례를 바꾸면 다르다(막는 쪽)', () => {
    expect(identicalReading(cell('color: red; color: red'), cell('color: red'))).toBe(false);
    expect(identicalReading(cell('text-align: center; color: red'), cell('color: red; text-align: center'))).toBe(false);
  });

  it('같은 구간의 span 둘의 안팎을 뒤바꾸면 다르다', () => {
    const redOut = toReading('<span style="background-color: red"><span style="background-color: white">가</span></span>');
    const whiteOut = toReading('<span style="background-color: white"><span style="background-color: red">가</span></span>');
    expect(identicalReading(redOut, whiteOut)).toBe(false);
    expect(containsReading(redOut, whiteOut)).toBe(false);
    expect(containsReading(toReading('<p>앞 ' + '<b><u>가</u></b> 뒤</p>'), toReading('<u><b>가</b></u>'))).toBe(false);
  });

  it('보통 경우 — 같은 겹은 같고, 문단 안 꾸밈 조각도 품는다', () => {
    expect(toReading('<b><u>가</u>나</b>').marks).toEqual(['b^0@0-2', 'u^1@0-1']);
    expect(toReading('<p><u>가</u></p>').marks).toEqual(['p^0@1-2', 'u^0@1-2']);
    expect(identicalReading(toReading('<strong><em>가</em></strong>'), toReading('<b><i>가</i></b>'))).toBe(true);
    expect(identicalReading(toReading('<span><b>가</b></span>'), toReading('<b>가</b>'))).toBe(true);
    expect(containsReading(toReading('<p>앞 <b><u>가</u></b> 뒤</p>'), toReading('<b><u>가</u></b> 뒤'))).toBe(true);
  });
});

describe('reading-marks — CSS 토큰 경계(코덱스 28R)', () => {
  const cell = (style: string) => toReading(`<table><tr><td style="${style}">가</td></tr></table>`);

  it('값 사이 띄어쓰기를 지우지 않는다 — rgb(25 50 0) 과 rgb(255 0 0) 은 다르다', () => {
    expect(identicalReading(cell('background-color: rgb(25 50 0)'), cell('background-color: rgb(255 0 0)'))).toBe(false);
    expect(containsReading(cell('background-color: rgb(25 50 0)'), cell('background-color: rgb(255 0 0)'))).toBe(false);
  });

  it('보통 경우 — 같은 값은 같고, 구두점 둘레·띄어쓰기 무리·대소문자만 다르면 같다', () => {
    expect(identicalReading(cell('background-color: rgb(255 0 0)'), cell('background-color: rgb(255 0 0)'))).toBe(true);
    expect(identicalReading(cell('background-color: RGB( 255  0  0 )'), cell('background-color:rgb(255 0 0)'))).toBe(true);
    expect(identicalReading(cell('color: rgb(1 , 2 , 3) !important'), cell('color:rgb(1,2,3)!important'))).toBe(true);
  });
});

describe('reading-marks — 낱말 경계(코덱스 29R)', () => {
  it('띄어쓰기 자리가 다르면 다른 글이다 — 아버지가방에 ≠ 아버지가 방에', () => {
    const a = toReading('<p>아버지가방에 들어가신다.</p>');
    const b = toReading('<p>아버지가 방에 들어가신다.</p>');
    expect(identicalReading(a, b)).toBe(false);
    expect(containsReading(a, b)).toBe(false);
    expect(containsReading(b, a)).toBe(false);
  });

  it('보통 경우 — 띄어쓰기 수·줄바꿈·&nbsp;·블록 둘레 띄어쓰기는 같고, 꾸밈을 띄어쓰기 앞뒤 어디서 열어도 같다', () => {
    expect(identicalReading(toReading('<p>아버지가 방에</p>'), toReading('<p> 아버지가&nbsp;\n 방에 </p>'))).toBe(true);
    expect(identicalReading(toReading('가 <u>나</u> 다'), toReading('가<u> 나 </u>다'))).toBe(true);
    expect(toReading('<td> 가 </td>').text).toBe('\u0001가');
    expect(containsReading(toReading('<p>앞 <u>ㄱ</u>의 뜻</p>'), toReading('<u>ㄱ</u>의 뜻'))).toBe(true);
  });
});
