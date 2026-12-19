'use client';
// 학원 AI 초안 요청 — 브라우저 → 이 앱 서버(`/api/ai/draft`) → 두 회사 API(학원 키).
//
// 2026-12-18 선생님 PC 의 코덱스 브릿지(`codex/generateDraft.ts`)를 대신한다. 화면은 작업 이름과
// 프롬프트(+이미지)만 보낸다 — 모델·노력·출력 모양은 서버가 정한다(server/tasks.ts).
// 반환값은 예전처럼 **검증 전 원문 JSON 문자열**이다(파서·검수 흐름은 그대로).

import { authFetch } from '@/lib/auth-fetch';
import { isAiErrorCode } from './errors';
import { eitherSignal } from './any-signal';
import { aiTaskTimeoutMs, DRAFT_CLIENT_GRACE_MS, type AiTask } from './tasks';
import { AiError, type AiErrorCode } from './types';

/** 초안 요청 */
export type DraftOptions = {
  task: AiTask;
  prompt: string;
  /** 첨부 이미지 data URL(시험지·프린트 쪽) */
  images?: string[];
  /** 취소용 — 끊으면 서버도 회사 호출을 끊는다 */
  signal?: AbortSignal;
};

/** 초안 결과 */
export type DraftResult = { raw: string; model: string };

/**
 * 초안을 받아 온다.
 * @param opts - 작업·프롬프트·이미지·취소 신호
 * @returns 원문 JSON 문자열과 실제로 답한 모델
 * @throws AiError - 막힘·시간 초과·형식 오류 등(서버가 준 코드 그대로, 한도 안내는 message 에)
 */
export async function requestDraftWithModel(opts: DraftOptions): Promise<DraftResult> {
  if (opts.signal?.aborted) throw new AiError('cancelled');
  const timeout = AbortSignal.timeout(aiTaskTimeoutMs(opts.task, opts.images?.length ?? 0) + DRAFT_CLIENT_GRACE_MS);
  const signal = opts.signal ? eitherSignal(opts.signal, timeout) : timeout;
  let res: Response;
  try {
    // authFetch 는 fetch 전에 세션 확인·갱신을 신호 없이 기다린다 — 그 기다림도 취소·시한에 끝나게(코덱스 7R)
    res = await untilAborted(authFetch('/api/ai/draft', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ task: opts.task, prompt: opts.prompt, images: opts.images ?? [] }),
      signal,
    }), signal);
  } catch {
    if (opts.signal?.aborted) throw new AiError('cancelled');
    // 응답 머리를 못 받았다(화면 시한·연결 끊김) — 서버는 아직 호출하거나 사용량을 적는 중일 수 있다.
    // 서버의 504·'시간 초과' 와 같은 코드로 내면 일괄 읽기가 곧바로 다시 보내 앞 호출의 기록보다 먼저
    // 다음 한도 확인을 지나간다(코덱스 28R) — 따로 가르고 일괄 작업은 여기서 멈춘다(FATAL_CODES)
    throw new AiError('no_response');
  }
  const json: unknown = await res.json().catch(() => null);
  if (opts.signal?.aborted) throw new AiError('cancelled');
  const body = json && typeof json === 'object' && !Array.isArray(json) ? json as Record<string, unknown> : {};
  if (res.ok && typeof body.raw === 'string') {
    return { raw: body.raw, model: typeof body.model === 'string' ? body.model : '' };
  }
  if (res.status === 401) throw new AiError('login_expired');
  // 본문을 읽다 시한이 지났으면 json 이 null 이다 — 서버 오류(provider_unavailable)로 읽지 않는다.
  // 단 멈춰야 하는 상태(한도·크레딧·권한)의 머리를 받았으면 그 까닭이 먼저다(코덱스 29R — 시간 초과로 읽으면 일괄 읽기가 다시 보냈다)
  const lostBody = json === null && timeout.aborted && !STOP_STATUSES.has(res.status);
  const code = isAiErrorCode(body.error) ? body.error : lostBody ? 'timeout' : codeWithoutBody(res);
  const message = typeof body.message === 'string' && body.message ? body.message : undefined;
  throw new AiError(code, message);
}

/**
 * 약속을 신호가 끊기면 곧바로 거절로 끝낸다(약속 자체는 계속 돌 수 있다 — 늦은 결과·오류는 버린다).
 * @param promise - 기다릴 약속
 * @param signal - 취소·시한 신호
 * @returns 약속의 결과
 */
export function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  promise.catch(() => undefined);
  if (signal.aborted) return Promise.reject(new DOMException('aborted', 'AbortError'));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DOMException('aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => { signal.removeEventListener('abort', onAbort); resolve(value); },
      (error: unknown) => { signal.removeEventListener('abort', onAbort); reject(error); },
    );
  });
}

/**
 * 초안 원문만 받아 온다(예전 generateDraft 자리).
 * @param opts - 작업·프롬프트·이미지·취소 신호
 * @returns 원문 JSON 문자열
 */
export async function requestDraft(opts: DraftOptions): Promise<string> {
  return (await requestDraftWithModel(opts)).raw;
}

/**
 * 우리 라우트가 멈춰야 하는 까닭에 붙이는 상태 → 코드(`api/ai/draft/route.ts` 의 STATUS 와 같다).
 * 403 은 기능 꺼짐·권한 둘이라 권한으로 읽는다(둘 다 멈춘다).
 */
const STOP_STATUS_CODES: ReadonlyMap<number, AiErrorCode> = new Map<number, AiErrorCode>([
  [402, 'academy_credit_exhausted'],
  [403, 'access_denied'],
  [422, 'sensitive_input_rejected'],
  [424, 'unauthorized'],
  [429, 'usage_limit_exceeded'],
]);
const STOP_STATUSES: ReadonlySet<number> = new Set(STOP_STATUS_CODES.keys());

/**
 * 우리 코드를 못 읽은 응답(본문이 끊김 · Vercel 이 직접 답한 글·HTML)의 코드 — 멈춰야 하는 상태는 그 까닭,
 * 본문이 너무 크면 413, 함수 상한을 넘으면 504.
 * @param res - 응답
 * @returns 오류 코드
 */
function codeWithoutBody(res: Response): AiErrorCode {
  if (res.ok) return 'invalid_output';
  const stop = STOP_STATUS_CODES.get(res.status);
  if (stop) return stop;
  if (res.status === 413) return 'context_exceeded';
  if (res.status === 504) return 'timeout';
  return 'provider_unavailable';
}
