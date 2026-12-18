// `/api/ai/draft` 본문 검사 — 순수(테스트 가능).
//
// 화면은 작업 이름·프롬프트·이미지만 보낸다. 모델·노력·출력 모양은 작업표가 정한다(tasks.ts).

import type { AiErrorCode } from '../types';
import { isAiTask, MAX_TURN_IMAGES, type AiTask } from '../tasks';
import { TASK_RUN } from './tasks';

/** 이미지 한 장 data URL 글자 수 상한 — 화면이 장당 1.2MB(바이트) 안으로 줄여 보낸다(pdfBudget) */
export const MAX_IMAGE_CHARS = 1_700_000;
/** 본문 전체 상한 — Vercel 함수 본문 4.5MB 안쪽 */
export const MAX_DRAFT_BODY_CHARS = 4_400_000;

const IMAGE_DATA_URL_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;

/** 검사를 통과한 요청 */
export type DraftRequest = { task: AiTask; prompt: string; images: string[] };

/**
 * 본문 → 요청, 안 맞으면 오류 코드.
 * @param body - JSON 으로 읽은 본문
 * @returns 요청 또는 `{ error }`
 */
export function parseDraftRequest(body: unknown): DraftRequest | { error: AiErrorCode } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'request_rejected' };
  const b = body as Record<string, unknown>;
  if (!isAiTask(b.task)) return { error: 'request_rejected' };
  const run = TASK_RUN[b.task];
  if (typeof b.prompt !== 'string' || b.prompt.trim() === '') return { error: 'request_rejected' };
  if (b.prompt.length > run.maxPromptChars) return { error: 'context_exceeded' };
  const images = b.images ?? [];
  if (!Array.isArray(images)) return { error: 'request_rejected' };
  if (images.length > 0 && !run.images) return { error: 'request_rejected' };
  if (images.length > MAX_TURN_IMAGES) return { error: 'context_exceeded' };
  for (const url of images) {
    if (typeof url !== 'string' || !IMAGE_DATA_URL_RE.test(url)) return { error: 'request_rejected' };
    if (url.length > MAX_IMAGE_CHARS) return { error: 'context_exceeded' };
  }
  return { task: b.task, prompt: b.prompt, images: images as string[] };
}
