// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

const SITE = 'https://test.araeducation.co.kr';

describe('GET /api/auth/naver-works', () => {
  beforeEach(() => {
    vi.stubEnv('APP_ORIGIN', SITE);
    vi.stubEnv('NAVER_WORKS_CLIENT_ID', 'client');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('정식 주소면 웍스로 보내고 state 쿠키를 심는다', async () => {
    const res = await GET(new Request(`${SITE}/api/auth/naver-works`));
    const location = new URL(res.headers.get('location') ?? '');
    expect(location.origin).toBe('https://auth.worksmobile.com');
    expect(location.searchParams.get('redirect_uri')).toBe(`${SITE}/api/auth/naver-works/callback`);
    const state = location.searchParams.get('state');
    expect(state).toBeTruthy();
    expect(res.cookies.get('oauth_state')?.value).toBe(state);
  });

  it('옛 주소면 쿠키를 심지 않고 정식 주소의 같은 경로로 먼저 넘긴다', async () => {
    const res = await GET(new Request('https://ara-exam.vercel.app/api/auth/naver-works'));
    expect(res.headers.get('location')).toBe(`${SITE}/api/auth/naver-works?hop=1`);
    expect(res.cookies.get('oauth_state')).toBeUndefined();
  });

  it('한 번 넘겨 온 요청은 호스트가 달라도 다시 넘기지 않는다(되돌이 방지)', async () => {
    const res = await GET(new Request('https://internal.example/api/auth/naver-works?hop=1'));
    expect(new URL(res.headers.get('location') ?? '').origin).toBe('https://auth.worksmobile.com');
    expect(res.cookies.get('oauth_state')).toBeDefined();
  });
});
