// 학원 AI 초안 — 작업 하나를 학원 키로 두 회사 중 하나에 부른다(2026-12-18).
//
// 전에는 브라우저가 선생님 PC 의 코덱스 브릿지(ws://127.0.0.1)에 직접 물었다. 이제 선생님은 아무것도
// 설치하지 않고, 이 서버가 작업표(TASK_RUN)대로 부른다. 한도·기록은 관리자센터 사용량 창구가 맡는다.
//
// 차례: 로그인 → 기능 게이트 → 본문 검사 → 한도 확인(실패 = 막음) → 호출 → 기록(응답 앞, after 에도 걸어 둠) → `{ raw, model }`.
// upstream 원문은 내보내지 않는다 — 실패는 `{ error: 코드, message? }` 뿐(message 는 한도 안내만).

import { NextRequest, NextResponse, after } from 'next/server';
import { requireSession } from '@/lib/require-session';
import { isFeatureEnabled } from '@/lib/ai/flags';
import { AI_TASK_GATE, aiTaskTimeoutMs } from '@/lib/ai/tasks';
import type { AiErrorCode } from '@/lib/ai/types';
import { callClaude } from '@/lib/ai/server/anthropic';
import type { AiCallResult } from '@/lib/ai/server/callTypes';
import { MAX_DRAFT_BODY_CHARS, parseDraftRequest } from '@/lib/ai/server/draftRequest';
import { callOpenAi } from '@/lib/ai/server/openai';
import { TASK_RUN, usageFeatureOf } from '@/lib/ai/server/tasks';
import { checkUsage, recordUsage } from '@/lib/ai/server/usageIntake';

// Vercel Pro + Fluid compute 의 상한(800초) — vercel.json 에 fluid 를 적어 둔다. 프린트 3쪽 묶음 읽기가
// 예전 코덱스 경로 예산(90초 + 쪽마다 120초 = 450초)을 써야 해서 300초로는 모자란다.
export const maxDuration = 800;

/** 오류 코드 → HTTP 상태 */
const STATUS: Partial<Record<AiErrorCode, number>> = {
  feature_disabled: 403,
  access_denied: 403,
  request_rejected: 400,
  context_exceeded: 413,
  usage_limit_exceeded: 429,
  academy_credit_exhausted: 402,
  // 멈춰야 하는 까닭은 저마다 상태를 둔다 — 본문을 잃어도 화면이 상태로 되살린다(draftClient, 코덱스 29R)
  unauthorized: 424,
  sensitive_input_rejected: 422,
  provider_rate_limited: 425,
  timeout: 504,
  cancelled: 499,
  invalid_output: 502,
};

function fail(code: AiErrorCode, message?: string): NextResponse {
  return NextResponse.json({ error: code, ...(message ? { message } : {}) }, { status: STATUS[code] ?? 503 });
}

/**
 * POST /api/ai/draft
 * @param request - `{ task, prompt, images? }`
 * @returns `{ raw, model }` 또는 `{ error, message? }`
 */
export async function POST(request: NextRequest) {
  const session = await requireSession(request);
  if (!session.ok) return session.response;

  const text = await request.text().catch(() => null);
  if (text === null) return fail('request_rejected');
  if (text.length > MAX_DRAFT_BODY_CHARS) return fail('context_exceeded');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return fail('request_rejected');
  }
  const req = parseDraftRequest(body);
  if ('error' in req) return fail(req.error);
  if (!isFeatureEnabled(AI_TASK_GATE[req.task])) return fail('feature_disabled');

  const run = TASK_RUN[req.task];
  const userId = session.user.id;
  const allowed = await checkUsage({ userId, provider: run.provider, feature: usageFeatureOf(req.task), model: run.model });
  if (!allowed.ok) return fail(allowed.code, allowed.message);

  const call = run.provider === 'claude' ? callClaude : callOpenAi;
  const callPromise: Promise<AiCallResult> = call({
    model: run.model,
    prompt: req.prompt,
    schemaName: req.task,
    schema: run.schema,
    images: req.images,
    effort: run.effort,
    maxOutputTokens: run.maxOutputTokens,
    timeoutMs: aiTaskTimeoutMs(req.task, req.images.length),
    signal: request.signal,
  });
  // 쓴 토큰은 성공·실패와 상관없이 센다. 기록 약속은 호출을 기다리기 **전에** 만들고 after() 에 건다 —
  // 브라우저가 취소해 응답이 끊겨도 기록이 등록돼 있다. 그리고 응답 **앞에서** 기록을 기다린다 —
  // 프린트 읽기처럼 응답을 받자마자 다음 묶음을 부르면, 기록이 늦어 다음 check 가 한도를 못 본다(코덱스 리뷰).
  // 원가는 관리자센터가 센다 — 답한 모델(answeredModel)이 다르면 부른 모델·답한 모델 중 비싼 쪽 단가로.
  const recorded = callPromise.then(async result => {
    if (!result.usage) return;
    await recordUsage({
      userId, provider: run.provider, feature: usageFeatureOf(req.task), model: result.model,
      answeredModel: result.answeredModel, usage: result.usage, status: result.ok ? 'completed' : 'failed',
      counted: allowed.counted,
    });
  }).catch(() => undefined);
  after(() => recorded);

  const result = await callPromise;
  await recorded;

  if (!result.ok) return fail(result.code);
  return NextResponse.json({ raw: result.text, model: result.answeredModel ?? result.model });
}
