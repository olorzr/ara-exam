import { describe, expect, it } from 'vitest';
import { wrapBareText } from './bare-text';

describe('wrapBareText — 인쇄가 맨 위 날글자를 빠뜨리지 않게(코덱스 12R)', () => {
  it('맨 위 날글자와 붙은 꾸밈 태그를 한 문단으로 감싼다', () => {
    expect(wrapBareText(' 해방 직후, <u>방삼복</u>은<p>본문</p>')).toBe('<p> 해방 직후, <u>방삼복</u>은</p><p>본문</p>');
    expect(wrapBareText('<p>앞</p>사이 글<p>뒤</p>')).toBe('<p>앞</p><p>사이 글</p><p>뒤</p>');
    expect(wrapBareText('<strong>[앞부분의 줄거리]</strong> 해방 직후<p>본문</p>'))
      .toBe('<p><strong>[앞부분의 줄거리]</strong> 해방 직후</p><p>본문</p>');
  });

  it('맨 위 꾸밈 태그끼리도 한 문단이다 — 판정과 인쇄가 같은 낱말을 세게(코덱스 13R)', () => {
    expect(wrapBareText('<p>앞</p><span>가</span><span>나</span>')).toBe('<p>앞</p><p><span>가</span><span>나</span></p>');
  });

  it('꾸밈 태그가 아닌 요소는 무리를 끊고 감싸지 않는다 — 문단이 그 앞에서 닫히지 않게(코덱스 13R)', () => {
    expect(wrapBareText('<li>항목</li>뒤 문장<p>본문</p>')).toBe('<li>항목</li><p>뒤 문장</p><p>본문</p>');
  });

  it('안에 문단 요소가 든 꾸밈 태그는 감싸지 않는다 — 안쪽 <p> 가 겉 문단을 닫아 글자가 빠지지 않게(코덱스 14R)', () => {
    const html = '<span><p>현대어 설명</p>ᄒᆞᆫ</span><p>현대어 풀이</p>';
    expect(wrapBareText(html)).toBe(html);
    expect(wrapBareText('앞 글<span><p>안</p></span>')).toBe('<p>앞 글</p><span><p>안</p></span>');
  });

  it('보이는 것이 없으면 그대로다 — 공백·줄바꿈뿐인 무리', () => {
    for (const html of ['<p>본문</p>', '<p>앞</p>\n<p>뒤</p>', '<p>앞</p><br><p>뒤</p>']) {
      expect(wrapBareText(html)).toBe(html);
    }
  });
});
