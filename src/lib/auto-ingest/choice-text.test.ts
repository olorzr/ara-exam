import { describe, expect, it } from 'vitest';
import { decodeChoiceText, encodeChoiceText } from './choice-text';

describe('choice-text', () => {
  it('짝이 맞는 허용 태그만 태그로, 나머지 꺾쇠·& 는 글자로', () => {
    expect(encodeChoiceText('A<B>C')).toBe('A&lt;B&gt;C');
    expect(encodeChoiceText('a<u>b')).toBe('a&lt;u&gt;b');
    expect(encodeChoiceText('<u>가</u> & 나<br>')).toBe('<u>가</u> &amp; 나<br>');
    expect(encodeChoiceText('1 &lt; 2')).toBe('1 &lt; 2');
  });

  it('저장된 글을 보일 글로 풀고, 풀면 뜻이 달라지는 글은 그대로 둔다', () => {
    expect(decodeChoiceText('a &lt; b &amp; c')).toBe('a < b & c');
    expect(decodeChoiceText('<u>가</u>')).toBe('<u>가</u>');
    expect(decodeChoiceText('&lt;u&gt;가&lt;/u&gt;')).toBe('&lt;u&gt;가&lt;/u&gt;');
    for (const text of ['A<B>C', 'a < b', '<u>가</u>', '가 & 나']) expect(decodeChoiceText(encodeChoiceText(text))).toBe(text);
  });
});
