/**
 * 자동 적재의 AI 실행 설정 — 서버 전용(크론만 부른다).
 *
 * ⚠️ `src/lib/ai/tasks.ts` 의 AI_TASKS 에 넣지 않는다 — 넣으면 `/api/ai/draft` 로 브라우저가 부를 수 있다.
 * 기능 이름(`exam_bank_*`)과 회사는 관리자센터 `app/lib/ai/examFeatures.ts` 와 같아야 한다(runs.test 가 대조 —
 * 한쪽만 바꾸면 한도가 다른 회사에서 깎인다). 사용량은 작업 주인(선생님) 계정으로 적는다.
 */
import { CLAUDE_TASK_MODEL, OPENAI_TASK_MODEL } from '@/lib/ai/server/tasks';
import type { AiProvider, Effort } from '@/lib/ai/server/callTypes';

/** 관리자센터 사용량 기능 이름 */
export const AUTO_INGEST_FEATURES = {
  transcribe: 'exam_bank_transcribe',
  proof: 'exam_bank_proof',
} as const;
export type AutoIngestFeature = (typeof AUTO_INGEST_FEATURES)[keyof typeof AUTO_INGEST_FEATURES];

/** 단계 이름 */
export type IngestStep = 'header' | 'transcribe' | 'proof';

/** 한 단계의 실행 설정 */
export interface IngestRun {
  step: IngestStep;
  feature: AutoIngestFeature;
  provider: AiProvider;
  model: string;
  effort: Effort;
  /** 한 번의 출력 상한(추론·생각 몫 포함) */
  maxOutputTokens: number;
  timeoutMs: number;
}

/** 크론 함수 상한(초) — 라우트 maxDuration 과 같다 */
export const CRON_MAX_DURATION_S = 800;
/** 한 실행에서 작업에 쓰는 시간 — 나머지는 정리·알림·임대 반납 몫 */
export const CRON_BUDGET_MS = 700_000;
/** 단계를 시작하려면 시한에 더해 이만큼 남아 있어야 한다(확인·기록·저장 몫) */
export const RUN_MARGIN_MS = 30_000;
/** 한 작업 안에서 동시에 부르는 전사 묶음 수 */
export const TRANSCRIBE_CONCURRENCY = 3;

/** 1쪽 머리글 읽기 — 짧은 일이라 노력 낮게 */
export const HEADER_RUN: IngestRun = {
  step: 'header', feature: AUTO_INGEST_FEATURES.transcribe, provider: 'openai', model: OPENAI_TASK_MODEL,
  effort: 'low', maxOutputTokens: 8_000, timeoutMs: 90_000,
};

/** 3쪽 묶음 전사 — 프린트 읽기와 같은 설정(노력 high · 90초 + 쪽마다 120초) */
export const TRANSCRIBE_RUN: IngestRun = {
  step: 'transcribe', feature: AUTO_INGEST_FEATURES.transcribe, provider: 'openai', model: OPENAI_TASK_MODEL,
  effort: 'high', maxOutputTokens: 64_000, timeoutMs: 450_000,
};

/**
 * 클로드 교정 — 쪽 묶음(proof-steps PROOF_CHUNK_PAGES)마다 한 번. 시한은 클로드 SDK 기본 fetch 의 응답 머리 대기(300초)
 * 안이어야 한다(넘기면 SDK 가 먼저 끊고 쓴 토큰을 모른다) — runs.test 가 280초 이하를 지킨다.
 */
export const PROOF_RUN: IngestRun = {
  step: 'proof', feature: AUTO_INGEST_FEATURES.proof, provider: 'claude', model: CLAUDE_TASK_MODEL,
  effort: 'medium', maxOutputTokens: 32_000, timeoutMs: 270_000,
};

/** 모든 실행 설정 */
export const INGEST_RUNS: readonly IngestRun[] = [HEADER_RUN, TRANSCRIBE_RUN, PROOF_RUN];

/**
 * 남은 시간 안에 이 단계를 시작해도 되는가.
 * @param run - 실행 설정
 * @param remainingMs - 이 실행에 남은 시간
 * @returns 시한 + 여유가 남았으면 true
 */
export function fitsBudget(run: IngestRun, remainingMs: number): boolean {
  return remainingMs >= run.timeoutMs + RUN_MARGIN_MS;
}
