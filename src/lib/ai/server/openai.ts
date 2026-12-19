// OpenAI Responses API 호출 — 서버 전용(학원 키). SDK 없이 fetch 로.
//
// 원본: ara-system `app/lib/ai/openai/client.ts`(2026-12-18). 원가 계산만 뺐다 — 토큰 수를 관리자센터
// 사용량 창구로 보내 그쪽 단가표가 센다(usageIntake.ts).
//
// 지켜야 할 것
//   · 키·upstream 원문은 브라우저로도 로그로도 안 나간다 — 실패는 AiErrorCode 로만 좁힌다.
//   · `store: false` — OpenAI 쪽에 대화를 남기지 않는다.
//   · 도구 없음 — 프롬프트와 첨부 이미지만 읽고 정해진 JSON 모양으로만 답한다.
//   · 실패해도 OpenAI 가 토큰을 썼으면(usage) 돌려준다 — 한도 계산에 넣어야 한다.

import type { AiErrorCode } from '../types';
import { BodyInterruptedError, longFetch } from './longFetch';
import {
  answeredModelOf, failedBeforeSend, fillUsage, fullUsage, tokenCount, totalCount, type ReportedTokens,
  CANCEL_GRACE_MS, estimateAbandonedUsage, isRecord, detailCount, fromTotal,
  type AiCallRequest, type AiCallResult, type TokenUsage,
} from './callTypes';

const RESPONSES_URL = 'https://api.openai.com/v1/responses';

/** strict 모드가 받지 않는 글자 수 키워드 — 길이는 화면의 파서가 그대로 본다 */
const UNSUPPORTED_KEYS = new Set(['minLength', 'maxLength']);

/**
 * Responses API 요청 본문.
 * @param req - 호출 요청
 * @returns JSON 으로 보낼 본문
 */
export function requestBody(req: AiCallRequest): Record<string, unknown> {
  const content: Record<string, unknown>[] = [{ type: 'input_text', text: req.prompt }];
  for (const url of req.images ?? []) content.push({ type: 'input_image', image_url: url, detail: 'high' });
  return {
    model: req.model,
    input: [{ role: 'user', content }],
    reasoning: { effort: req.effort },
    max_output_tokens: req.maxOutputTokens,
    text: { format: { type: 'json_schema', name: req.schemaName, schema: toApiSchema(req.schema), strict: true } },
    store: false,
  };
}

/**
 * 보낼 스키마에서 strict 모드가 거절하는 키워드만 뺀 사본(원본은 파서가 쓰므로 건드리지 않는다).
 * @param node - 스키마
 * @returns 사본
 */
export function toApiSchema(node: unknown): Record<string, unknown> {
  return stripUnsupported(node) as Record<string, unknown>;
}

function stripUnsupported(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripUnsupported);
  if (!isRecord(node)) return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (UNSUPPORTED_KEYS.has(key) && typeof value === 'number') continue;
    out[key] = stripUnsupported(value);
  }
  // 뺀 글자 상한은 설명으로 모델에게 알린다 — 강제는 못 해도 넘치는 일을 줄인다
  if (typeof node.maxLength === 'number') {
    const hint = `${node.maxLength}자 이내`;
    out.description = typeof node.description === 'string' && node.description ? `${node.description} (${hint})` : hint;
  }
  return out;
}

/**
 * Responses API 한 번. 키가 없으면 provider_unavailable.
 * @param req - 호출 요청
 * @returns 결과(실패해도 쓴 토큰이 있으면 usage)
 */
export async function callOpenAi(req: AiCallRequest): Promise<AiCallResult> {
  const model = req.model;
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) {
    console.error('[ai/openai] OPENAI_API_KEY 가 없다');
    // 키가 없으면 잘못된 키와 같다 — 잠깐 안 됨으로 보면 일괄 읽기가 끝까지 보낸다(코덱스 23R)
    return { ok: false, code: 'unauthorized', model, usage: null };
  }
  if (req.signal?.aborted) return { ok: false, code: 'cancelled', model, usage: null };
  const timeout = AbortSignal.timeout(req.timeoutMs);
  const startedAt = Date.now();
  const signal = req.signal ? AbortSignal.any([req.signal, timeout]) : timeout;
  try {
    // 기본 fetch 는 응답 머리를 300초까지만 기다린다 — 450초 시험지 읽기는 longFetch 로(시한은 signal 하나)
    const res = await (req.fetchImpl ?? longFetch)(RESPONSES_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify(requestBody(req)),
      signal,
    });
    const json: unknown = await res.json().catch(() => null);
    const aborted = req.signal?.aborted || timeout.aborted;
    // 오류 머리면 상태로 까닭을 먼저 고른다 — 한도·크레딧·권한을 취소·시한으로 뭉개면 일괄 읽기가 안 멈춘다
    if (!res.ok) {
      const code = httpErrorCode(res.status, json);
      if (aborted && code === 'provider_unavailable') {
        return { ok: false, code: req.signal?.aborted ? 'cancelled' : 'timeout', model, usage: null };
      }
      return { ok: false, code, model, usage: null };
    }
    if (aborted) return afterAbort(req.signal?.aborted ? 'cancelled' : 'timeout', json, req, Date.now() - startedAt);
    // 200 인데 본문을 못 읽었으면(읽는 중 연결 끊김) OpenAI 는 다 만들고 청구했다 — 어림으로라도 센다
    if (json === null) {
      return { ok: false, code: 'invalid_output', model, usage: estimateAbandonedUsage(req, Date.now() - startedAt) };
    }
    // 2xx 인데 토큰이 안 적혔으면(실패도, 성공도) OpenAI 는 만든 만큼 청구했다 — 결과·응답 모델은 지키고 어림으로 센다(코덱스 7·8R)
    return countedOrEstimated(readResponse(json, model), json, req, Date.now() - startedAt);
  } catch (error: unknown) {
    const elapsed = Date.now() - startedAt;
    // 머리를 받은 뒤 끊겼으면 상태가 셀지를 정한다 — 2xx 면 OpenAI 는 다 만들고 청구했고, 아니면 만든 것이 없다
    const status = error instanceof BodyInterruptedError ? error.status : null;
    const paid = status !== null && status >= 200 && status < 300;
    const unpaid = status !== null && !paid;
    // 오류 머리를 받은 뒤 끊겼으면 상태로 까닭을 먼저 고른다(취소·시한이어도 401·크레딧 소진은 그대로 알린다)
    if (unpaid && status !== null) {
      const code = httpErrorCode(status, null);
      if (code !== 'provider_unavailable') return { ok: false, code, model, usage: null };
    }
    // 연결도 못 맺고 끝났으면(DNS·연결 거절·연결 중 취소·시한) 요청이 닿지 않았다 — 오래 걸렸어도 세지 않는다(코덱스 10·11R)
    const notSent = status === null && failedBeforeSend(error);
    if (req.signal?.aborted) {
      // 보내자마자 취소했으면(연결 중) OpenAI 가 받지도 않았을 가능성이 크다 — 세지 않는다
      if (unpaid || notSent || (!paid && elapsed < CANCEL_GRACE_MS)) return { ok: false, code: 'cancelled', model, usage: null };
      return abandoned('cancelled', req, elapsed);
    }
    if (timeout.aborted) {
      return unpaid || notSent ? { ok: false, code: 'timeout', model, usage: null } : abandoned('timeout', req, elapsed);
    }
    if (paid) return { ok: false, code: 'invalid_output', model, usage: estimateAbandonedUsage(req, elapsed) };
    console.error('[ai/openai] 요청 실패', error instanceof Error ? error.name : '');
    // 머리 없이 끊겼는데 보낸 지 오래면 OpenAI 가 받아 만들고 청구했을 수 있다 — 시한과 같게 어림으로 센다.
    // 금방 실패했으면(연결·DNS) 받지도 않았다(취소 유예와 같은 기준, 코덱스 9R)
    // 연결도 못 맺은 것이 확실하면(DNS·연결 거절·연결 시한) 오래 걸렸어도 세지 않는다(코덱스 10R)
    if (status === null && !notSent && elapsed >= CANCEL_GRACE_MS) return abandoned('provider_unavailable', req, elapsed);
    return { ok: false, code: 'provider_unavailable', model, usage: null };
  }
}

function afterAbort(code: 'cancelled' | 'timeout', json: unknown, req: AiCallRequest, elapsedMs: number): AiCallResult {
  if (json === null) return abandoned(code, req, elapsedMs);
  // 본문을 다 받은 뒤(읽는 끝자락)에 시한·취소가 걸렸으면 다 만든 결과다 — 버리지 않는다
  const done = readResponse(json, req.model);
  if (done.ok) return countedOrEstimated(done, json, req, elapsedMs);
  // 실패여도 응답에 적힌 모델(answeredModel)·토큰은 지킨다 — 까닭만 취소·시한으로.
  // 토큰이 없어 어림으로 셀 때도 답한 모델을 실어 관리자센터가 비싼 쪽 단가로 세게(관리자센터 코덱스 10R)
  return done.usage ? { ...done, code } : abandoned(code, req, elapsedMs, done.answeredModel, readTokens(json));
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

/**
 * HTTP 오류 → 우리 코드. 원문 메시지는 로그에도 남기지 않는다(키 일부가 섞여 오는 경우가 있다).
 * @param status - HTTP 상태
 * @param body - 오류 본문
 * @returns 오류 코드
 */
export function httpErrorCode(status: number, body: unknown): AiErrorCode {
  const result = classifyHttp(status, body);
  // 제공사가 보낸 code·type 글자는 검증할 수 없어 로그에 옮기지 않는다 — 상태와 우리 코드만(시험관리 18R)
  console.error('[ai/openai] HTTP', status, result);
  return result;
}

/** httpErrorCode 의 판정 본체 — 로그 없이 */
function classifyHttp(status: number, body: unknown): AiErrorCode {
  const err = isRecord(body) && isRecord(body.error) ? body.error : {};
  const code = typeof err.code === 'string' ? err.code : '';
  const type = typeof err.type === 'string' ? err.type : '';
  // 404 는 학원 키에 작업표 모델 권한이 없을 때(model_not_found) — 잠깐 안 됨으로 보면 일괄 읽기가 끝까지 보낸다(코덱스 22R)
  if (status === 401 || status === 403 || status === 404) return 'unauthorized';
  // 크레딧 소진이 아닌 429(속도 제한·본문을 못 읽음)도 멈추는 코드다 — 곧바로 다시 보내도 같고, 본문이 끊긴 429 는
  // 크레딧 소진일 수도 있다(코덱스 30R)
  if (status === 429) {
    return /insufficient_quota|credit_balance|billing/.test(`${code} ${type}`) ? 'academy_credit_exhausted' : 'provider_rate_limited';
  }
  if (status === 413) return 'context_exceeded';
  if (status === 400) return /context_length|too_large|max_tokens/.test(code) ? 'context_exceeded' : 'request_rejected';
  return 'provider_unavailable';
}

/**
 * 성공 응답 → 마지막 output_text. 출력 상한에 잘렸으면 context_exceeded, 그 밖의 미완성·거절이면
 * invalid_output — 그래도 쓴 토큰은 센다.
 * @param json - 응답 본문
 * @param model - 부른 모델
 * @returns 결과
 */
export function readResponse(json: unknown, model: string): AiCallResult {
  const usage = readUsage(json);
  const answeredModel = isRecord(json) ? answeredModelOf(json.model, model) : undefined;
  const answered = answeredModel ? { answeredModel } : {};
  const fail = (code: AiErrorCode): AiCallResult => ({ ok: false, code, model, ...answered, usage });
  if (!isRecord(json)) return fail('invalid_output');
  if (json.status !== 'completed') {
    const details = isRecord(json.incomplete_details) ? json.incomplete_details : {};
    return fail(details.reason === 'max_output_tokens' ? 'context_exceeded' : 'invalid_output');
  }
  const output = Array.isArray(json.output) ? json.output : [];
  let text = '';
  for (const item of output) {
    if (!isRecord(item) || item.type !== 'message' || !Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (isRecord(part) && part.type === 'refusal') return fail('invalid_output');
      if (isRecord(part) && part.type === 'output_text' && typeof part.text === 'string') text = part.text;
    }
  }
  if (!text.trim()) return fail('invalid_output');
  return {
    ok: true, text, model, ...answered,
    usage: usage ?? { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 },
  };
}

function readUsage(json: unknown): TokenUsage | null {
  return fullUsage(readTokens(json));
}

function readTokens(json: unknown): ReportedTokens | null {
  if (!isRecord(json) || !isRecord(json.usage)) return null;
  const u = json.usage;
  const details = isRecord(u.input_tokens_details) ? u.input_tokens_details : {};
  const cached = detailCount(details.cached_tokens);
  const out = isRecord(u.output_tokens_details) ? u.output_tokens_details : {};
  const input = tokenCount(u.input_tokens);
  const output = tokenCount(u.output_tokens);
  const reasoning = detailCount(out.reasoning_tokens);
  // 한쪽만 빠졌으면 전체 합계에서 되살린다 — 시간 어림보다 정확하다(관리자센터 26R). 빼는 쪽은 하한(캐시·추론)을
  // 지킨 값만 — 모순이라 버려질 값으로 빼면 되살린 쪽이 부풀었다(관리자센터 27R)
  const sureInput = input !== null && input >= cached ? input : null;
  const sureOutput = output !== null && output >= reasoning ? output : null;
  return {
    // 모순인 쪽도 전체 합계와 확실한 반대쪽으로 되살린다(시험관리 17R)
    input: fromTotal(sureInput, sureOutput, u.total_tokens), cached, knownInput: cached,
    output: fromTotal(sureOutput, sureInput, u.total_tokens), knownOutput: reasoning,
    knownTotal: totalCount(u.total_tokens) ?? 0,
  };
}
