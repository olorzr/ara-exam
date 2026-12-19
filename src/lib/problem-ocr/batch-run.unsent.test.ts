import { describe, it, expect, vi } from 'vitest';
import { runOcrBatches, unsentWarning } from './batch-run';
import { AiError } from '@/lib/ai/types';
import { warningText, toWarningObject } from './warnings';

/** 요청한 쪽을 전부 그려 낸 렌더 함수 */
const ok = () => vi.fn(async (pages: number[]) => ({
  images: ['data:image/jpeg;base64,x'],
  rendered: pages.map((page) => ({ page, part: 'full' as const })),
  skipped: [],
}));

describe('보내지 않은 쪽 경고 — 코덱스 7R', () => {
  it('한도로 멈추면 아예 보내지 않은 묶음의 쪽도 경고에 남는다(겹친 쪽은 뺀다)', async () => {
    const runBatch = vi.fn(async ({ pages }: { pages: number[] }) => {
      if (pages.includes(3)) throw new AiError('academy_credit_exhausted');
      return { draft: pages.join(','), rawLength: 1 };
    });
    const res = await runOcrBatches({
      batches: [[1, 2], [2, 3], [3, 4], [4, 5]],
      renderBatch: ok(),
      runBatch,
    });
    expect(res.fatal).toBe('academy_credit_exhausted');
    const unsent = res.warnings.map(toWarningObject).find((w) => w.message.includes('멈춰서 읽지 않은 쪽'));
    expect(unsent?.message).toContain('4, 5쪽');
    expect(unsent?.targets?.map((t) => t.page)).toEqual([4, 5]);
  });

  it('끝까지 돌았거나 취소면 이 경고를 내지 않는다', async () => {
    const res = await runOcrBatches({
      batches: [[1], [2]],
      renderBatch: ok(),
      runBatch: vi.fn(async ({ pages }: { pages: number[] }) => ({ draft: String(pages[0]), rawLength: 1 })),
    });
    expect(res.warnings.map(warningText).join(' ')).not.toContain('멈춰서 읽지 않은 쪽');

    const controller = new AbortController();
    controller.abort();
    const cancelled = await runOcrBatches({
      batches: [[1], [2]], renderBatch: ok(), runBatch: vi.fn(), signal: controller.signal,
    });
    expect(cancelled.fatal).toBe('cancelled');
    expect(cancelled.warnings.map(warningText).join(' ')).not.toContain('멈춰서 읽지 않은 쪽');
  });

  it('남은 묶음이 앞에서 다 보낸 쪽이면 null', () => {
    expect(unsentWarning([[1, 2], [2]], 1, 'usage_limit_exceeded')).toBeNull();
    expect(unsentWarning([[1], [2]], 2, 'usage_limit_exceeded')).toBeNull();
  });
});
