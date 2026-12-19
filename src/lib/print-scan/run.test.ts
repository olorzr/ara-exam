import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AiError } from '@/lib/ai/types';
import type { OpenPdf } from '@/lib/pdf/pdfPages';
import type { PrintBundle } from '@/types/print-scan';

const readBundle = vi.fn();
const registerBundleWords = vi.fn();
const createSheetForBundle = vi.fn();
const updateBundle = vi.fn<(id: unknown, patch: unknown) => Promise<undefined>>(async () => undefined);
vi.mock('./read-bundle', () => ({ readBundle: (...args: unknown[]) => readBundle(...args) }));
vi.mock('@/lib/print-words/register', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/print-words/register')>()),
  registerBundleWords: (...args: unknown[]) => registerBundleWords(...args),
}));
vi.mock('@/lib/page-orientation', () => ({ probePageOrientation: vi.fn() }));
vi.mock('./save', () => ({
  createSheetForBundle: (...args: unknown[]) => createSheetForBundle(...args),
  ensureSchoolMaterial: async () => undefined,
  updateBundle: (id: unknown, patch: unknown) => updateBundle(id, patch),
}));

const { runBundle, STOPPED_WORDS_WARNING } = await import('./run');

const bundle = { id: 'b1', name: '1과', pages: [1, 2, 3], page_paths: [], register_words: true } as unknown as PrintBundle;
const doc = { pdf: {} } as unknown as OpenPdf;
const env = { orientation: { rotations: new Map(), blankPages: new Set<number>() } };

describe('runBundle — 읽다가 멈춘 묶음(코덱스 4R)', () => {
  beforeEach(() => {
    readBundle.mockReset();
    registerBundleWords.mockReset();
    createSheetForBundle.mockReset();
    createSheetForBundle.mockResolvedValue('sheet-1');
    updateBundle.mockReset();
    updateBundle.mockResolvedValue(undefined);
  });

  it('한도로 남은 쪽을 못 읽었으면 시험지는 만들되 단어 등록을 부르지 않고 그 까닭을 돌려준다', async () => {
    readBundle.mockResolvedValue({
      html: '<p>가</p>', meta: { pages: [1, 2, 3], warnings: ['남은 쪽을 못 읽었어요'] },
      fatal: new AiError('usage_limit_exceeded'),
    });
    const onWarnings = vi.fn();
    const prior = { ...bundle, words_meta: { status: 'done', wordCount: 7, categoryId: 'cat-1' } } as PrintBundle;
    const result = await runBundle(prior, doc, { ...env, onWarnings });
    expect(result.sheetId).toBe('sheet-1');
    // 건너뛴 사실을 영수증에도 남긴다 — 이미 올린 단어 수·카테고리는 그대로(코덱스 23R)
    // '읽기완료' 와 같은 쓰기로 — 따로 쓰면 그사이 다른 탭이 끝낸 등록을 덮는다(코덱스 24R)
    expect(updateBundle).toHaveBeenCalledWith('b1', expect.objectContaining({ status: '읽기완료', words_meta: expect.objectContaining({
      status: 'failed', wordCount: 7, categoryId: 'cat-1', warnings: [STOPPED_WORDS_WARNING],
    }) }));
    expect(updateBundle.mock.calls.filter(([, patch]) => (patch as { words_meta?: unknown }).words_meta)).toHaveLength(1);
    expect(result.readFatal?.code).toBe('usage_limit_exceeded');
    expect(registerBundleWords).not.toHaveBeenCalled();
    // 건너뛴 단어 등록도 알린다 — 알림이 단어 등록 안내를 내도록(코덱스 13R)
    expect(result.otherWarned).toBe(true);
    // 다시 등록해도 읽힌 쪽 단어만 들어간다고 정직하게 알린다 — 고친 시험지는 단어 등록에 안 쓰인다(코덱스 14R)
    expect(onWarnings.mock.calls.flat(2)).toContain(STOPPED_WORDS_WARNING);
    expect(STOPPED_WORDS_WARNING).toContain('읽힌 쪽의 단어만');
  });

  it('읽기 경고와 단어 경고가 함께 붙으면 둘 다 따로 알린다(코덱스 12R)', async () => {
    readBundle.mockResolvedValue({ html: '<p>가</p>', meta: { pages: [1, 2, 3], warnings: ['화질을 낮춰 읽었어요'] }, fatal: null });
    registerBundleWords.mockImplementation(async (args: { onWarnings: (w: string[]) => void }) => {
      args.onWarnings(['단어 등록이 한도로 멈췄어요']);
      return { meta: { registered: 0 }, fatal: new AiError('usage_limit_exceeded') };
    });
    const result = await runBundle(bundle, doc, env);
    expect(result).toMatchObject({ readWarned: true, otherWarned: true });
    expect(result.wordsFatal?.code).toBe('usage_limit_exceeded');
  });

  it('다 읽었으면 readFatal 은 null', async () => {
    readBundle.mockResolvedValue({ html: '<p>가</p>', meta: { pages: [1, 2, 3] }, fatal: null });
    registerBundleWords.mockResolvedValue({ meta: { registered: 2 }, fatal: null });
    const result = await runBundle({ ...bundle, register_words: false }, doc, env);
    expect(result.readFatal).toBeNull();
  });

  it('멈춘 뒤 시험지 저장이 실패하면 저장 오류가 아니라 AI 까닭을 던진다 — 호출자가 다음 프린트로 가지 않게(코덱스 5R)', async () => {
    readBundle.mockResolvedValue({
      html: '<p>가</p>', meta: { pages: [1, 2, 3] }, fatal: new AiError('academy_credit_exhausted'),
    });
    createSheetForBundle.mockRejectedValue(new Error('저장 실패'));
    await expect(runBundle(bundle, doc, env)).rejects.toMatchObject({ code: 'academy_credit_exhausted' });
  });

  it('시험지는 저장됐는데 뒤 기록만 실패해도 읽기 경고(빠진 쪽)를 실패 경고에 남긴다(코덱스 9R)', async () => {
    readBundle.mockResolvedValue({
      html: '<p>가</p>', meta: { pages: [1, 2, 3], warnings: ['멈춰서 읽지 않은 쪽이 있어요(2쪽)'] },
      fatal: new AiError('usage_limit_exceeded'),
    });
    updateBundle.mockImplementation(async (_id: unknown, patch: unknown) => {
      if ((patch as { status?: string }).status === '읽기완료') throw new Error('기록 실패');
    });
    await expect(runBundle(bundle, doc, env)).rejects.toMatchObject({ code: 'usage_limit_exceeded' });
    const failed = updateBundle.mock.calls.map(c => c[1] as { status?: string; ocr_meta?: { warnings?: string[] } })
      .find(p => p.status === '실패');
    expect(failed?.ocr_meta?.warnings).toContain('멈춰서 읽지 않은 쪽이 있어요(2쪽)');
  });

  it('다 읽은 뒤 저장이 실패하면 저장 오류를 그대로 던진다', async () => {
    readBundle.mockResolvedValue({ html: '<p>가</p>', meta: { pages: [1, 2, 3] }, fatal: null });
    createSheetForBundle.mockRejectedValue(new Error('저장 실패'));
    await expect(runBundle(bundle, doc, env)).rejects.toThrow('저장 실패');
  });
});
