import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AiError } from '@/lib/ai/types';

const probePageOrientation = vi.fn();
const insertScan = vi.fn();
const insertBundles = vi.fn();
vi.mock('@/lib/page-orientation', () => ({
  probePageOrientation: (...args: unknown[]) => probePageOrientation(...args),
}));
vi.mock('@/lib/pdf/pdfPages', () => ({ openPdfSource: async () => ({ pdf: { destroy: () => undefined } }) }));
vi.mock('@/lib/problem-bank/storage', () => ({ uploadProblemFile: async () => undefined }));
vi.mock('./page-images', () => ({ uploadPrintPageImages: async () => new Map() }));
vi.mock('./save', () => ({
  insertScan: (...args: unknown[]) => insertScan(...args),
  insertBundles: (...args: unknown[]) => insertBundles(...args),
}));
vi.mock('./run', () => ({ runBundle: vi.fn() }));

const { runPrintScan } = await import('./run-scan');

const input = {
  file: new File(['%PDF'], 'a.pdf', { type: 'application/pdf' }),
  title: '프린트',
  pageCount: 2,
  bundles: [{ id: 'b1', name: '1과', pages: [1] }, { id: 'b2', name: '2과', pages: [2] }] as never,
};

describe('runPrintScan — 행을 만든 뒤 멈춤(코덱스 5R)', () => {
  beforeEach(() => {
    probePageOrientation.mockReset();
    insertScan.mockReset();
    insertBundles.mockReset();
  });

  it('방향 확인이 한도로 던져도 저장한 스캔 id 와 대기 묶음·까닭을 돌려준다', async () => {
    probePageOrientation.mockRejectedValue(new AiError('usage_limit_exceeded'));
    const result = await runPrintScan(input);
    expect(insertScan).toHaveBeenCalledOnce();
    expect(result.scanId).toEqual(expect.any(String));
    expect(result).toMatchObject({ ok: 0, failed: 0, pending: 2, warned: 0, words: 0 });
    expect(result.stopped).toMatchObject({ code: 'usage_limit_exceeded' });
  });

  it('행을 만들기 전 실패는 그대로 던진다(돌아갈 스캔이 없다)', async () => {
    insertScan.mockRejectedValue(new Error('행 실패'));
    await expect(runPrintScan(input)).rejects.toThrow('행 실패');
  });

  it('쪽 이미지를 올리는 사이 취소했으면 남은 묶음은 대기, 까닭은 취소(코덱스 8R)', async () => {
    probePageOrientation.mockResolvedValue({ rotations: new Map() });
    const controller = new AbortController();
    controller.abort();
    const result = await runPrintScan(input, { signal: controller.signal });
    expect(result).toMatchObject({ ok: 0, failed: 0, pending: 2 });
    expect(result.stopped).toMatchObject({ code: 'cancelled' });
  });
});
