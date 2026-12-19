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
    res = await authFetch('/api/ai/draft', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ task: opts.task, prompt: opts.prompt, images: opts.images ?? [] }),
      signal,
    });
  } catch {
    if (opts.signal?.aborted) throw new AiError('cancelled');
    if (timeout.aborted) throw new AiError('timeout');
    throw new AiError('provider_unavailable');
  }
  const json: unknown = await res.json().catch(() => null);
  if (opts.signal?.aborted) throw new AiError('cancelled');
  // 본문을 읽다 시한이 지났으면 json 이 null 이다 — 서버 오류(provider_unavailable)로 읽지 않는다
  if (json === null && timeout.aborted) throw new AiError('timeout');
  const body = json && typeof json === 'object' && !Array.isArray(json) ? json as Record<string, unknown> : {};
  if (res.ok && typeof body.raw === 'string') {
    return { raw: body.raw, model: typeof body.model === 'string' ? body.model : '' };
  }
  if (res.status === 401) throw new AiError('login_expired');
  const code = isAiErrorCode(body.error) ? body.error : codeWithoutBody(res);
  const message = typeof body.message === 'string' && body.message ? body.message : undefined;
  throw new AiError(code, message);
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
 * 우리 코드가 없는 응답(Vercel 이 직접 답한 글·HTML)의 코드 — 본문이 너무 크면 413, 함수 상한을 넘으면 504.
 * @param res - 응답
 * @returns 오류 코드
 */
function codeWithoutBody(res: Response): AiErrorCode {
  if (res.ok) return 'invalid_output';
  if (res.status === 413) return 'context_exceeded';
  if (res.status === 504) return 'timeout';
  return 'provider_unavailable';
}
