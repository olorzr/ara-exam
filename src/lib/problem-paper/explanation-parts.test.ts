import { describe, expect, it } from 'vitest';
import { explanationParts } from './explanation-parts';

describe('explanationParts', () => {
  it('최상위 문단마다 한 조각이다', () => {
    expect(explanationParts('<p>가</p><p>나</p><table><tbody><tr><td>다</td></tr></tbody></table>'))
      .toHaveLength(3);
  });

  it('가장자리 빈 문단은 걷고 가운데 빈 줄은 남긴다', () => {
    expect(explanationParts('<p></p><p>가</p><p><br></p><p>나</p><p></p>'))
      .toEqual(['<p>가</p>', '<p><br></p>', '<p>나</p>']);
  });

  /** 소제목만 단 끝에 남고 본문이 다음 단에서 시작하지 않게(코덱스 6R) */
  it('소제목은 뒤 문단과 한 조각이다 — 이어진 소제목도 함께', () => {
    expect(explanationParts('<p>가</p><h3>오답 풀이</h3><h4>①</h4><p>나</p><p>다</p>'))
      .toEqual(['<p>가</p>', '<h3>오답 풀이</h3><h4>①</h4><p>나</p>', '<p>다</p>']);
    expect(explanationParts('<p>가</p><h3>끝 제목</h3>')).toEqual(['<p>가</p>', '<h3>끝 제목</h3>']);
    // 소제목 뒤 빈 줄을 지나 첫 본문까지 묶는다(코덱스 7R) — 빈 줄은 남긴다
    expect(explanationParts('<p>가</p><h3>오답 풀이</h3><p><br></p><p>첫 풀이</p>'))
      .toEqual(['<p>가</p>', '<h3>오답 풀이</h3><p><br></p><p>첫 풀이</p>']);
    // 밑줄·네모 빈칸은 선이 찍히는 본문이다 — 소제목은 거기까지만 묶는다(코덱스 9R)
    expect(explanationParts('<h3>제목</h3><p><u>　</u></p><p>둘째</p>'))
      .toEqual(['<h3>제목</h3><p><u>　</u></p>', '<p>둘째</p>']);
    // 배경색이 칠해진 글자는 색 띠로 찍힌다 — 빈 줄이 아니다(코덱스 16R)
    expect(explanationParts('<h3>제목</h3><p><span style="background-color: #ff0">&nbsp;</span></p><p>둘째</p>'))
      .toEqual(['<h3>제목</h3><p><span style="background-color: #ff0">&nbsp;</span></p>', '<p>둘째</p>']);
    // 서식만 남은 빈 줄도 빈 줄이다(코덱스 8R)
    expect(explanationParts('<p>가</p><h3>오답 풀이</h3><p><strong>&nbsp;</strong></p><p>첫 풀이</p>'))
      .toEqual(['<p>가</p>', '<h3>오답 풀이</h3><p><strong>&nbsp;</strong></p><p>첫 풀이</p>']);
  });

  /** 배경색이 붙은 빈 문단은 색 띠로 찍힌다 — 가장자리여도 지우지 않는다(코덱스 10R) */
  it('서식이 붙은 빈 문단은 가장자리여도 남긴다', () => {
    const band = '<p style="background-color: #ffff00">&nbsp;</p>';
    expect(explanationParts(`${band}<p>가</p>${band}`)).toEqual([band, '<p>가</p>', band]);
  });

  it('비었으면 빈 배열이다', () => {
    expect(explanationParts('')).toEqual([]);
    expect(explanationParts('   ')).toEqual([]);
  });

  it('태그 없는 글은 통째로 한 조각 — 날글자만이면 갈 것이 없다', () => {
    expect(explanationParts('그냥 글')).toEqual(['그냥 글']);
  });

  /** `splitHtmlBlocks` 는 최상위 요소만 돌려준다 — 문단 사이 날글자가 말없이 사라졌다 */
  it('문단 사이에 날글자가 끼면 갈지 않는다 — 글자를 잃지 않게', () => {
    const html = '<p>가</p>끼인 글<p>나</p>';
    expect(explanationParts(html)).toEqual([html]);
  });

  it('최상위 꾸밈 태그가 있으면 갈지 않는다 — 한 줄이던 글이 조각마다 줄을 바꾼다', () => {
    const html = '<strong>[정답]</strong><em>까닭</em>';
    expect(explanationParts(html)).toEqual([html]);
  });

  /** 문단 사이의 `&nbsp;` 는 화면에 빈 줄을 만든다 — 갈면 사라진다(코덱스 1R) */
  it('문단 사이에 보이는 공백(&nbsp;·전각 공백)이 끼면 갈지 않는다', () => {
    expect(explanationParts('<p>앞</p>&nbsp;<p>뒤</p>')).toHaveLength(1);
    expect(explanationParts('<p>앞</p>\u3000<p>뒤</p>')).toHaveLength(1);
    expect(explanationParts('<p>앞</p>\n  <p>뒤</p>')).toHaveLength(2);
  });
});
