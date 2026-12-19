import { NextResponse } from 'next/server';
import { resolveAppOrigin } from '@/lib/app-origin';

const NAVER_WORKS_AUTH_URL = 'https://auth.worksmobile.com/oauth2/v2.0/authorize';

/** 정식 주소로 한 번 넘겨 왔다는 표시 — 호스트 판정이 어긋나도 되돌이 넘기기가 돌지 않게 한 번만 넘긴다. */
const HOP_PARAM = 'hop';

/**
 * 네이버 웍스 OAuth 인증 페이지로 리다이렉트한다.
 *
 * 옛 주소(ara-exam.vercel.app)에서 시작하면 state 쿠키가 옛 주소에 심기는데 웍스는 정식 주소
 * (APP_ORIGIN)로 돌려보내 콜백이 쿠키를 못 찾고 `invalid_request` 로 떨어졌다(2026-12-19 —
 * 로그인을 한두 번 더 눌러야 들어가지던 원인). 그래서 정식 주소가 아니면 쿠키를 심지 않고
 * 정식 주소의 같은 경로로 먼저 넘긴다.
 */
export async function GET(request: Request) {
  // redirect_uri 는 Host 헤더가 아니라 신뢰된 APP_ORIGIN 으로 고정한다(콜백과 동일 값).
  // APP_ORIGIN 미설정/오설정(프로덕션)이면 throw 하므로, 제어된 500 으로 매핑한다
  // (origin 을 모르면 우리 도메인으로의 리다이렉트 URL 도 만들 수 없다).
  let origin: string;
  try {
    origin = resolveAppOrigin(request.url);
  } catch {
    // 내부 설정명을 응답 본문에 노출하지 않는다(일반 500).
    return new NextResponse('Internal Server Error', { status: 500 });
  }
  // `hop` 이 붙어 왔는데도 호스트가 다르면 그대로 진행한다 — 우리 넘기기는 `hop` 을 정식 주소에만
  // 붙이므로 그 경우는 프록시가 호스트를 다르게 알려 주는 것이고, 다시 넘기면 고리가 돈다.
  // 옛 주소에 손으로 `hop=1` 을 붙여 연 링크만 예전처럼 한 번 실패한다(코덱스 2R, 받아들임).
  const requestUrl = new URL(request.url);
  if (requestUrl.host !== new URL(origin).host && !requestUrl.searchParams.has(HOP_PARAM)) {
    return NextResponse.redirect(`${origin}/api/auth/naver-works?${HOP_PARAM}=1`);
  }

  const state = crypto.randomUUID();
  const redirectUri = `${origin}/api/auth/naver-works/callback`;

  const params = new URLSearchParams({
    client_id: process.env.NAVER_WORKS_CLIENT_ID!,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'user',
    state,
  });

  const response = NextResponse.redirect(`${NAVER_WORKS_AUTH_URL}?${params}`);

  response.cookies.set('oauth_state', state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    maxAge: 600,
    sameSite: 'lax',
    path: '/',
  });

  return response;
}
