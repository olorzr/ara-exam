import { describe, expect, it } from 'vitest';
import { oauthCallbackRejection } from './oauth-callback-reason';

const params = (q: string) => new URLSearchParams(q);

describe('oauthCallbackRejection', () => {
  it('code·state 가 있고 쿠키와 같으면 받아들인다', () => {
    expect(oauthCallbackRejection(params('code=c&state=s'), 's')).toBeNull();
  });

  it('쿠키가 없음과 값이 다름을 가른다', () => {
    expect(oauthCallbackRejection(params('code=c&state=s'), undefined)).toBe('no_state_cookie');
    expect(oauthCallbackRejection(params('code=c&state=s'), 'other')).toBe('state_mismatch');
  });

  it('code·state 가 빠졌으면 그 까닭', () => {
    expect(oauthCallbackRejection(params('state=s'), 's')).toBe('no_code');
    expect(oauthCallbackRejection(params('code=c'), 's')).toBe('no_state');
  });

  it('웍스가 보낸 오류는 오류 코드 모양일 때만 그대로 남긴다', () => {
    expect(oauthCallbackRejection(params('error=access_denied&state=s'), 's')).toBe('provider_error:access_denied');
    expect(oauthCallbackRejection(params('error=%3Cscript%3E'), 's')).toBe('provider_error:other');
  });
});
