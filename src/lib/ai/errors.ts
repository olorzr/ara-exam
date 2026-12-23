// AI 오류 코드 → 사용자 문구
//
// upstream(OpenAI/Anthropic) 원문 메시지·스택·키는 프론트로 절대 내보내지 않는다.
// 반드시 AiErrorCode로 좁힌 뒤 여기서 한글로 바꾼다.
// 원본: ara-system `app/lib/ai/errors.ts`.
//
// 2026-12-18 학원 서버 호출로 옮기며 코덱스 오류 변환(mapCodexError)·요금제 이름(planLabel)을 걷었다.
// 선생님 몫 한도에 걸리면(usage_limit_exceeded) 서버가 '○월 ○일에 다시 열려요' 안내를 함께 준다 —
// 그때는 AiError.message 를 그대로 보인다(draftClient.ts).

import type { AiErrorCode } from './types'

const MESSAGES: Record<AiErrorCode, string> = {
  not_connected: '학원 AI 에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.',
  device_code_unavailable: '학원 AI 에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.',
  login_expired: '로그인이 만료됐어요. 새로 고침한 뒤 다시 로그인해 주세요.',
  unauthorized: '학원 AI 키에 문제가 생겼어요. 원장님께 알려 주세요.',
  usage_limit_exceeded: '이번 달 선생님 AI 사용량이 다 찼어요. 충전일 뒤에 다시 쓸 수 있어요.',
  academy_credit_exhausted: '학원 AI 크레딧이 바닥났어요. 원장님께 알려 주세요.',
  provider_unavailable: '현재 AI 서비스를 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.',
  timeout: '생성 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.',
  invalid_output: 'AI 결과 형식이 올바르지 않아 적용하지 않았습니다.',
  context_exceeded: '한 번에 보낸 자료가 너무 많아 AI가 다 읽지 못했어요. 읽을 쪽 수를 줄여서 다시 시도해 주세요.',
  request_rejected: 'AI가 요청을 거부했어요. 자료 문제가 아니라 프로그램 문제일 수 있으니, 반복되면 알려주세요.',
  sensitive_input_rejected: '민감한 정보가 포함되어 AI 생성을 진행하지 않았습니다.',
  access_denied: '학원 AI 를 쓸 수 없는 계정이에요. 원장님께 알려 주세요.',
  cancelled: 'AI 생성을 취소했습니다.',
  feature_disabled: '지금은 사용할 수 없는 기능입니다.',
  provider_rate_limited: 'AI 회사가 지금 요청을 받지 않아요. 잠시 뒤 다시 시도해 주시고, 계속되면 원장님께 알려 주세요.',
  no_response: '학원 서버의 답을 받지 못했어요. 아직 처리 중일 수 있어 이어 보내지 않았어요 — 잠시 뒤 다시 시도해 주세요.',
  auto_ingest_paused: '학원 AI 크레딧이 90%에 닿아 문제은행 자동 적재를 잠시 멈췄어요.',
}

/**
 * 오류 코드를 사용자에게 보여줄 한글 문구로 바꾼다.
 * @param code - AI 오류 코드
 * @returns 한글 안내 문구 (모르는 코드는 일반 실패 문구)
 */
export function aiErrorMessage(code: AiErrorCode): string {
  return MESSAGES[code] || MESSAGES.provider_unavailable
}

/**
 * 알려진 오류 코드인가(서버 응답의 code 를 믿기 전에 본다).
 * @param value - 검사할 값
 * @returns AiErrorCode 면 true
 */
export function isAiErrorCode(value: unknown): value is AiErrorCode {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(MESSAGES, value)
}
