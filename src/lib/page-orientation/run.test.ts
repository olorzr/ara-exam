import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AiError } from '@/lib/ai/types';
import type { OpenPdf } from '@/lib/pdf/pdfPages';

const requestDraft = vi.fn();
vi.mock('@/lib/ai/draftClient', () => ({ requestDraft: (...args: unknown[]) => requestDraft(...args) }));
vi.mock('@/lib/pdf/pdfRenderer', () => ({ renderPdfPage: async () => ({}) }));
vi.mock('@/lib/pdf/pdfBudget', () => ({ encodeAt: () => 'data:image/jpeg;base64,AA' }));

const { probePageOrientation } = await import('./run');
const { ORIENTATION_PAGES_PER_CALL } = await import('./constants');

const doc = { pdf: {} } as unknown as OpenPdf;
/** 묶음이 둘 이상 나오는 쪽 수 */
const pages = Array.from({ length: ORIENTATION_PAGES_PER_CALL + 1 }, (_, i) => i + 1);

describe('쪽 방향 확인 — 멈춰야 하는 오류', () => {
  beforeEach(() => { requestDraft.mockReset(); });

  it('한도 초과면 남은 묶음을 묻지 않고 던진다(코덱스 4R)', async () => {
    requestDraft.mockImplementation(async () => { throw new AiError('usage_limit_exceeded'); });
    await expect(probePageOrientation(doc, pages, {})).rejects.toMatchObject({ code: 'usage_limit_exceeded' });
    expect(requestDraft).toHaveBeenCalledTimes(1);
  });

  it('학원 크레딧 소진도 던진다', async () => {
    requestDraft.mockImplementation(async () => { throw new AiError('academy_credit_exhausted'); });
    await expect(probePageOrientation(doc, pages, {})).rejects.toMatchObject({ code: 'academy_credit_exhausted' });
  });

  it('일시 장애는 그 묶음만 돌리지 않음으로 두고 계속한다', async () => {
    requestDraft.mockImplementation(async () => { throw new AiError('provider_unavailable'); });
    const result = await probePageOrientation(doc, pages, {});
    expect(result.rotations.size).toBe(0);
    expect(requestDraft).toHaveBeenCalledTimes(2);
  });
});
