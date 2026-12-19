// AI 호출 한 번의 입출력 모양 — 서버 전용. 지피티(openai.ts)·클로드(anthropic.ts)가 같이 쓴다.
//
// 2026-12-18 시험관리 AI 가 선생님 PC 의 코덱스 브릿지에서 **이 서버 → 두 회사 API**(학원 키)로 옮겨 왔다.
// 원본: ara-system `app/lib/ai/callTypes.ts`. 원가는 여기서 세지 않는다 — 토큰 수만 관리자센터 사용량 창구로
// 보내고 그쪽 단가표가 센다(단가표가 두 벌이 되지 않게).

import type { AiErrorCode } from '../types';

/** 회사 — 관리자센터 `callTypes.AiProvider` 와 같은 값 */
export type AiProvider = 'openai' | 'claude';

/** 추론 노력 */
export type Effort = 'low' | 'medium' | 'high';

/** 토큰 사용량(입력은 캐시 포함 전체) */
export type TokenUsage = { inputTokens: number; cachedInputTokens: number; outputTokens: number };

/** 호출 한 번의 요청 */
export type AiCallRequest = {
  /** 부를 모델 — 작업마다 서버가 정한다(tasks.ts TASK_RUN) */
  model: string;
  prompt: string;
  /** 출력 JSON 스키마 이름·모양 — 작업마다 서버가 정한다 */
  schemaName: string;
  schema: Record<string, unknown>;
  /** 첨부 이미지 data URL(검증은 draft 라우트가 했다) */
  images?: string[];
  effort: Effort;
  /** 한 번의 비용 상한(추론 토큰 포함) */
  maxOutputTokens: number;
  timeoutMs: number;
  /** 브라우저가 끊으면(취소) 같이 끊는다 */
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
};

/**
 * 호출 결과 — 실패해도 회사가 토큰을 썼으면 usage 가 있다(한도에 넣는다).
 * `model` 은 부른 모델, `answeredModel` 은 클로드가 거절 대신 다른 모델로 답했을 때 그 모델(단가는 관리자센터가 비싼 쪽으로 센다).
 */
export type AiCallResult =
  | { ok: true; text: string; model: string; answeredModel?: string; usage: TokenUsage }
  | { ok: false; code: AiErrorCode; model: string; answeredModel?: string; usage: TokenUsage | null };

/**
 * 응답 머리도 못 받고 이 안에 취소된 호출은 세지 않는다 — 1.5초 안이면 대개 연결·업로드 중이다.
 * 시간 초과는 늘 센다.
 */
export const CANCEL_GRACE_MS = 1_500;

/** 이미지 한 장의 입력 토큰 어림 — 큰 사진 기준으로 넉넉히 */
const IMAGE_TOKENS_ESTIMATE = 2_000;
/** 출력(추론 포함) 생성 속도 어림 — 실제보다 빠르게 잡아 덜 세지 않게 */
const OUTPUT_TOKENS_PER_SEC = 150;
/** 걸린 시간과 무관하게 더하는 몫 — 끊긴 직후에도 서버가 조금 더 만든다 */
const OUTPUT_TOKENS_FLOOR = 2_000;

/**
 * 응답을 못 받은 호출의 어림 사용량. 입력 = 글자 수 + 이미지, 출력 = 걸린 시간 × 넉넉한 생성 속도 + 몫, 상한까지.
 * @param req - 보낸 요청(프롬프트·이미지·출력 상한)
 * @param elapsedMs - 보낸 뒤 끊길 때까지 걸린 시간
 * @returns 어림 사용량
 */
export function estimateAbandonedUsage(
  req: Pick<AiCallRequest, 'prompt' | 'images' | 'maxOutputTokens'>,
  elapsedMs: number,
): TokenUsage {
  const byTime = Math.ceil(Math.max(0, elapsedMs) / 1000 * OUTPUT_TOKENS_PER_SEC) + OUTPUT_TOKENS_FLOOR;
  return {
    inputTokens: req.prompt.length + (req.images?.length ?? 0) * IMAGE_TOKENS_ESTIMATE,
    cachedInputTokens: 0,
    outputTokens: Math.min(req.maxOutputTokens, byTime),
  };
}

/**
 * 평범한 객체인가.
 * @param v - 검사할 값
 * @returns 배열·null 이 아닌 객체면 true
 */
export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * 음이 아닌 정수로 — 모르는 값은 0.
 * @param v - 읽은 값
 * @returns 반올림한 양수 또는 0
 */
export function nonNeg(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
}

/** 관리자센터 창구의 모델 이름 규칙(MODEL_RE) — 어긋나면 기록이 400 으로 거절된다 */
const MODEL_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/;
/** 응답의 모델 이름이 규칙에 안 맞을 때 대신 보내는 이름 — 관리자센터 단가표에 없어 가장 비싸게 센다 */
export const UNRECOGNIZED_MODEL = 'unrecognized-model';

/**
 * 응답의 모델이 부른 모델과 다르면 그 이름. 관리자센터는 원가를 **부른 모델·답한 모델 중 비싼 쪽**으로 센다
 * (스냅샷 이름 gpt-…-YYYY-MM-DD 는 바탕 모델 값, 단가표에 없는 모델은 가장 비싸게) — 덜 세는 일은 없다.
 * 규칙에 안 맞는 이름(공백·제어 문자·100자 초과)은 버리지 않고 UNRECOGNIZED_MODEL 로 — 버리면 부른 모델 값으로 싸게 센다(코덱스 8R).
 * @param value - 응답이 적은 모델
 * @param requested - 부른 모델
 * @returns 다른 모델 이름 또는 undefined
 */
export function answeredModelOf(value: unknown, requested: string): string | undefined {
  if (typeof value !== 'string') return undefined;
  const name = value.trim();
  if (!name || name === requested) return undefined;
  return MODEL_NAME_RE.test(name) ? name : UNRECOGNIZED_MODEL;
}

/**
 * 응답 usage 에 입력·출력 토큰 수가 숫자로 있는가 — 빠진 usage(`{}`)를 0 토큰으로 세면 어림을 건너뛰어
 * 청구된 호출이 공짜로 적힌다(코덱스 8R).
 * @param usage - 응답의 usage
 * @returns 둘 다 숫자면 true
 */
export function hasTokenCounts(usage: Record<string, unknown>): boolean {
  return [usage.input_tokens, usage.output_tokens].every((v) => typeof v === 'number' && Number.isFinite(v));
}
