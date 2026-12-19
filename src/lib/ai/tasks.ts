// 학원 AI 작업 — 화면과 서버가 같이 쓰는 이름·상한(브라우저에 실려도 되는 값만).
//
// 2026-12-18 시험관리 AI 가 선생님 PC 의 코덱스 브릿지에서 이 앱 서버(`/api/ai/draft`)로 옮겨 왔다.
// 화면은 작업 이름과 프롬프트(+이미지)만 보낸다 — 회사·모델·노력·출력 모양은 서버의 작업표
// (`server/tasks.ts` TASK_RUN)가 작업 이름으로 정한다(선생님이 비싼 모델·다른 출력 모양을 고를 수 없게).

import type { AiFeature } from './types';

/** 이 앱의 AI 작업. 관리자센터 사용량 기록에는 `exam_` 을 붙인 이름으로 들어간다(examFeatures.ts 와 같아야 한다) */
export const AI_TASKS = [
  'print_ocr',
  'passage_continue',
  'page_orientation',
  'print_qa_split',
  'print_words',
  'print_qa_answers',
  'passage_quiz',
  'concept_pick',
] as const;

export type AiTask = typeof AI_TASKS[number];

/**
 * 알려진 작업 이름인가.
 * @param value - 검사할 값
 * @returns AiTask 면 true
 */
export function isAiTask(value: unknown): value is AiTask {
  return typeof value === 'string' && (AI_TASKS as readonly string[]).includes(value);
}

/** 작업마다 켜고 끄는 기능 게이트(flags.ts) */
export const AI_TASK_GATE: Record<AiTask, AiFeature> = {
  print_ocr: 'print_ocr',
  passage_continue: 'problem_ocr',
  page_orientation: 'print_ocr',
  print_qa_split: 'print_qa',
  print_words: 'print_ocr',
  print_qa_answers: 'print_qa',
  passage_quiz: 'passage_quiz',
  concept_pick: 'concept_pick',
};

/** 그림 작업의 프롬프트 상한(PDF 글자 레이어 포함) — 서버가 넘으면 거절한다. 화면은 참고 글자를 빼서 맞춘다(코덱스 16R) */
export const IMAGE_PROMPT_MAX = 120_000;

/** 한 번에 보낼 수 있는 이미지 장수 — 넘으면 서버가 거절한다(예전 코덱스 턴의 상한과 같은 값) */
export const MAX_TURN_IMAGES = 8;

/**
 * 서버가 AI 한 번에 주는 시간(ms). Vercel 함수 상한(maxDuration 800초) 안에서 사용량 확인·기록 몫을 남긴다.
 * 프린트 읽기·문답 나누기는 예전 코덱스 경로의 3쪽 예산(90초 + 쪽마다 120초)과 같다 — 높은 노력에 출력이 길다.
 * 화면은 여기에 `DRAFT_CLIENT_GRACE_MS` 를 더해 기다린다(서버가 먼저 '시간 초과' 로 답하게).
 */
export const AI_TASK_TIMEOUT_MS: Record<AiTask, number> = {
  print_ocr: 450_000,
  passage_continue: 240_000,
  page_orientation: 90_000,
  print_qa_split: 450_000,
  print_words: 150_000,
  print_qa_answers: 240_000,
  passage_quiz: 240_000,
  concept_pick: 150_000,
};

/** 프린트 읽기 시한의 바탕 몫 — 예전 코덱스 경로 `ocrTurnBudgetMs` 와 같다 */
const PRINT_OCR_BASE_MS = 90_000;
/** 프린트 읽기 시한의 그림 한 장 몫(쪽 하나가 그림 1~2장이라 쪽보다 넉넉하다) */
const PRINT_OCR_PER_IMAGE_MS = 120_000;

/**
 * 이 요청의 시한(ms). 프린트 읽기는 그림 수로 줄인다 — 3쪽 묶음이 시한에 걸려 한 쪽씩 다시 읽을 때
 * 한 쪽 요청이 3쪽 시한(450초)을 다 기다리지 않게. 서버(라우트)와 화면(draftClient)이 같은 값을 쓴다.
 * @param task - 작업
 * @param imageCount - 보낸 그림 수
 * @returns 시한(ms) — 작업 상한(`AI_TASK_TIMEOUT_MS`)을 넘지 않는다
 */
export function aiTaskTimeoutMs(task: AiTask, imageCount: number): number {
  const max = AI_TASK_TIMEOUT_MS[task];
  if (task !== 'print_ocr') return max;
  return Math.min(max, PRINT_OCR_BASE_MS + PRINT_OCR_PER_IMAGE_MS * Math.max(1, imageCount));
}

/**
 * 화면이 서버 시한 위에 더 기다리는 몫 — 본문 올리기·세션 확인·사용량 확인(5초)·응답.
 * ⚠️ 화면 시계는 올리기 **전에** 시작하고 서버 시계는 다 받은 **뒤에** 시작한다 — 학교 업로드(1Mbps)로 3쪽 묶음
 * (약 4MB)을 올리는 데 30초 남짓이라 그보다 넉넉히. 짧으면 서버가 답을 받기 직전에 화면이 끊어 이미 쓴 호출이 취소된다.
 */
export const DRAFT_CLIENT_GRACE_MS = 90_000;
