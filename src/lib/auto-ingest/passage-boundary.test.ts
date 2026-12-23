import { describe, expect, it } from 'vitest';
import { fragmentTails, hasBoundaryRepeat } from './passage-boundary';

describe('passage-boundary — 코덱스 20R', () => {
  it('꼬리 — 마지막 줄과 그 줄의 마지막 문장(띄어쓰기 뺌, 짧은 것은 뺀다)', () => {
    expect(fragmentTails('<p>첫 줄</p><p>앞 문장이다. 바람이 분다.</p>')).toEqual(['앞문장이다.바람이분다.', '바람이분다.']);
    expect(fragmentTails('<p>먼 길을<br>홀로 갔다</p>')).toEqual(['홀로갔다']);
    expect(fragmentTails('<p>가</p>')).toEqual([]);
    expect(fragmentTails('<figure data-figure="1"></figure>')).toEqual([]);
  });

  it('다음 조각이 앞 조각의 마지막 줄·문장으로 시작하면 되풀이다', () => {
    expect(hasBoundaryRepeat(['<p>가 나 다. 바람이 분다.</p>', '<p>바람이 분다. 새 글이다.</p>'])).toBe(true);
    expect(hasBoundaryRepeat(['<p>먼 길을<br>홀로 갔다</p>', '<p>홀로 갔다<br>다시 왔다</p>'])).toBe(true);
    expect(hasBoundaryRepeat(['<p>바람이 분다.</p><p>가 나 다.</p>', '<p>라 마.</p><p>바람이 분다.</p>'])).toBe(false);
    expect(hasBoundaryRepeat(['<p>바람이 분다.</p>'])).toBe(false);
  });
});
