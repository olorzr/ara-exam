// 클로드 Messages API 호출 — 서버 전용(학원 키). 공식 SDK(@anthropic-ai/sdk)로 부른다.
//
// 원본: ara-system `app/lib/ai/anthropic/client.ts`(2026-12-18). 원가 계산만 뺐다(관리자센터가 센다).
//
// 지켜야 할 것(지피티 쪽 openai.ts 와 같다)
//   · 키·upstream 원문은 브라우저로도 로그로도 안 나간다 — 상태 코드·오류 종류만 남기고 AiErrorCode 로 좁힌다.
//   · 도구 없음 — 프롬프트와 첨부 이미지만 읽고 정해진 JSON 모양(structured outputs)으로만 답한다.
//   · 안전 문제로 거절하면 클로드 쪽이 다른 클로드 모델로 다시 답하게 한다(fallbacks 'default').
//   · 실패해도 토큰을 썼으면 돌려준다 — 한도 계산에 넣어야 한다.
//   · SDK 의 자동 재시도는 끈다(maxRetries 0) — 시한 안에서 한 번만.
//   · 비스트리밍이다. SDK 는 시한이 없으면 출력 상한이 큰 요청(10분 넘게 걸릴 것)을 거절하는데, 클라이언트에
//     시한(SDK_TIMEOUT_MS)을 주어 그 검사를 건너뛴다 — 출력 상한은 생각(adaptive) 몫까지 넉넉히(tasks.ts).
//   · 출력 상한에 잘리면(max_tokens) context_exceeded — 지피티의 max_output_tokens 와 같은 뜻.

import Anthropic from '@anthropic-ai/sdk';
import type { AiErrorCode } from '../types';
import {
  answeredModelOf, CANCEL_GRACE_MS, estimateAbandonedUsage, failedBeforeSend, fillUsage, fullUsage, isRecord, detailCount, tokenCount,
  UNRECOGNIZED_MODEL, MAX_CALL_TOKENS,
  type ReportedTokens,
  type AiCallRequest, type AiCallResult, type TokenUsage,
} from './callTypes';

/** 거절 대신 클로드가 고른 다른 모델로 다시 답하게 하는 베타(fallbacks: 'default' 는 이 값이 필요하다) */
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
/** SDK 시한 — 우리 signal 이 정하므로 그보다 길게. ⚠️ 빼면 SDK 가 큰 max_tokens 를 '스트리밍 필요' 로 거절한다 */
const SDK_TIMEOUT_MS = 600_000;

/**
 * 이번 호출의 요청이 회사에 닿았을 수 있는가 — SDK 는 연결 시한 같은 오류를 원인 코드 없이 다시 감싸므로
 * 감싸기 전에 fetch 계층에서 본다(코덱스 관리자센터 20R). 응답을 받았거나 보내기 전 실패가 아니면 true.
 */
type SendProbe = { maybeSent: boolean };

function probingFetch(base: typeof fetch, probe: SendProbe): typeof fetch {
  return (async (...args: Parameters<typeof fetch>) => {
    try {
      const res = await base(...args);
      probe.maybeSent = true;
      return res;
    } catch (error: unknown) {
      if (!failedBeforeSend(error)) probe.maybeSent = true;
      throw error;
    }
  }) as typeof fetch;
}

/**
 * SDK 자체 로그는 끈다 — ANTHROPIC_LOG=debug 가 켜지면 요청 본문(선생님 프롬프트·참고 글)과 제공사 원문 오류를
 * 그대로 찍는다. 오류는 이 파일이 코드로 좁혀 남긴다.
 */
const SDK_LOG_LEVEL = 'off';

/** 호출마다 새로 만든다(가볍다) — fetch 를 감싸 요청이 닿았는지 본다 */
function clientFor(key: string, probe: SendProbe, fetchImpl?: typeof fetch): Anthropic {
  const fetch = probingFetch(fetchImpl ?? globalThis.fetch, probe);
  // 트레이싱도 끈다 — logLevel 과 따로라, OpenTelemetry 수집기가 있으면 제공사 오류 글자·프롬프트를 span 에 남긴다(코덱스 27R)
  return new Anthropic({ apiKey: key, maxRetries: 0, timeout: SDK_TIMEOUT_MS, logLevel: SDK_LOG_LEVEL, openTelemetry: false, fetch });
}

/** 구조화 출력이 받지 않는 숫자·길이 제약 — 길이·개수는 화면의 파서가 그대로 본다 */
const UNSUPPORTED_KEYS = new Set([
  'minLength', 'maxLength', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'minItems', 'maxItems',
]);

/**
 * 보낼 스키마에서 클로드가 받지 않는 키워드만 뺀 사본.
 * @param node - 스키마
 * @returns 사본(뺀 상한은 description 으로 알린다)
 */
export function toClaudeSchema(node: unknown): Record<string, unknown> {
  return strip(node) as Record<string, unknown>;
}

function strip(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(strip);
  if (!isRecord(node)) return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (UNSUPPORTED_KEYS.has(key) && typeof value === 'number') continue;
    out[key] = strip(value);
  }
  const hints: string[] = [];
  if (typeof node.maxLength === 'number') hints.push(`${node.maxLength}자 이내`);
  if (typeof node.maxItems === 'number') hints.push(`최대 ${node.maxItems}개`);
  if (hints.length > 0) {
    const hint = hints.join(', ');
    out.description = typeof node.description === 'string' && node.description ? `${node.description} (${hint})` : hint;
  }
  return out;
}

const DATA_URL_RE = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/;

type ImageMedia = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
type ImageBlock = { type: 'image'; source: { type: 'base64'; media_type: ImageMedia; data: string } };

/**
 * data URL → 이미지 블록.
 * @param url - data URL(검증은 draft 라우트가 했다)
 * @returns 블록, 모양이 다르면 null
 */
export function imageBlock(url: string): ImageBlock | null {
  const hit = DATA_URL_RE.exec(url);
  if (!hit) return null;
  return { type: 'image', source: { type: 'base64', media_type: hit[1] as ImageMedia, data: hit[2] } };
}

/**
 * Messages API 요청 본문.
 * @param req - 호출 요청
 * @returns SDK 에 넘길 본문
 */
export function claudeRequestBody(req: AiCallRequest) {
  const images = (req.images ?? []).map(imageBlock).filter((b): b is ImageBlock => b !== null);
  return {
    model: req.model,
    max_tokens: req.maxOutputTokens,
    messages: [{ role: 'user' as const, content: [...images, { type: 'text' as const, text: req.prompt }] }],
    output_config: { effort: req.effort, format: { type: 'json_schema' as const, schema: toClaudeSchema(req.schema) } },
    betas: [FALLBACK_BETA],
    fallbacks: 'default' as const,
  };
}

/**
 * Messages API 한 번. 키가 없으면 unauthorized.
 * @param req - 호출 요청
 * @returns 결과(실패해도 쓴 토큰이 있으면 usage)
 */
export async function callClaude(req: AiCallRequest): Promise<AiCallResult> {
  const model = req.model;
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) {
    console.error('[ai/claude] ANTHROPIC_API_KEY 가 없다');
    // 키가 없으면 잘못된 키와 같다 — 잠깐 안 됨으로 보면 일괄 읽기가 끝까지 보낸다(코덱스 23R)
    return { ok: false, code: 'unauthorized', model, usage: null };
  }
  if (req.signal?.aborted) return { ok: false, code: 'cancelled', model, usage: null };
  const timeout = AbortSignal.timeout(req.timeoutMs);
  const startedAt = Date.now();
  const probe: SendProbe = { maybeSent: false };
  const signal = req.signal ? AbortSignal.any([req.signal, timeout]) : timeout;
  try {
    // 본문은 직접 읽는다 — 읽는 사이 끊기면 다 만든(청구된) 결과인지 가를 수 있게
    const res = await clientFor(key, probe, req.fetchImpl).beta.messages
      .create(claudeRequestBody(req), { signal })
      .asResponse();
    const json: unknown = await res.json().catch(() => null);
    const elapsed = Date.now() - startedAt;
    if (req.signal?.aborted || timeout.aborted) {
      const code = req.signal?.aborted ? 'cancelled' : 'timeout';
      if (json === null) return abandoned(code, req, elapsed);
      const done = readClaudeMessage(json, model);
      // 다 받은 결과면 버리지 않는다. 실패 결과면 쓴 토큰은 남기고 까닭은 취소·시한으로(지피티 afterAbort 와 같다)
      if (done.ok) return countedOrEstimated(done, json, req, elapsed);
      // 토큰이 없어 어림으로 셀 때도 답한 모델(대체 모델)을 실어 관리자센터가 비싼 쪽 단가로 세게(코덱스 7R)
      return done.usage ? { ...done, code } : abandoned(code, req, elapsed, done.answeredModel, readTokens(json));
    }
    if (json === null) return { ok: false, code: 'invalid_output', model, usage: estimateAbandonedUsage(req, elapsed) };
    // 2xx 인데 토큰이 안 적혔으면(실패도, 성공도) 만든 만큼 청구됐다 — 결과·응답 모델은 지키고 어림으로 센다(지피티와 같다)
    return countedOrEstimated(readClaudeMessage(json, model), json, req, elapsed);
  } catch (error: unknown) {
    // 오류 머리(상태)를 받았으면 클로드는 만든 것이 없다 — 취소·시한이어도 세지 않는다(까닭만 취소·시한)
    const byStatus = error instanceof Anthropic.APIError && typeof error.status === 'number'
      ? claudeErrorCode(error.status, error.type, error.message) : null;
    if (byStatus !== null && (req.signal?.aborted || timeout.aborted)) {
      // 상태로 고른 까닭이 한도·크레딧·권한이면 그대로 알린다(일괄 읽기가 멈추게) — '잠깐 안 됨' 만 취소·시한으로
      if (byStatus !== 'provider_unavailable') return { ok: false, code: byStatus, model, usage: null };
      return { ok: false, code: req.signal?.aborted ? 'cancelled' : 'timeout', model, usage: null };
    }
    // 요청이 회사에 닿지 않은 것이 확실하면(연결 전 실패) 취소·시한이어도 세지 않는다
    if (req.signal?.aborted) {
      const elapsed = Date.now() - startedAt;
      if (!probe.maybeSent || elapsed < CANCEL_GRACE_MS) return { ok: false, code: 'cancelled', model, usage: null };
      return abandoned('cancelled', req, elapsed);
    }
    if (timeout.aborted) return probe.maybeSent ? abandoned('timeout', req, Date.now() - startedAt) : { ok: false, code: 'timeout', model, usage: null };
    if (byStatus !== null) return { ok: false, code: byStatus, model, usage: null };
    console.error('[ai/claude] 요청 실패', error instanceof Error ? error.name : '');
    // 머리 없이 끊겼는데 보낸 지 오래면 클로드가 받아 만들고 청구했을 수 있다 — 시한과 같게 어림(지피티와 같다, 코덱스 9R)
    const elapsed = Date.now() - startedAt;
    if (probe.maybeSent && elapsed >= CANCEL_GRACE_MS) return abandoned('provider_unavailable', req, elapsed);
    return { ok: false, code: 'provider_unavailable', model, usage: null };
  }
}

/** 응답에 토큰 수가 (다) 없으면 결과는 그대로 두고 빠진 칸만 어림으로 채운다(코덱스 9R) */
function countedOrEstimated(done: AiCallResult, json: unknown, req: AiCallRequest, elapsedMs: number): AiCallResult {
  const tokens = readTokens(json);
  return fullUsage(tokens) ? done : { ...done, usage: fillUsage(tokens, estimateAbandonedUsage(req, elapsedMs)) };
}

function abandoned(
  code: AiErrorCode, req: AiCallRequest, elapsedMs: number, answeredModel?: string, reported: ReportedTokens | null = null,
): AiCallResult {
  const answered = answeredModel ? { answeredModel } : {};
  return { ok: false, code, model: req.model, ...answered, usage: fillUsage(reported, estimateAbandonedUsage(req, elapsedMs)) };
}

/** 크레딧이 모자라면 402 billing_error 말고도 400 'credit balance is too low' 로 알린다 */
const LOW_CREDIT = /credit balance/i;
/** 입력이 문맥 창을 넘으면 400 invalid_request_error 'prompt is too long' 으로 알린다 */
const TOO_LONG = /prompt is too long|too many tokens|context window/i;

/**
 * HTTP 오류 → 우리 코드. 원문 메시지는 크레딧 부족·너무 긴 입력 판정에만 쓰고 어디에도 옮기지 않는다.
 * @param status - HTTP 상태
 * @param type - 오류 종류
 * @param message - 원문(판정에만)
 * @returns 오류 코드
 */
export function claudeErrorCode(status: number, type: string | null | undefined, message?: string): AiErrorCode {
  const result = classifyClaude(status, type, message);
  // 제공사가 보낸 code·type 글자는 검증할 수 없어 로그에 옮기지 않는다 — 상태와 우리 코드만(시험관리 18R)
  console.error('[ai/claude] HTTP', status, result);
  return result;
}

/** claudeErrorCode 의 판정 본체 — 로그 없이 */
function classifyClaude(status: number, type: string | null | undefined, message?: string): AiErrorCode {
  const lowCredit = typeof message === 'string' && LOW_CREDIT.test(message);
  // 404 는 학원 키로 그 모델을 못 쓸 때(not_found_error) — 멈추는 코드로(코덱스 22R)
  if (status === 401 || status === 403 || status === 404) return 'unauthorized';
  if (status === 402 || type === 'billing_error' || lowCredit) return 'academy_credit_exhausted';
  // 속도 제한(rate_limit_error)은 멈추는 코드 — 지피티와 같다(코덱스 30R)
  if (status === 429) return 'provider_rate_limited';
  if (status === 413) return 'context_exceeded';
  if (status === 400 && typeof message === 'string' && TOO_LONG.test(message)) return 'context_exceeded';
  if (status === 400) return 'request_rejected';
  return 'provider_unavailable';
}

/**
 * 성공 응답 → 마지막 text 블록. 거절이면 request_rejected, 문맥 창·출력 상한을 넘쳤으면 context_exceeded,
 * 그 밖의 미완성은 invalid_output — 그래도 쓴 토큰은 센다.
 * @param json - 응답 본문
 * @param requestedModel - 부른 모델
 * @returns 결과(다른 모델이 답했으면 answeredModel)
 */
export function readClaudeMessage(json: unknown, requestedModel: string): AiCallResult {
  const answeredModel = answeredModelOf(servedModelOf(json), requestedModel);
  const answered = answeredModel ? { answeredModel } : {};
  const usage = readUsage(json);
  const fail = (code: AiErrorCode): AiCallResult => ({ ok: false, code, model: requestedModel, ...answered, usage });
  if (!isRecord(json)) return fail('invalid_output');
  if (json.stop_reason === 'refusal') return fail('request_rejected');
  if (json.stop_reason === 'model_context_window_exceeded' || json.stop_reason === 'max_tokens') return fail('context_exceeded');
  if (json.stop_reason !== 'end_turn') return fail('invalid_output');
  const blocks = Array.isArray(json.content) ? json.content : [];
  let text = '';
  for (const block of blocks) {
    if (isRecord(block) && block.type === 'text' && typeof block.text === 'string') text = block.text;
  }
  if (!text.trim()) return fail('invalid_output');
  return {
    ok: true, text, model: requestedModel, ...answered,
    usage: usage ?? { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 },
  };
}

/**
 * 실제로 답한 모델. 서버 쪽 대체(fallbacks)로 다른 모델이 답했으면 `usage.iterations` 의 `fallback_message`
 * 항목이 그 모델을 적는다 — 맨 위 `model` 은 부른 모델일 수 있다(SDK `BetaFallbackMessageIterationUsage`, 코덱스 8R).
 * @param json - 응답 본문
 * @returns 답한 모델(모르면 맨 위 model)
 */
function servedModelOf(json: unknown): unknown {
  if (!isRecord(json)) return undefined;
  const iterations = isRecord(json.usage) && Array.isArray(json.usage.iterations) ? json.usage.iterations : [];
  const fallback = iterations.filter((it): it is Record<string, unknown> => isRecord(it) && it.type === 'fallback_message').at(-1);
  if (fallback && fallback.model != null) return fallback.model;
  // 시도별 기록이 빠졌으면 본문의 마지막 fallback 블록이 넘겨받은 모델(to.model)을 적는다(관리자센터 28R)
  const blocks = Array.isArray(json.content) ? json.content : [];
  const hop = blocks.filter((b): b is Record<string, unknown> => isRecord(b) && b.type === 'fallback').at(-1);
  // 시도별 기록이 대체를 확인했는데 모델을 못 읽으면 부른 모델로 돌아가지 않는다(관리자센터 30R)
  if (!hop) return fallback ? UNRECOGNIZED_MODEL : json.model;
  // 마지막 블록의 넘겨받은 모델을 못 읽으면 앞 단계 모델로 내려가지 않고 '모름' — 가장 비싸게 센다(관리자센터 29R)
  return isRecord(hop.to) && hop.to.model != null ? hop.to.model : UNRECOGNIZED_MODEL;
}

/** 클로드 usage 의 input_tokens 는 캐시를 뺀 값이다 — 지피티처럼 '캐시 포함 전체'로 맞춘다 */
function readUsage(json: unknown): TokenUsage | null {
  return fullUsage(readTokens(json));
}

function readTokens(json: unknown): ReportedTokens | null {
  if (!isRecord(json) || !isRecord(json.usage)) return null;
  const u = json.usage;
  const input = tokenCount(u.input_tokens);
  // 맨 위 캐시 칸이 빠졌으면 시도별 기록(압축 빼고)에서 — 빠진 채 입력 합계를 확정하면 캐시 몫이 통째로 빠진다(관리자센터 24R)
  const cacheRead = tokenCount(u.cache_read_input_tokens) ?? iterationDetail(u.iterations, it => detailCount(it.cache_read_input_tokens));
  // 캐시 만들기 합계가 빠졌거나 TTL별 내역(usage.cache_creation)보다 작으면 내역·시도별 기록 중 큰 쪽(시험관리 15R·관리자센터 33R)
  const createTotal = createdWithin(tokenCount(u.cache_creation_input_tokens), u.cache_creation);
  const cacheCreate = createTotal ?? Math.max(ttlCreation(u.cache_creation), iterationDetail(u.iterations, iterationCreated));
  // 압축 시도의 토큰은 맨 위 usage 칸에 들지 않는다(SDK BetaIterationsUsage) — 늘 더한다(시험관리 19R)
  const compact = compactionUsage(u.iterations);
  const knownInput = cacheCreate + cacheRead + compact.cached + compact.created;
  const output = tokenCount(u.output_tokens);
  return {
    input: input === null ? null : input + compact.plain + knownInput,
    cached: cacheRead + compact.cached,
    knownInput,
    // 더한 출력이 창구 상한을 넘으면 상한으로 — 넘긴 채 보내면 기록 전체가 400 으로 버려진다(관리자센터 31R·시험관리 20R)
    output: output === null ? null : Math.min(MAX_CALL_TOKENS, output + compact.output),
    knownOutput: detailCount(isRecord(u.output_tokens_details) ? u.output_tokens_details.thinking_tokens : null) + compact.output,
    floor: iterationFloor(u.iterations),
  };
}

/** 압축 시도들의 토큰 합 — 맨 위 칸에 없는 몫(일반 입력·캐시 읽기·캐시 만들기·출력) */
function compactionUsage(iterations: unknown): { plain: number; cached: number; created: number; output: number } {
  const sum = { plain: 0, cached: 0, created: 0, output: 0 };
  if (!Array.isArray(iterations)) return sum;
  for (const it of iterations) {
    if (!isRecord(it) || it.type !== 'compaction') continue;
    sum.plain += detailCount(it.input_tokens);
    sum.cached += detailCount(it.cache_read_input_tokens);
    sum.created += iterationCreated(it);
    sum.output += detailCount(it.output_tokens);
  }
  return sum;
}

/** 캐시 만들기 TTL별 내역(5분·1시간) 합 — 칸이 없으면 0 */
function ttlCreation(detail: unknown): number {
  if (!isRecord(detail)) return 0;
  return detailCount(detail.ephemeral_5m_input_tokens) + detailCount(detail.ephemeral_1h_input_tokens);
}

/** 시도 하나의 캐시 만들기 — 합계 칸이 없거나 TTL별 내역보다 작으면 그 내역(관리자센터 28·33R) */
function iterationCreated(it: Record<string, unknown>): number {
  return createdWithin(tokenCount(it.cache_creation_input_tokens), it.cache_creation) ?? ttlCreation(it.cache_creation);
}

/** 캐시 만들기 합계 — 같은 usage 의 TTL별 내역 합보다 작으면 모순이라 빠진 것(null)으로 본다(관리자센터 33R) */
function createdWithin(total: number | null, detail: unknown): number | null {
  return total !== null && total >= ttlCreation(detail) ? total : null;
}

/** 압축이 아닌 시도의 세부 칸 합 — 맨 위 캐시 칸이 빠졌을 때만 쓴다(관리자센터 24R) */
function iterationDetail(iterations: unknown, read: (it: Record<string, unknown>) => number): number {
  if (!Array.isArray(iterations)) return 0;
  return iterations.reduce((sum: number, it: unknown) => isRecord(it) && it.type !== 'compaction' ? sum + read(it) : sum, 0);
}

/** 시도별(대체·압축) 토큰 합 — 맨 위 합계가 빠졌을 때 어림의 하한(관리자센터 22R) */
function iterationFloor(iterations: unknown): NonNullable<ReportedTokens['floor']> {
  const floor = { input: 0, cached: 0, created: 0, output: 0 };
  if (!Array.isArray(iterations)) return floor;
  for (const it of iterations) {
    if (!isRecord(it)) continue;
    const created = iterationCreated(it);
    floor.input += detailCount(it.input_tokens) + created + detailCount(it.cache_read_input_tokens);
    floor.cached += detailCount(it.cache_read_input_tokens);
    floor.created += created;
    floor.output += detailCount(it.output_tokens);
  }
  return floor;
}
