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
/**
 * 한쪽 합계만 빠졌으면 전체 합계(`total_tokens`)에서 다른 쪽을 빼 되살린다 — 뺀 값이 토큰 수 규칙을 지킬 때만(관리자센터 26R).
 * 하한(캐시·추론) 확인은 `inputOf`·`outputOf` 가 그대로 한다.
 * @param part - 이 쪽 합계(빠졌으면 null)
 * @param other - 다른 쪽 합계
 * @param total - 응답의 전체 합계 칸
 * @returns 적힌 값 또는 되살린 값, 못 되살리면 null
 */
export function fromTotal(part: number | null, other: number | null, total: unknown): number | null {
  if (part !== null || other === null) return part;
  const sum = totalCount(total);
  return sum === null || sum < other ? null : tokenCount(sum - other);
}

/** 세부 토큰 칸(캐시·추론·생각) — 음이 아닌 정수만, 아니면 0(하한·모순 판정에서 뺀다, 관리자센터 22R) */
export function detailCount(v: unknown): number {
  return tokenCount(v) ?? 0;
}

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
 * 칸이 없으면(null·undefined) 부른 모델이다. 그 밖에 규칙에 안 맞으면(빈 글자·앞뒤 공백·글자 아님·100자 초과)
 * 다듬지 않고 UNRECOGNIZED_MODEL 로 — 관리자센터 창구·관리자센터 AI 와 같은 판정이다(코덱스 8R, 관리자센터 16R).
 * @param value - 응답이 적은 모델
 * @param requested - 부른 모델
 * @returns 다른 모델 이름 또는 undefined
 */
export function answeredModelOf(value: unknown, requested: string): string | undefined {
  if (value == null || value === requested) return undefined;
  return typeof value === 'string' && MODEL_NAME_RE.test(value) ? value : UNRECOGNIZED_MODEL;
}

/**
 * 한 호출의 토큰 상한 — 관리자센터 창구(`usageIntake` MAX_TOKENS)와 같다. 넘는 수는 잘못 적힌 값이라 빠진 것으로 보고,
 * 어림·합산한 값도 이 안으로 줄인다(넘으면 창구가 기록 전체를 400 으로 버린다, 시험관리 13R)
 */
export const MAX_CALL_TOKENS = 5_000_000;

/** 응답이 적은 토큰 수 — 숫자가 아닌 칸은 null(한쪽만 빠져도 적힌 쪽은 지킨다, 코덱스 9R) */
export interface ReportedTokens {
  input: number | null;
  cached: number;
  /** 입력 합계가 빠져도 이미 적힌 입력 몫(캐시 읽기 + 클로드 캐시 만들기) — 입력 어림의 하한(관리자센터 18R) */
  knownInput: number;
  output: number | null;
  /** 출력 합계가 빠져도 이미 적힌 출력 몫(지피티 추론·클로드 생각 토큰) — 출력 어림의 하한(관리자센터 21R) */
  knownOutput: number;
  /**
   * 어림할 때만 쓰는 하한(시도별 토큰 합 따위) — 적힌 합계가 있으면 쓰지 않고 모순 판정에도 안 쓴다
   * (클로드 맨 위 합계는 압축 시도를 빼고 셀 수 있다, 관리자센터 22R)
   */
  floor?: { input: number; cached: number; created: number; output: number };
  /** 지피티 `total_tokens` — 입력·출력을 되살리지 못해도 어림 합이 이보다 작지 않게(관리자센터 30R) */
  knownTotal?: number;
}

/**
 * 토큰 칸 하나 → 숫자. 빠진 usage 를 0 토큰으로 세면 어림을 건너뛰어 청구된 호출이 공짜로 적힌다(코덱스 8R).
 * @param v - 읽은 값
 * @returns 음이 아닌 정수, 숫자가 아니면 null
 */
export function tokenCount(v: unknown): number | null {
  // 음수·소수는 0 으로 다듬어 확정하지 않고 빠진 것으로 본다 — 그 칸만 어림한다(관리자센터 21R)
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_CALL_TOKENS ? v : null;
}

/** 전체 합계 칸(입력 + 출력) — 두 칸 상한의 합까지 받는다(관리자센터 31R). 되살린 각 칸은 다시 칸 상한을 지킨다 */
export function totalCount(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_CALL_TOKENS * 2 ? v : null;
}

/**
 * 입력·출력이 다 적혔으면 그 사용량.
 * @param t - 응답이 적은 토큰 수
 * @returns 사용량, 하나라도 빠졌으면 null
 */
export function fullUsage(t: ReportedTokens | null): TokenUsage | null {
  const input = inputOf(t);
  const output = outputOf(t);
  if (!t || input === null || output === null) return null;
  // 두 칸이 다 있어도 전체 합계(지피티 total_tokens)보다 작으면 모순 — 어림 경로가 합계 하한을 지킨다(시험관리 20R)
  if (input + output < (t.knownTotal ?? 0)) return null;
  return { inputTokens: input, cachedInputTokens: t.cached, outputTokens: output };
}

/** 출력 합계 — 이미 적힌 추론·생각 몫보다 작으면 모순이라 빠진 것으로 본다(관리자센터 21R) */
function outputOf(t: ReportedTokens | null): number | null {
  // 압축 출력을 더한 합도 창구 상한 안이어야 한다(관리자센터 31R)
  return t && t.output !== null && t.output >= t.knownOutput && t.output <= MAX_CALL_TOKENS ? t.output : null;
}

/** 입력 합계 — 이미 적힌 캐시 몫보다 작으면 모순이라 빠진 것으로 본다(창구가 400 으로 통째 버리지 않게, 관리자센터 19R) */
function inputOf(t: ReportedTokens | null): number | null {
  return t && t.input !== null && t.input >= t.knownInput && t.input <= MAX_CALL_TOKENS ? t.input : null;
}

/**
 * 빠진 칸만 어림으로 채운다 — 적힌 수는 그대로 쓴다(코덱스 9R).
 * @param t - 응답이 적은 토큰 수(없으면 null)
 * @param estimate - 걸린 시간으로 어림한 사용량
 * @returns 채운 사용량
 */
export function fillUsage(t: ReportedTokens | null, estimate: TokenUsage): TokenUsage {
  const filled = fillParts(t, estimate);
  // 지피티 전체 합계보다 적게 적지 않는다 — 모자란 몫은 빠진 쪽에(둘 다 빠졌으면 입력에) 더한다(관리자센터 30R)
  const short = (t?.knownTotal ?? 0) - filled.inputTokens - filled.outputTokens;
  if (short <= 0) return filled;
  // 빠진 쪽(둘 다면 입력)을 먼저 채우고, 칸 상한에 걸려 남은 몫은 다른 쪽에(관리자센터 32R)
  const toOutput = inputOf(t) !== null && outputOf(t) === null;
  const first = toOutput ? filled.outputTokens : filled.inputTokens;
  const second = toOutput ? filled.inputTokens : filled.outputTokens;
  const firstAdd = Math.min(short, MAX_CALL_TOKENS - first);
  const grown = { first: first + firstAdd, second: Math.min(MAX_CALL_TOKENS, second + short - firstAdd) };
  return toOutput
    ? { ...filled, outputTokens: grown.first, inputTokens: grown.second }
    : { ...filled, inputTokens: grown.first, outputTokens: grown.second };
}

/** 출력 하한 — 적힌 생각 몫(압축 출력 포함)과 시도별 출력 합 중 큰 쪽(관리자센터 30R) */
function outputFloor(t: ReportedTokens | null): number {
  return Math.max(t?.knownOutput ?? 0, t?.floor?.output ?? 0);
}

/** fillUsage 의 칸별 채우기 — 전체 합계 하한은 바깥이 맞춘다 */
function fillParts(t: ReportedTokens | null, estimate: TokenUsage): TokenUsage {
  const input = inputOf(t);
  const outputTokens = outputOf(t) ?? Math.min(MAX_CALL_TOKENS, Math.max(estimate.outputTokens, outputFloor(t)));
  if (input !== null) return { inputTokens: input, cachedInputTokens: t?.cached ?? 0, outputTokens };
  // 입력 합계가 빠졌으면 적힌 캐시 몫·시도별 합이 하한(코덱스 관리자센터 17·22R), 상한을 넘은 합계는 상한으로(시험관리 13R)
  // 시도별 합으로 복원할 때는 시도별 캐시 읽기도 캐시로 — 일반 입력으로 세면 한도가 더 빨리 찬다(관리자센터 23R)
  const floor = t?.floor ?? { input: 0, cached: 0, created: 0, output: 0 };
  // 맨 위 값과 시도별 합은 둘 다 압축 몫을 담는다(읽는 쪽이 맨 위에 더한다) — 같은 종류끼리 큰 쪽(관리자센터 29R·시험관리 19R)
  const restoredCache = Math.max(t?.cached ?? 0, floor.cached);
  // 늘린 캐시 읽기 + 캐시 만들기(맨 위·시도별 중 큰 쪽) + 시도별 일반 입력도 하한 — 종류가 다른 몫은 따로 더하고 같은
  // 종류끼리만 큰 쪽을 고른다(안 그러면 만들기·일반 입력이 싼 캐시 읽기에 묻힌다, 관리자센터 25·26R · 시험관리 17R)
  const created = Math.max((t?.knownInput ?? 0) - (t?.cached ?? 0), floor.created);
  const plain = Math.max(0, floor.input - floor.cached - floor.created);
  const knownTotal = restoredCache + created + plain;
  const inputTokens = Math.min(MAX_CALL_TOKENS, Math.max(estimate.inputTokens, t?.knownInput ?? 0, t?.floor?.input ?? 0, t?.input ?? 0, knownTotal));
  const cached = Math.min(inputTokens, restoredCache);
  return { inputTokens, cachedInputTokens: cached, outputTokens };
}

/** 연결도 못 맺었다고 확실한 오류 코드 — 요청이 회사에 닿지 않았다(DNS·연결 거절·연결 시한·인증서) */
const PRE_SEND_CODES = new Set([
  'ENOTFOUND', 'EAI_AGAIN', 'EAI_FAIL', 'ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH', 'EHOSTDOWN', 'ENETDOWN',
  'UND_ERR_CONNECT_TIMEOUT', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'HOSTNAME_MISMATCH',
]);
/**
 * 인증서 검증 오류 묶음(OpenSSL UNABLE_TO_…·CERT_…, Node ERR_TLS_CERT_…) — 요청 전에 끝난다.
 * ⚠️ ERR_SSL_·ERR_TLS_ 전체는 넣지 않는다 — 보낸 뒤 응답을 기다리다 나는 TLS 레코드 오류도 있다(관리자센터 21R)
 */
const PRE_SEND_PREFIXES = ['UNABLE_TO_', 'CERT_', 'ERR_TLS_CERT_'];

/**
 * 요청을 보내기 전에 실패했다고 확실한가 — 오류와 그 원인 사슬(`cause`)의 코드로 본다. 확실하면 세지 않고,
 * 모르면(연결 뒤 끊김 등) 오래 걸린 호출만 회사가 받아 청구했다고 보고 어림한다(코덱스 시험관리 10R).
 * @param error - 던져진 오류
 * @returns 보내기 전 실패면 true
 */
export function failedBeforeSend(error: unknown): boolean {
  let at: unknown = error;
  for (let depth = 0; depth < 5 && isRecord(at); depth++) {
    if (at.name === 'RequestNotSentError') return true;
    // 연결을 맺은 뒤의 오류라고 아는 쪽(longFetch)이 표시했으면 코드와 상관없이 보냈을 수 있다(코덱스 12R)
    if (at.requestMaybeSent === true) return false;
    // 여러 주소에 연결하다 실패한 AggregateError 는 바깥 코드(첫 하위 오류의 복사일 수 있다)보다 하위 오류를 먼저 —
    // 모두 연결 전 실패일 때만(관리자센터 23·24R)
    if (Array.isArray(at.errors) && at.errors.length > 0) return at.errors.every(failedBeforeSend);
    // TCP 연결 단계의 시한(syscall connect) — 응답 대기 중 시한과 가른다(관리자센터 22R)
    if (at.code === 'ETIMEDOUT' && at.syscall === 'connect') return true;
    const code = typeof at.code === 'string' ? at.code : '';
    if (PRE_SEND_CODES.has(code) || PRE_SEND_PREFIXES.some(prefix => code.startsWith(prefix))) return true;
    at = at.cause;
  }
  return false;
}
