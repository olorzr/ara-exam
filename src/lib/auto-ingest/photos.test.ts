import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { downloadAll, isJpeg, loadJobPages, pagesFromBuffers, uploadBoundToJob, uploadPagePath, type PhotoStore, type UploadRow } from './photos';

const UPLOAD = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ANALYSIS = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const JOB_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OWNER = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const JOB = { id: JOB_ID, uploadId: UPLOAD, analysisId: ANALYSIS, ownerId: OWNER };

async function jpeg(): Promise<Buffer> {
  return sharp({ create: { width: 60, height: 80, channels: 3, background: '#eee' } }).jpeg().toBuffer();
}

/** 올리기 행 — 묶인 작업·올린 사람은 따로 안 주면 JOB 그대로 */
function store(row: (Pick<UploadRow, 'analysisId' | 'pageCount'> & Partial<UploadRow>) | null, files: Record<string, Buffer>): PhotoStore {
  const full: UploadRow | null = row ? { ingestJobId: JOB_ID, createdBy: OWNER, ...row } : null;
  return {
    readUpload: vi.fn(async () => full),
    download: vi.fn(async (path: string) => files[path] ?? null),
  };
}

describe('photos', () => {
  it('경로와 JPEG 판정', () => {
    expect(uploadPagePath(UPLOAD, 3)).toBe(`${UPLOAD}/3.jpg`);
    expect(isJpeg(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(isJpeg(Uint8Array.from([0x89, 0x50, 0x4e, 0x47]))).toBe(false);
  });

  it('downloadAll 은 차례를 지키고, 하나라도 없으면 null', async () => {
    const got = await downloadAll(['a', 'b', 'c'], async (p) => Buffer.from(p));
    expect(got?.map((b) => b.toString())).toEqual(['a', 'b', 'c']);
    expect(await downloadAll(['a', 'b'], async (p) => (p === 'b' ? null : Buffer.from(p)))).toBeNull();
  });

  it('pagesFromBuffers — JPEG 가 아니면 null, 맞으면 쪽 번호·크기·전사용 data URL', async () => {
    expect(await pagesFromBuffers([Buffer.from('not jpeg')])).toBeNull();
    const pages = await pagesFromBuffers([await jpeg(), await jpeg()]);
    expect(pages?.map((p) => [p.n, p.width, p.height])).toEqual([[1, 60, 80], [2, 60, 80]]);
    expect(pages?.[0].transcribeUrl.startsWith('data:image/jpeg;base64,')).toBe(true);
  });

  it('이 분석에 묶인 올리기의 모든 쪽을 읽는다', async () => {
    const img = await jpeg();
    const s = store({ analysisId: ANALYSIS, pageCount: 2 }, { [`${UPLOAD}/1.jpg`]: img, [`${UPLOAD}/2.jpg`]: img });
    const res = await loadJobPages(JOB, s);
    expect(res.ok && res.pages.length).toBe(2);
  });

  it('다른 분석에 묶였거나 행이 없거나 파일이 빠지면 read_failed', async () => {
    const img = await jpeg();
    const fail = { ok: false, reason: 'read_failed' };
    expect(await loadJobPages(JOB, store({ analysisId: 'other', pageCount: 1 }, { [`${UPLOAD}/1.jpg`]: img }))).toEqual(fail);
    expect(await loadJobPages(JOB, store(null, {}))).toEqual(fail);
    expect(await loadJobPages(JOB, store({ analysisId: ANALYSIS, pageCount: 2 }, { [`${UPLOAD}/1.jpg`]: img }))).toEqual(fail);
    expect(await loadJobPages({ ...JOB, uploadId: null }, store(null, {}))).toEqual(fail);
    expect(await loadJobPages(JOB, store({ analysisId: ANALYSIS, pageCount: 31 }, {}))).toEqual(fail);
  });

  it('코덱스 22R: 이 작업(ingest_job_id)·주인(created_by)에 묶인 올리기만 — 분석만 맞으면 read_failed', async () => {
    const img = await jpeg();
    const fail = { ok: false, reason: 'read_failed' };
    const files = { [`${UPLOAD}/1.jpg`]: img };
    expect(await loadJobPages(JOB, store({ analysisId: ANALYSIS, pageCount: 1, ingestJobId: 'x' }, files))).toEqual(fail);
    expect(await loadJobPages(JOB, store({ analysisId: ANALYSIS, pageCount: 1, createdBy: 'y' }, files))).toEqual(fail);
    const row = { analysisId: ANALYSIS, pageCount: 1, ingestJobId: JOB_ID, createdBy: OWNER };
    expect(uploadBoundToJob(row, JOB)).toBe(true);
    expect(uploadBoundToJob(row, { ...JOB, analysisId: null })).toBe(false);
    expect(uploadBoundToJob({ ...row, analysisId: null }, { ...JOB, analysisId: null })).toBe(false);
  });
});
