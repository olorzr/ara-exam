// 학원 AI — 공통 타입
//
// 2026-12-18 부터 생성은 **이 앱 서버(`/api/ai/draft`) → 두 회사 API(학원 키)** 로 일어난다
// (전에는 브라우저 ↔ 선생님 PC 의 코덱스 브릿지). 회사·모델·노력은 서버가 작업마다 정한다
// (`src/lib/ai/server/tasks.ts`), 한도·기록은 관리자센터 사용량 창구가 맡는다.
//
// 원본: ara-system `app/lib/ai/types.ts` (성적표·상담 도메인 타입은 제외하고 이식)

/**
 * AI 초안을 쓸 수 있는 기능. 기능마다 게이트가 하나씩 붙으므로 무분별하게 늘리지 않는다.
 *
 * ⚠️ 여기에 기능을 더하면 **다섯 곳을 함께** 고쳐야 한다. 하나라도 빠지면 응답에 그 키가
 *    없어 `undefined` 가 되고, '꺼짐' 과 '아직 모름' 이 뒤섞인다:
 *    ① 이 타입 ② `flags.ts` 의 `isFeatureEnabled` ③ `/api/ai/status` 의 OFF·응답
 *    ④ `useAiEnabled.ts` 의 `AiEnabled.features` 와 OFF ⑤ `ocrStillEnabled` 호출부
 */
export type AiFeature =
  | 'problem_ocr' | 'print_ocr' | 'concept_pick' | 'passage_quiz' | 'print_qa';

/**
 * 사용자에게 노출되는 오류 코드.
 * upstream(OpenAI/Anthropic) 원문·스택은 절대 그대로 내보내지 않고 반드시 이 코드로 좁힌다.
 */
export type AiErrorCode =
  | 'not_connected'
  | 'device_code_unavailable'
  | 'login_expired'
  | 'unauthorized'
  | 'usage_limit_exceeded'
  | 'provider_unavailable'
  | 'timeout'
  | 'invalid_output'
  /** 보낸 자료가 모델 입력 한도를 넘음 — 사람이 줄이면 해결된다 */
  | 'context_exceeded'
  /** 요청 자체가 거부됨(스키마·형식) — 대개 우리 쪽 버그다. 사용자가 할 수 있는 게 없다 */
  | 'request_rejected'
  | 'sensitive_input_rejected'
  | 'access_denied'
  | 'cancelled'
  | 'feature_disabled'
  /** 학원 API 크레딧이 바닥남(회사 쪽 청구 한도) — 원장님이 충전해야 풀린다 */
  | 'academy_credit_exhausted'
  /**
   * 화면이 서버 응답(머리)을 받지 못함 — 화면 시한·연결 끊김. 서버는 아직 호출하거나 사용량을 적는 중일 수 있어
   * 일괄 작업은 이어 보내지 않는다(`FATAL_CODES`, 코덱스 28R). 서버는 이 코드를 보내지 않는다
   */
  | 'no_response'
  /**
   * 제공사가 요청을 받지 않음(429 — 크레딧 소진이 아니거나 까닭을 못 읽음). 곧바로 다시 보내도 같고, 본문이 끊긴
   * 429 는 크레딧 소진일 수도 있어 일괄 작업은 멈춘다(`FATAL_CODES`, 코덱스 30R)
   */
  | 'provider_rate_limited'
  /**
   * 문제은행 자동 적재 전용 — 그 회사 학원 크레딧 사용이 90% 에 닿아 자동 적재만 멈췄다(관리자센터 창구가 알린다).
   * 브라우저에는 나가지 않는다(크론이 작업을 '대기' 로 두고 다음 충전 뒤 다시 본다)
   */
  | 'auto_ingest_paused';

/** 사용자에게 보여줄 수 있는 형태로 좁혀진 AI 오류 */
export class AiError extends Error {
  constructor(readonly code: AiErrorCode, message?: string) {
    super(message || code);
    this.name = 'AiError';
  }
}

/**
 * 값이 AiError 인지 판정한다(타입 가드).
 * @param e - 검사할 값
 * @returns AiError 면 true
 */
export function isAiError(e: unknown): e is AiError {
  return e instanceof AiError;
}
