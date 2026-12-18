// 작업표 — 작업 이름 하나로 회사·모델·노력·출력 상한·출력 모양을 정한다(서버 전용).
//
// 2026-12-18 원장님 지시: "선생님이 쓰는 기능은 하위 모델로도 충분하니 기능이 하는 일에 맞춰 모델을 정하라".
//   · 그림·글자를 그대로 옮기는 일 = 지피티 테라(전사·문답 나누기는 노력 높게 — 낮으면 글자·물음을 다듬어 적어
//     원문 대조가 줄줄이 실패한다. 예전 코덱스 경로도 프린트 읽기 노력(high 먼저)을 썼다)
//   · 가르치는 글·문항 쓰기·국어 판단 = 클로드 소넷
// 회사 나눔은 관리자센터 `app/lib/ai/examFeatures.ts` EXAM_AI_FEATURE_PROVIDER 와 **같아야 한다**
// (그쪽이 기록을 그 회사 한도에 넣는다 — tasks.test 가 대조한다).
//
// 출력 모양(스키마)은 화면이 보내지 않는다 — 각 기능의 스키마 상수를 여기서 가져온다.

import { CONCEPT_PICK_SCHEMA } from '@/lib/concept-pick/schema';
import { ORIENTATION_SCHEMA } from '@/lib/page-orientation/schema';
import { PASSAGE_QUIZ_SCHEMA } from '@/lib/passage-quiz/schema';
import { PRINT_QA_ANSWER_SCHEMA, PRINT_QA_SPLIT_SCHEMA } from '@/lib/print-qa/schema';
import { PRINT_OCR_SCHEMA } from '@/lib/print-scan/schema';
import { PRINT_WORDS_SCHEMA } from '@/lib/print-words/schema';
import { CONTINUATION_SCHEMA } from '@/lib/problem-ocr/continuation-schema';
import { AI_TASK_TIMEOUT_MS, type AiTask } from '../tasks';
import type { AiProvider, Effort } from './callTypes';

/** 지피티 — 그림·글자 옮기기 */
export const OPENAI_TASK_MODEL = 'gpt-6.1-terra';
/** 클로드 — 가르치는 글·문항 쓰기 */
export const CLAUDE_TASK_MODEL = 'claude-sonnet-5-5';

/** 한 작업의 실행 설정 */
export type TaskRun = {
  provider: AiProvider;
  model: string;
  effort: Effort;
  /** 한 번의 출력 상한(생각·추론 토큰 포함) — 넘으면 context_exceeded. 청구는 실제로 쓴 만큼이다 */
  maxOutputTokens: number;
  timeoutMs: number;
  /** 출력 JSON 스키마 */
  schema: Record<string, unknown>;
  /** 프롬프트 글자 수 상한 — 화면의 보내기 전 검사보다 넉넉하게(그 검사가 먼저 걸린다) */
  maxPromptChars: number;
  /** 이미지를 받는 작업인가 */
  images: boolean;
};

const openai = (effort: Effort, maxOutputTokens: number, images: boolean) => ({
  provider: 'openai' as const, model: OPENAI_TASK_MODEL, effort, maxOutputTokens, images,
});
const claude = (effort: Effort, maxOutputTokens: number) => ({
  provider: 'claude' as const, model: CLAUDE_TASK_MODEL, effort, maxOutputTokens, images: false,
});

/** 텍스트 작업의 프롬프트 상한(지문 + 참고자료 묶음 상한보다 넉넉히) */
const TEXT_PROMPT_MAX = 200_000;
/** 그림 작업의 프롬프트 상한(PDF 글자 레이어 포함) */
const IMAGE_PROMPT_MAX = 120_000;

/** 작업마다 실행 설정 */
export const TASK_RUN: Record<AiTask, TaskRun> = {
  print_ocr: {
    ...openai('high', 64_000, true), timeoutMs: AI_TASK_TIMEOUT_MS.print_ocr,
    schema: PRINT_OCR_SCHEMA, maxPromptChars: IMAGE_PROMPT_MAX,
  },
  passage_continue: {
    ...openai('high', 32_000, true), timeoutMs: AI_TASK_TIMEOUT_MS.passage_continue,
    schema: CONTINUATION_SCHEMA, maxPromptChars: IMAGE_PROMPT_MAX,
  },
  page_orientation: {
    ...openai('low', 8_000, true), timeoutMs: AI_TASK_TIMEOUT_MS.page_orientation,
    schema: ORIENTATION_SCHEMA, maxPromptChars: IMAGE_PROMPT_MAX,
  },
  print_qa_split: {
    ...openai('high', 64_000, false), timeoutMs: AI_TASK_TIMEOUT_MS.print_qa_split,
    schema: PRINT_QA_SPLIT_SCHEMA, maxPromptChars: TEXT_PROMPT_MAX,
  },
  print_words: {
    ...openai('medium', 32_000, false), timeoutMs: AI_TASK_TIMEOUT_MS.print_words,
    schema: PRINT_WORDS_SCHEMA, maxPromptChars: TEXT_PROMPT_MAX,
  },
  print_qa_answers: {
    ...claude('medium', 32_000), timeoutMs: AI_TASK_TIMEOUT_MS.print_qa_answers,
    schema: PRINT_QA_ANSWER_SCHEMA, maxPromptChars: TEXT_PROMPT_MAX,
  },
  passage_quiz: {
    ...claude('medium', 32_000), timeoutMs: AI_TASK_TIMEOUT_MS.passage_quiz,
    schema: PASSAGE_QUIZ_SCHEMA, maxPromptChars: TEXT_PROMPT_MAX,
  },
  concept_pick: {
    ...claude('low', 16_000), timeoutMs: AI_TASK_TIMEOUT_MS.concept_pick,
    schema: CONCEPT_PICK_SCHEMA, maxPromptChars: TEXT_PROMPT_MAX,
  },
};

/**
 * 관리자센터 사용량 기록의 기능 이름.
 * @param task - 작업
 * @returns `exam_` 을 붙인 이름
 */
export function usageFeatureOf(task: AiTask): string {
  return `exam_${task}`;
}
