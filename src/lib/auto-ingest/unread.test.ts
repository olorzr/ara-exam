import { describe, expect, it } from 'vitest';
import { UNREAD_CHOICE, UNREAD_HTML, isUnreadBody, isUnreadChoice } from './unread';

describe('못 읽은 자리 글', () => {
  it('굵게·밑줄·띄어쓰기를 바꿔도 안내문은 안내문이다', () => {
    expect(isUnreadBody(UNREAD_HTML)).toBe(true);
    expect(isUnreadBody('<p>앞</p><p><strong>(읽지  못했어요 — 시험지를 보고 적어 주세요)</strong></p>')).toBe(true);
    expect(isUnreadChoice(`<u>${UNREAD_CHOICE}</u>`)).toBe(true);
    expect([isUnreadBody('<p>글</p>'), isUnreadChoice('①')]).toEqual([false, false]);
  });
});
