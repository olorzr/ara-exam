/** 웍스가 돌려준 `error` 값 중 로그에 그대로 남겨도 되는 모양(OAuth 오류 코드). */
const PROVIDER_ERROR_RE = /^[a-z_]{1,40}$/;

/**
 * 네이버 웍스 OAuth 콜백 요청을 받아들일 수 없는 까닭을 짧은 글로 돌려준다(받아들이면 null).
 *
 * 로그에 까닭만 남기려고 쓴다(code·state 값은 담지 않는다). 쿠키가 없음과 값이 다름을 갈라 둬야
 * '다른 주소에서 시작함' 과 '다른 탭이 덮음' 을 가를 수 있다(2026-12-19 — 로그인을 한두 번 더
 * 눌러야 들어가지던 원인).
 *
 * @param params 콜백 주소의 검색 값
 * @param savedState 시작할 때 심은 state 쿠키 값
 */
export function oauthCallbackRejection(params: URLSearchParams, savedState: string | undefined): string | null {
  const providerError = params.get('error');
  if (providerError) {
    return `provider_error:${PROVIDER_ERROR_RE.test(providerError) ? providerError : 'other'}`;
  }
  if (!params.get('code')) return 'no_code';
  const state = params.get('state');
  if (!state) return 'no_state';
  if (!savedState) return 'no_state_cookie';
  if (state !== savedState) return 'state_mismatch';
  return null;
}
