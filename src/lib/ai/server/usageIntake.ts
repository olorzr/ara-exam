// 관리자센터 AI 사용량 창구(`/api/integrations/ai-usage`) 호출 — 서버 전용.
//
// 한도·기록·단가·80·100% 알림은 관리자센터 한 곳이 맡는다(두 시스템의 선생님 호출이 같은 한도를 같이 쓴다).
// 인증은 다른 인테이크와 같은 서버 간 비밀(ARA_SYSTEM_INTAKE_URL · ARA_SYSTEM_INTAKE_SECRET).
//
//   · check  — 호출 **전**. 답이 없거나(5초) 실패하면 **막는다**(fail-closed — 모르면 쓰게 두지 않는다).
//   · record — 호출 **뒤**. ⚠️ 멱등이 아니다 — 넣기 전에 실패한 것이 분명한 503(`provider_unavailable`)일 때만
//              한 번 다시 보낸다. 시간 초과·끊김에 다시 보내면 두 번 적혀 한도가 두 배로 깎인다. 그래도 안 되면 로그만.
//   · status — 설정 화면의 사용률. 실패하면 null.

import type { AiErrorCode } from '../types';
import { isRecord, type AiProvider, type TokenUsage } from './callTypes';

const CHECK_TIMEOUT_MS = 5_000;
const RECORD_TIMEOUT_MS = 8_000;
const STATUS_TIMEOUT_MS = 5_000;

/** 사용량 확인 결과 */
export type UsageCheck =
  /** counted — 관리자센터가 정한 '선생님 몫인가'. record 에 그대로 돌려보낸다(옛 관리자센터는 안 준다) */
  | { ok: true; counted?: boolean }
  /** resetsOn — `auto_ingest_paused` 일 때만: 다음 충전일(YYYY-MM-DD, 모르면 null) */
  | { ok: false; code: AiErrorCode; message?: string; resetsOn?: string | null };

/** 회사별 사용률(설정 화면) */
export type ProviderUsage = { provider: AiProvider; percent: number; blocked: boolean; resetsOn: string | null };

/** 설정 화면용 사용량 */
export type UsageStatus = { counted: boolean; providers: ProviderUsage[] };

/** 기록할 호출 한 번 */
export type UsageRecordInput = {
  userId: string;
  provider: AiProvider;
  feature: string;
  model: string;
  /** 답한 모델이 다르면 — 관리자센터가 부른 모델·답한 모델 중 비싼 쪽 단가로 센다 */
  answeredModel?: string;
  usage: TokenUsage;
  status: 'completed' | 'failed';
  /** check 가 준 '선생님 몫인가' — 호출하는 사이 역할이 바뀌어도 확인과 같은 몫으로 센다 */
  counted?: boolean;
};

type Post = (body: Record<string, unknown>, timeoutMs: number) => Promise<{ status: number; json: unknown } | null>;

/**
 * 창구에 POST 한다. env 가 없거나 네트워크가 끊기면 null.
 * @param body - 본문
 * @param timeoutMs - 기다릴 시간
 * @returns 상태와 본문, 못 보냈으면 null
 */
async function post(body: Record<string, unknown>, timeoutMs: number): Promise<{ status: number; json: unknown } | null> {
  const url = process.env.ARA_SYSTEM_INTAKE_URL;
  const secret = process.env.ARA_SYSTEM_INTAKE_SECRET;
  if (!url || !secret) {
    console.error('[ai/usage] ARA_SYSTEM_INTAKE_URL/ARA_SYSTEM_INTAKE_SECRET 미설정');
    return null;
  }
  try {
    const res = await fetch(`${url.replace(/\/$/, '')}/api/integrations/ai-usage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${secret}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { status: res.status, json: await res.json().catch(() => null) };
  } catch (error: unknown) {
    console.error('[ai/usage] 창구 요청 실패', error instanceof Error ? error.name : '');
    return null;
  }
}

/** 호출 전 확인에 실을 것 — 관리자센터가 기능에서 회사를 정하고 모델이 단가표에 있는지 본다 */
export type UsageCheckInput = { userId: string; provider: AiProvider; feature: string; model: string };

/**
 * 호출 전 한도 확인. 막혔거나 확인 못 하면 ok:false.
 * @param input - 계정 id·회사·기능 이름·모델
 * @param send - 테스트용 대역
 * @returns 확인 결과
 */
export async function checkUsage(input: UsageCheckInput, send: Post = post): Promise<UsageCheck> {
  const { userId, provider, feature, model } = input;
  const res = await send({ action: 'check', userId, provider, feature, model }, CHECK_TIMEOUT_MS);
  if (!res) return { ok: false, code: 'provider_unavailable' };
  if (res.status === 403) return { ok: false, code: 'access_denied' };
  if (res.status !== 200 || !isRecord(res.json) || res.json.ok !== true) return { ok: false, code: 'provider_unavailable' };
  // 허락은 blocked === false 로 분명히 왔을 때만 — 칸이 없거나 이상하면 모르는 것이라 막는다(fail-closed)
  if (res.json.blocked === false) {
    return typeof res.json.counted === 'boolean' ? { ok: true, counted: res.json.counted } : { ok: true };
  }
  if (res.json.blocked !== true) return { ok: false, code: 'provider_unavailable' };
  // 관리자센터 비상 스위치(원장도 막힌다) — 한도 문구가 아니라 '쓸 수 없는 기능' 으로 알린다
  if (res.json.code === 'feature_disabled') return { ok: false, code: 'feature_disabled' };
  // 문제은행 자동 적재 전용 — 학원 크레딧 90% 에서 자동 적재만 멈춘다(크론이 다음 충전 뒤 다시 본다)
  if (res.json.code === 'auto_ingest_paused') {
    const resetsOn = typeof res.json.resetsOn === 'string' ? res.json.resetsOn : null;
    return { ok: false, code: 'auto_ingest_paused', resetsOn };
  }
  const message = typeof res.json.message === 'string' ? res.json.message.slice(0, 200) : undefined;
  return { ok: false, code: 'usage_limit_exceeded', message };
}

/**
 * 넣기 전에 실패한 것이 분명한 응답인가 — 그때만 다시 보낸다.
 * @param res - 창구 응답
 * @returns 관리자센터가 직원 조회 단계에서 503 을 돌려줬으면 true
 */
function failedBeforeInsert(res: { status: number; json: unknown } | null): boolean {
  return res?.status === 503 && isRecord(res.json) && res.json.code === 'provider_unavailable';
}

/**
 * 호출 뒤 사용량 기록. 실패해도 던지지 않는다(넣기 전 실패가 분명할 때만 한 번 다시 보낸다).
 * @param input - 기록할 호출
 * @param send - 테스트용 대역
 * @returns 기록됐으면 true
 */
export async function recordUsage(input: UsageRecordInput, send: Post = post): Promise<boolean> {
  const body = {
    action: 'record', userId: input.userId, provider: input.provider, feature: input.feature,
    model: input.model, answeredModel: input.answeredModel ?? null, usage: input.usage, status: input.status,
    ...(input.counted === undefined ? {} : { counted: input.counted }),
  };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const res = await send(body, RECORD_TIMEOUT_MS);
    // 200 이어도 recorded 가 true 여야 적힌 것이다(옛 관리자센터는 못 적었을 때 200 + recorded:false)
    if (res?.status === 200 && isRecord(res.json) && res.json.recorded === true) return true;
    // 끊김·시간 초과는 관리자센터가 이미 적었을 수 있다 — 다시 보내면 두 번 센다
    if (!failedBeforeInsert(res)) break;
  }
  console.error('[ai/usage] 기록 실패', input.feature, input.model);
  return false;
}

/**
 * 설정 화면의 사용률.
 * @param userId - 로그인 계정 id
 * @param send - 테스트용 대역
 * @returns 사용률 · 재직 직원이 아니면 'access_denied'(다시 해도 안 된다, 코덱스 26R) · 못 읽으면 null
 */
export async function readUsageStatus(userId: string, send: Post = post): Promise<UsageStatus | 'access_denied' | null> {
  const res = await send({ action: 'status', userId }, STATUS_TIMEOUT_MS);
  if (res?.status === 403) return 'access_denied';
  if (!res || res.status !== 200 || !isRecord(res.json) || res.json.ok !== true) return null;
  const list = Array.isArray(res.json.providers) ? res.json.providers : [];
  const providers: ProviderUsage[] = [];
  for (const p of list) {
    if (!isRecord(p) || (p.provider !== 'openai' && p.provider !== 'claude')) continue;
    if (typeof p.percent !== 'number' || !Number.isFinite(p.percent)) continue;
    providers.push({
      provider: p.provider,
      percent: Math.max(0, Math.round(p.percent)),
      blocked: p.blocked === true,
      resetsOn: typeof p.resetsOn === 'string' ? p.resetsOn : null,
    });
  }
  return { counted: res.json.counted === true, providers };
}
