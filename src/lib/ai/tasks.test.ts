import { describe, expect, it } from 'vitest';
import { AI_TASK_TIMEOUT_MS, aiTaskTimeoutMs } from './tasks';

describe('aiTaskTimeoutMs', () => {
  it('프린트 읽기는 그림 수로 줄인다 — 한 쪽씩 다시 읽을 때 3쪽 시한을 다 기다리지 않게', () => {
    expect(aiTaskTimeoutMs('print_ocr', 1)).toBe(210_000);
    expect(aiTaskTimeoutMs('print_ocr', 2)).toBe(330_000);
    expect(aiTaskTimeoutMs('print_ocr', 0)).toBe(210_000);
  });

  it('⚠️ 3쪽 묶음(그림 3장 이상)은 예전 코덱스 예산 450초를 받는다 — 작업 상한을 넘지 않는다', () => {
    expect(aiTaskTimeoutMs('print_ocr', 3)).toBe(AI_TASK_TIMEOUT_MS.print_ocr);
    expect(aiTaskTimeoutMs('print_ocr', 6)).toBe(AI_TASK_TIMEOUT_MS.print_ocr);
    expect(AI_TASK_TIMEOUT_MS.print_ocr).toBeGreaterThanOrEqual(90_000 + 120_000 * 3);
  });

  it('다른 작업은 작업 시한 그대로', () => {
    expect(aiTaskTimeoutMs('passage_quiz', 0)).toBe(AI_TASK_TIMEOUT_MS.passage_quiz);
    expect(aiTaskTimeoutMs('passage_continue', 4)).toBe(AI_TASK_TIMEOUT_MS.passage_continue);
  });
});
