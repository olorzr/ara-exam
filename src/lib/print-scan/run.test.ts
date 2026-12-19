import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AiError } from '@/lib/ai/types';
import type { OpenPdf } from '@/lib/pdf/pdfPages';
import type { PrintBundle } from '@/types/print-scan';

const readBundle = vi.fn();
const registerBundleWords = vi.fn();
vi.mock('./read-bundle', () => ({ readBundle: (...args: unknown[]) => readBundle(...args) }));
vi.mock('@/lib/print-words/register', () => ({
  registerBundleWords: (...args: unknown[]) => registerBundleWords(...args),
}));
vi.mock('@/lib/page-orientation', () => ({ probePageOrientation: vi.fn() }));
vi.mock('./save', () => ({
  createSheetForBundle: async () => 'sheet-1',
  ensureSchoolMaterial: async () => undefined,
  updateBundle: async () => undefined,
}));

const { runBundle } = await import('./run');

const bundle = { id: 'b1', name: '1과', pages: [1, 2, 3], page_paths: [], register_words: true } as unknown as PrintBundle;
const doc = { pdf: {} } as unknown as OpenPdf;
const env = { orientation: { rotations: new Map(), blankPages: new Set<number>() } };

describe('runBundle — 읽다가 멈춘 묶음(코덱스 4R)', () => {
  beforeEach(() => {
    readBundle.mockReset();
    registerBundleWords.mockReset();
  });

  it('한도로 남은 쪽을 못 읽었으면 시험지는 만들되 단어 등록을 부르지 않고 그 까닭을 돌려준다', async () => {
    readBundle.mockResolvedValue({
      html: '<p>가</p>', meta: { pages: [1, 2, 3], warnings: ['남은 쪽을 못 읽었어요'] },
      fatal: new AiError('usage_limit_exceeded'),
    });
    const result = await runBundle(bundle, doc, env);
    expect(result.sheetId).toBe('sheet-1');
    expect(result.readFatal?.code).toBe('usage_limit_exceeded');
    expect(registerBundleWords).not.toHaveBeenCalled();
  });

  it('다 읽었으면 readFatal 은 null', async () => {
    readBundle.mockResolvedValue({ html: '<p>가</p>', meta: { pages: [1, 2, 3] }, fatal: null });
    registerBundleWords.mockResolvedValue({ meta: { registered: 2 }, fatal: null });
    const result = await runBundle({ ...bundle, register_words: false }, doc, env);
    expect(result.readFatal).toBeNull();
  });
});
