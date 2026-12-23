import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { bankAssetPlan, uploadBankAssets, type BankStore } from './bank-assets';
import type { PhotoStore } from './photos';
import { sampleDraft } from './test-fixtures';

const UPLOAD = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ANALYSIS = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SRC = '00000000-0000-4000-8000-000000000001';
const JOB = { uploadId: UPLOAD, analysisId: ANALYSIS, batches: { names: { boxes: [{ page: 1, x: 0, y: 0, w: 0.2, h: 0.1 }] } } };

async function jpeg(): Promise<Buffer> {
  return sharp({ create: { width: 100, height: 140, channels: 3, background: '#fff' } }).jpeg().toBuffer();
}

async function photoStore(pageCount = 1): Promise<PhotoStore> {
  const img = await jpeg();
  return { readUpload: async () => ({ analysisId: ANALYSIS, pageCount, ingestJobId: null, createdBy: null }), download: async () => img };
}

function memoryBank(failOn?: string): BankStore & { files: Map<string, Buffer> } {
  const files = new Map<string, Buffer>();
  return {
    files,
    put: vi.fn(async (path: string, bytes: Buffer) => {
      if (path === failOn) return false;
      files.set(path, bytes);
      return true;
    }),
  };
}

describe('bankAssetPlan', () => {
  it('sql/145 write_bank 와 같은 열쇠(n 은 1부터)', () => {
    const d = sampleDraft();
    d.passages[0].figures = [{ page: 1, x: 0.5, y: 0.5, w: 0.2, h: 0.2 }];
    expect(bankAssetPlan(d).map((a) => a.path)).toEqual([
      `sources/${SRC}/pages/1.jpg`,
      'passages/00000000-0000-4000-8000-000000000002/figure-1.jpg',
      'problems/00000000-0000-4000-8000-000000000003/figure-1.jpg',
    ]);
  });
});

describe('uploadBankAssets', () => {
  const FIG = 'problems/00000000-0000-4000-8000-000000000003/figure-1.jpg';

  it('쪽 사진·그림을 올린다(쪽 사진은 이름 칸을 가려 줄인다)', async () => {
    const bank = memoryBank();
    const res = await uploadBankAssets(JOB, sampleDraft(), { photos: await photoStore(), bank });
    expect(res).toEqual({ ok: true });
    expect([...bank.files.keys()]).toEqual([`sources/${SRC}/pages/1.jpg`, FIG]);
    const fig = await sharp(bank.files.get(FIG)).metadata();
    expect(fig.width).toBeLessThan(100);
  });

  it('다시 불러도 같은 열쇠에 같은 바이트(멱등 — 크론 재시도)', async () => {
    const bank = memoryBank();
    await uploadBankAssets(JOB, sampleDraft(), { photos: await photoStore(), bank });
    const first = new Map(bank.files);
    expect(await uploadBankAssets(JOB, sampleDraft(), { photos: await photoStore(), bank })).toEqual({ ok: true });
    expect([...bank.files.entries()]).toEqual([...first.entries()]);
  });

  it('올리기가 실패하면 storage_failed — 올린 것은 지우지 않는다(다음 시도가 덮는다)', async () => {
    const bank = memoryBank(FIG);
    expect(await uploadBankAssets(JOB, sampleDraft(), { photos: await photoStore(), bank }))
      .toEqual({ ok: false, code: 'storage_failed' });
    expect([...bank.files.keys()]).toEqual([`sources/${SRC}/pages/1.jpg`]);
  });

  it('사진 쪽 수가 초안과 다르거나 사진 행이 없으면 photos_unavailable', async () => {
    const bank = memoryBank();
    expect(await uploadBankAssets(JOB, sampleDraft(), { photos: await photoStore(2), bank }))
      .toEqual({ ok: false, code: 'photos_unavailable' });
    expect(await uploadBankAssets({ ...JOB, uploadId: null }, sampleDraft(), { photos: await photoStore(), bank }))
      .toEqual({ ok: false, code: 'photos_unavailable' });
    expect(await uploadBankAssets(JOB, sampleDraft(), { photos: { readUpload: async () => null, download: async () => null }, bank }))
      .toEqual({ ok: false, code: 'photos_unavailable' });
    expect(bank.put).not.toHaveBeenCalled();
  });

  it('넣은 뒤 분석을 지웠거나 다시 묶었어도(묶임이 풀림) upload_id 로 읽어 올린다', async () => {
    const bank = memoryBank();
    const img = await jpeg();
    const photos = { readUpload: async () => ({ analysisId: null, pageCount: 1, ingestJobId: null, createdBy: null }), download: async () => img };
    expect(await uploadBankAssets(JOB, sampleDraft(), { photos, bank })).toEqual({ ok: true });
  });
});
