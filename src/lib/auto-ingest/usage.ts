/**
 * 자동 적재의 AI 호출 한 번 — 한도 확인 → 호출 → 사용량 기록(응답 전에 기다린다).
 *
 * 사용량은 **작업 주인**(사진을 올린 선생님) 계정으로 적는다. 관리자센터 창구가 기능 이름(`exam_bank_*`)에서 회사를
 * 정한다. 확인을 못 하면 부르지 않는다(fail-closed). 결과는 크론이 할 일(멈춤 사유)로 좁혀 돌려준다.
 */
import { callClaude } from '@/lib/ai/server/anthropic';
import { callOpenAi } from '@/lib/ai/server/openai';
import type { AiCallRequest, AiCallResult, AiProvider } from '@/lib/ai/server/callTypes';
import { checkUsage, recordUsage, type UsageCheck, type UsageCheckInput, type UsageRecordInput } from '@/lib/ai/server/usageIntake';
import type { AiErrorCode } from '@/lib/ai/types';
import type { IngestRun } from './runs';

/** 호출이 멈췄을 때 크론이 할 일 — 'yield' 는 다음 실행에 넘긴다(시도 횟수 그대로) */
export type UsageStop = 'auto_ingest_paused' | 'owner_left' | 'read_failed' | 'yield';

/** 호출 결과 */
export type GuardedCall =
  | { ok: true; text: string; recordFailed?: true }
  | { ok: false; stop: UsageStop; code: AiErrorCode; recordFailed?: true };

/** 한 번의 호출 내용(모델·노력·상한·시한은 실행 설정이 정한다) */
export interface IngestCall {
  prompt: string;
  schemaName: string;
  schema: Record<string, unknown>;
  images: string[];
  signal?: AbortSignal;
}

/** 호출을 시작하기 직전에 다시 볼 멈춤 표시(병렬 전사에서 다른 일꾼이 기록 실패를 알았을 수 있다) */
export type ShouldStop = () => boolean;

/** 바꿔 끼울 수 있는 의존(테스트용) */
export interface UsageDeps {
  check: (input: UsageCheckInput) => Promise<UsageCheck>;
  record: (input: UsageRecordInput) => Promise<boolean>;
  callers: Record<AiProvider, (req: AiCallRequest) => Promise<AiCallResult>>;
}

/** 실제 창구·실제 회사 */
export const DEFAULT_USAGE_DEPS: UsageDeps = {
  check: (input) => checkUsage(input),
  record: (input) => recordUsage(input),
  callers: { openai: callOpenAi, claude: callClaude },
};

/** 학원 크레딧·한도·스위치 — 자동 적재만 쉰다(6시간 뒤 다시 본다) */
const PAUSE_CODES: ReadonlySet<AiErrorCode> = new Set([
  'auto_ingest_paused', 'usage_limit_exceeded', 'feature_disabled', 'unauthorized', 'academy_credit_exhausted',
]);

/**
 * 한도 확인이 막혔을 때 할 일.
 * @param code - 확인 결과 코드
 * @returns 멈춤 사유
 */
export function checkStop(code: AiErrorCode): UsageStop {
  if (code === 'access_denied') return 'owner_left';
  if (PAUSE_CODES.has(code)) return 'auto_ingest_paused';
  // 창구에 못 닿음 — 돈을 쓰지 않았으니 다음 실행에 다시 본다
  return 'yield';
}

/**
 * 호출이 실패했을 때 할 일.
 * @param code - 호출 오류 코드
 * @returns 멈춤 사유
 */
export function callStop(code: AiErrorCode): UsageStop {
  if (code === 'access_denied') return 'owner_left';
  if (PAUSE_CODES.has(code)) return 'auto_ingest_paused';
  if (code === 'cancelled') return 'yield';
  // 시간 초과·이상한 출력·회사 잠깐 안 됨 — 시도 횟수를 세며 10분 × 시도 뒤 다시(세 번째면 실패)
  return 'read_failed';
}

/**
 * 실행 설정으로 호출 요청을 만든다.
 * @param run - 실행 설정
 * @param call - 프롬프트·스키마·이미지
 * @returns 호출 요청
 */
export function toCallRequest(run: IngestRun, call: IngestCall): AiCallRequest {
  return {
    model: run.model, prompt: call.prompt, schemaName: call.schemaName, schema: call.schema, images: call.images,
    effort: run.effort, maxOutputTokens: run.maxOutputTokens, timeoutMs: run.timeoutMs, signal: call.signal,
  };
}

/**
 * 한도 확인 → 호출 → 기록. 기록은 결과를 돌려주기 전에 끝낸다(다음 확인이 이번 몫을 보게).
 * 기록이 확인되지 않으면(관리자센터가 false) 결과는 그대로 돌려주되 `recordFailed` 를 단다 — 다시 보내면 두 번 적힐 수
 * 있어 다시 보내지 않고(0.9.114 규약), 대신 부르는 쪽(guardedRun)이 이번 실행의 다음 호출을 하지 않는다.
 * @param run - 실행 설정
 * @param ownerId - 작업 주인 계정 id(사용량을 이 사람 몫으로 적는다)
 * @param call - 호출 내용
 * 한도 확인을 기다린 **뒤**·제공사 호출 **직전**에 `shouldStop` 을 다시 본다 — 병렬 전사에서 확인을 기다리는 사이 다른
 * 일꾼의 기록이 실패했으면 돈 드는 호출을 시작하지 않고 yield(코덱스 2R). 이미 시작한 호출의 결과는 그대로 돌려준다.
 * @param deps - 의존(기본은 실제)
 * @param shouldStop - 호출 직전에 볼 멈춤 표시(없으면 늘 거짓)
 * @returns 응답 글 또는 멈춤 사유
 */
export async function callWithUsage(
  run: IngestRun, ownerId: string, call: IngestCall, deps: UsageDeps = DEFAULT_USAGE_DEPS,
  shouldStop: ShouldStop = () => false,
): Promise<GuardedCall> {
  const base = { userId: ownerId, provider: run.provider, feature: run.feature, model: run.model };
  const checked = await deps.check(base);
  if (!checked.ok) return { ok: false, stop: checkStop(checked.code), code: checked.code };
  if (shouldStop()) return { ok: false, stop: 'yield', code: 'cancelled' };
  const result = await deps.callers[run.provider](toCallRequest(run, call));
  const recorded = result.usage
    ? await deps.record({
      ...base, answeredModel: result.answeredModel, usage: result.usage,
      status: result.ok ? 'completed' : 'failed', counted: checked.counted,
    })
    : true;
  const flag = recorded ? {} : { recordFailed: true as const };
  if (result.ok) return { ok: true, text: result.text, ...flag };
  return { ok: false, stop: callStop(result.code), code: result.code, ...flag };
}
