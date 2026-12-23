import { describe, expect, it } from 'vitest';
import { looseDiff } from './loose-diff';
import { excerpt, looseText } from './loose-text';

const WHOLE = { freeStart: false, freeEnd: false };
const kinds = (a: string, b: string, free = WHOLE) => looseDiff(looseText(a), looseText(b), free).runs.map((r) => r.kind);

describe('looseText', () => {
  it('띄어쓰기·꺾쇠·따옴표·줄표·빈칸 길이·굵게는 같게 본다', () => {
    const same = [
      ['<p>가 나</p>', '가<br>나'], ['&lt;보기&gt;', '〈보기〉'], ['“말”', '"말"'], ['1～3', '1-3'], ['____', '__'], ['<strong>가</strong>', '가'], ['Ａ', 'A'],
      ['<u>&nbsp;&nbsp;</u>', '<u>&nbsp;</u>'],
    ];
    for (const [a, b] of same) expect(kinds(a, b)).toEqual([]);
  });

  it('〈보기〉 상자의 말머리는 글로 적은 말머리와 같다', () => {
    expect(kinds('<blockquote data-box="보기"><p>글</p></blockquote>', '<p>〈보기〉</p><p>글</p>')).toEqual([]);
  });

  it('발췌는 띄어쓰기를 살리고 상한에서 자른다', () => {
    const t = looseText('<p>하늘을 나는 새</p>');
    expect(excerpt(t, 3, 5, 0, 30)).toBe('나는');
    expect(excerpt(t, 0, 6, 0, 4)).toBe('하늘을…');
    expect(excerpt(looseText(''), 0, 1, 2, 10)).toBe('');
  });
});

describe('looseDiff', () => {
  it('글자가 다르면 그 토막만, 밑줄·첨자가 다르면 표시로', () => {
    const a = looseText('<p>나는 산을 오른다</p>');
    const [run] = looseDiff(a, looseText('<p>나는 강을 오른다</p>'), WHOLE).runs;
    expect(run).toMatchObject({ kind: 'text', a0: 2, a1: 3, b0: 2, b1: 3 });
    expect(kinds('<u>산</u>을', '산을')).toEqual(['mark']);
    expect(kinds('x<sup>2</sup>', 'x2')).toEqual(['mark']);
  });

  it('부정 낱말의 강조 밑줄은 알리지 않는다', () => {
    const asked = (a: string, b: string) => looseDiff(looseText(a), looseText(b), WHOLE, true).runs.map((r) => r.kind);
    expect(asked('적절하지 <u>않은</u> 것은?', '적절하지 않은 것은?')).toEqual([]);
    expect(asked('밑줄 친 부분이 적절하지 <u>않은</u> 것은?', '밑줄 친 부분이 적절하지 않은 것은?')).toEqual([]);
    // 본문·물음이 아닌 문장·밑줄을 묻는 자리는 강조가 아니다
    expect(kinds('적절하지 <u>않은</u> 것은?', '적절하지 않은 것은?')).toEqual(['mark']);
    expect(asked('밑줄 친 부분은 아무도 <u>없는</u> 곳이다.', '밑줄 친 부분은 아무도 없는 곳이다.')).toEqual(['mark']);
    expect(asked('밑줄 친 부분은 아무도 <u>없는</u> 곳은?', '밑줄 친 부분은 아무도 없는 곳은?')).toEqual(['mark']);
  });

  it('다른 읽기가 못 본 끝의 남는 글은 다른 것이 아니다 — 보인 곳의 차이는 알린다', () => {
    const owner = '첫째 문단입니다 둘째 문단입니다';
    expect(kinds(owner, '첫째 문단입니다', { freeStart: false, freeEnd: true })).toEqual([]);
    expect(kinds(owner, '둘째 문단입니다', { freeStart: true, freeEnd: false })).toEqual([]);
    expect(kinds(owner, '첫째 문단입니다')).toEqual(['text']);
    expect(kinds(owner, '첫째 문담입니다', { freeStart: false, freeEnd: true })).toEqual(['text']);
  });
});
