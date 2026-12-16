import { describe, expect, it } from 'vitest';
import { MINI_MOCK_MESSAGES, MINI_MOCK_REGISTERED_MESSAGE, MINI_MOCK_TIMED_OUT_MESSAGE, MINI_MOCK_UNCONFIRMED_MESSAGE, miniMockFailureOf } from './errors';

describe('미니 모의고사 거절 읽기', () => {
  it('보던 사이 내용이 바뀜(changed)은 409 와 다시 보라는 안내', () => {
    expect(miniMockFailureOf({ hint: 'changed', message: 'MINI_MOCK_CHANGED' })).toEqual({
      reason: 'changed', status: 409, message: MINI_MOCK_MESSAGES.changed,
    });
  });

  it('뽑은 뒤 바뀐 자리는 문구에 그 자리를 붙인다', () => {
    expect(miniMockFailureOf({ hint: 'stale', details: '독서·문학' }).message).toBe(`${MINI_MOCK_MESSAGES.stale} (독서·문학)`);
  });

  it('학원 시스템이 회차 등록을 거절하면(mig646) 409 와 원장님께 알리라는 안내', () => {
    for (const code of ['MINI_MOCK_ALREADY_REGISTERED', 'MINI_MOCK_LOCKED']) {
      expect(miniMockFailureOf({ hint: null, message: `${code}: 이미 …` })).toEqual({
        reason: 'registered', status: 409, message: MINI_MOCK_REGISTERED_MESSAGE,
      });
    }
  });

  it('DB 문장 시한 초과(57014)는 통째로 되돌아간 것이라 다시 할 수 있는 busy 다(코덱스 r96)', () => {
    expect(miniMockFailureOf({ code: '57014', message: 'canceling statement due to statement timeout' }))
      .toEqual({ reason: 'busy', status: 409, message: MINI_MOCK_TIMED_OUT_MESSAGE });
  });

  it('DB 가 답한 모르는 오류는 failed 500, 답한 코드가 없으면(연결 끊김) 결과 모름(코덱스 r97)', () => {
    for (const code of ['XX000', 'PGRST202']) {
      expect(miniMockFailureOf({ code, hint: null, message: 'boom' })).toEqual({
        reason: 'failed', status: 500, message: MINI_MOCK_MESSAGES.failed,
      });
    }
    for (const code of [undefined, '']) {
      expect(miniMockFailureOf({ code, hint: null, message: 'TypeError: fetch failed' })).toEqual({
        reason: 'failed', status: 500, message: MINI_MOCK_UNCONFIRMED_MESSAGE,
      });
    }
  });
});
