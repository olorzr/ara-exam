import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AiError } from '@/lib/ai/types';
import type { OpenPdf } from '@/lib/pdf/pdfPages';
import type { PrintBundle } from '@/types/print-scan';

const readBundle = vi.fn();
const registerBundleWords = vi.fn();
const createSheetForBundle = vi.fn();
type Saved = { updated_at: string } | undefined;
const updateBundle = vi.fn<(id: unknown, patch: unknown, options?: unknown) => Promise<Saved>>(async () => ({ updated_at: 'u1' }));
const fetchBundleWordsState = vi.fn();
vi.mock('./read-bundle', () => ({ readBundle: (...args: unknown[]) => readBundle(...args) }));
vi.mock('@/lib/print-words/register', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/print-words/register')>()),
  registerBundleWords: (...args: unknown[]) => registerBundleWords(...args),
}));
vi.mock('@/lib/page-orientation', () => ({ probePageOrientation: vi.fn() }));
vi.mock('./save', () => ({
  createSheetForBundle: (...args: unknown[]) => createSheetForBundle(...args),
  ensureSchoolMaterial: async () => undefined,
  updateBundle: (id: unknown, patch: unknown, options?: unknown) => updateBundle(id, patch, options),
  fetchBundleWordsState: (...args: unknown[]) => fetchBundleWordsState(...args),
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
    updateBundle.mockResolvedValue({ updated_at: 'u1' });
    fetchBundleWordsState.mockReset();
  });

  it('한도로 남은 쪽을 못 읽었으면 시험지는 만들되 단어 등록을 부르지 않고 그 까닭을 돌려준다', async () => {
    readBundle.mockResolvedValue({
      html: '<p>가</p>', meta: { pages: [1, 2, 3], warnings: ['남은 쪽을 못 읽었어요'] },
      fatal: new AiError('usage_limit_exceeded'),
    });
    const onWarnings = vi.fn();
    const words_meta = { status: 'done', wordCount: 7, categoryId: 'cat-1', ranAt: 't0' };
    const prior = { ...bundle, words_meta } as PrintBundle;
    fetchBundleWordsState.mockResolvedValue({ words_meta, updated_at: 'u1' });
    const result = await runBundle(prior, doc, { ...env, onWarnings });
    expect(result.sheetId).toBe('sheet-1');
    // 건너뛴 사실을 영수증에도 남긴다 — 이미 올린 단어 수·카테고리는 그대로(코덱스 23R)
    // '읽기완료' 를 쓴 판일 때만 — 그 뒤 먼저 쓴 탭이 있으면 판 대조로 멈춘다(코덱스 24R)
    expect(updateBundle).toHaveBeenCalledWith('b1', { words_meta: expect.objectContaining({
      status: 'failed', wordCount: 7, categoryId: 'cat-1', warnings: [STOPPED_WORDS_WARNING],
    }) }, { expectUpdatedAt: 'u1' });
    expect(result.readFatal?.code).toBe('usage_limit_exceeded');
    expect(registerBundleWords).not.toHaveBeenCalled();
    // 건너뛴 단어 등록도 알린다 — 알림이 단어 등록 안내를 내도록(코덱스 13R)
    expect(result.otherWarned).toBe(true);
    // 다시 등록해도 읽힌 쪽 단어만 들어간다고 정직하게 알린다 — 고친 시험지는 단어 등록에 안 쓰인다(코덱스 14R)
    expect(onWarnings.mock.calls.flat(2)).toContain(STOPPED_WORDS_WARNING);
    expect(STOPPED_WORDS_WARNING).toContain('읽힌 쪽의 단어만');
  });

  it('건너뛴 영수증은 다른 탭의 등록 기록을 덮지 않는다(코덱스 24·25R)', async () => {
    readBundle.mockResolvedValue({ html: '<p>가</p>', meta: { pages: [1, 2, 3] }, fatal: new AiError('usage_limit_exceeded') });
    const prior = { ...bundle, words_meta: { status: 'done', wordCount: 7, ranAt: 't0' } } as PrintBundle;
    const written = () => updateBundle.mock.calls.filter(([, patch]) => (patch as { words_meta?: unknown }).words_meta);
    // 읽는 동안 다른 탭이 등록을 끝냈다(영수증 ranAt 이 바뀜)
    fetchBundleWordsState.mockResolvedValue({ words_meta: { status: 'done', wordCount: 9, ranAt: 't1' }, updated_at: 'u1' });
    await runBundle(prior, doc, env);
    expect(written()).toHaveLength(0);
    // '읽기완료' 뒤 누가 먼저 썼다(판이 바뀜)
    fetchBundleWordsState.mockResolvedValue({ words_meta: prior.words_meta, updated_at: 'u2' });
    await runBundle(prior, doc, env);
    expect(written()).toHaveLength(0);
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
      return { updated_at: 'u1' };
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
