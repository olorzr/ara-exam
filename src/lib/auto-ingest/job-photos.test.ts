import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { fitJpeg, jobNameBoxes, openCommittedPhotos, openJobPhotos, parseFigureQuery } from './job-photos';
import type { PhotoStore, UploadRow } from './photos';
import { figurePreviewUrl } from './review-view';

const UPLOAD = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ANALYSIS = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const JOB_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OWNER = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const JOB = { id: JOB_ID, uploadId: UPLOAD, analysisId: ANALYSIS, ownerId: OWNER, status: '확인대기' as const };

async function jpeg(width = 60, height = 80): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: '#eee' } }).jpeg().toBuffer();
}

/** 올리기 행 — 묶인 작업·올린 사람은 따로 안 주면 JOB 그대로 */
function store(row: (Pick<UploadRow, 'analysisId' | 'pageCount'> & Partial<UploadRow>) | null, files: Record<string, Buffer>): PhotoStore {
  const full: UploadRow | null = row ? { ingestJobId: JOB_ID, createdBy: OWNER, ...row } : null;
  return { readUpload: vi.fn(async () => full), download: vi.fn(async (path: string) => files[path] ?? null) };
}

describe('jobNameBoxes', () => {
  it('batches.names.boxes 에서 모양이 맞는 칸만', () => {
    const job = { batches: { names: { boxes: [{ page: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.1 }, { page: 0, x: 0, y: 0, w: 1, h: 1 }, 'x'] } } };
    expect(jobNameBoxes(job)).toEqual([{ page: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.1 }]);
    expect(jobNameBoxes({ batches: {} })).toEqual([]);
    expect(jobNameBoxes({ batches: { names: { boxes: 'no' } } })).toEqual([]);
  });
});

describe('openJobPhotos', () => {
  it('이 분석에 묶인 올리기만 열고, 쪽은 하나씩 읽는다', async () => {
    const s = store({ analysisId: ANALYSIS, pageCount: 2 }, { [`${UPLOAD}/2.jpg`]: await jpeg() });
    const photos = await openJobPhotos(JOB, s);
    expect(photos?.pageCount).toBe(2);
    expect(await photos?.page(2)).toMatchObject({ width: 60, height: 80 });
    expect(await photos?.page(1)).toBeNull();
    expect(await photos?.page(3)).toBeNull();
    expect(s.download).toHaveBeenCalledTimes(2);
  });

  it('다른 분석에 묶였거나 행이 없거나 쪽 수가 이상하면 null', async () => {
    expect(await openJobPhotos(JOB, store({ analysisId: 'other', pageCount: 1 }, {}))).toBeNull();
    expect(await openJobPhotos(JOB, store(null, {}))).toBeNull();
    expect(await openJobPhotos(JOB, store({ analysisId: ANALYSIS, pageCount: 31 }, {}))).toBeNull();
    expect(await openJobPhotos({ ...JOB, analysisId: null }, store(null, {}))).toBeNull();
  });

  it('코덱스 22R: 확인대기가 아니거나 다른 작업·다른 사람의 올리기면 분석이 맞아도 null', async () => {
    const files = { [`${UPLOAD}/1.jpg`]: await jpeg() };
    const ok = { analysisId: ANALYSIS, pageCount: 1 };
    expect(await openJobPhotos(JOB, store(ok, files))).not.toBeNull();
    for (const status of ['건너뜀', '대기', '진행중', '완료', '취소', '실패'] as const) {
      expect(await openJobPhotos({ ...JOB, status }, store(ok, files))).toBeNull();
    }
    expect(await openJobPhotos(JOB, store({ ...ok, ingestJobId: 'other-job' }, files))).toBeNull();
    expect(await openJobPhotos(JOB, store({ ...ok, ingestJobId: null }, files))).toBeNull();
    expect(await openJobPhotos(JOB, store({ ...ok, createdBy: 'other-teacher' }, files))).toBeNull();
    expect(await openJobPhotos(JOB, store({ ...ok, createdBy: null }, files))).toBeNull();
  });

  it('JPEG 가 아닌 파일은 null', async () => {
    const photos = await openJobPhotos(JOB, store({ analysisId: ANALYSIS, pageCount: 1 }, { [`${UPLOAD}/1.jpg`]: Buffer.from('png') }));
    expect(await photos?.page(1)).toBeNull();
  });
});

describe('openCommittedPhotos', () => {
  it('넣은 작업은 분석 묶임과 상관없이 upload_id 로 연다(분석을 지웠거나 다시 묶었어도)', async () => {
    const s = store({ analysisId: null, pageCount: 1 }, { [`${UPLOAD}/1.jpg`]: await jpeg() });
    const photos = await openCommittedPhotos({ uploadId: UPLOAD }, s);
    expect(photos?.pageCount).toBe(1);
    expect(await photos?.page(1)).toMatchObject({ width: 60, height: 80 });
    expect(await openCommittedPhotos({ uploadId: UPLOAD }, store({ analysisId: 'other', pageCount: 1 }, {}))).not.toBeNull();
  });

  it('사진 행이 없거나 upload_id 가 없거나 쪽 수가 이상하면 null', async () => {
    expect(await openCommittedPhotos({ uploadId: UPLOAD }, store(null, {}))).toBeNull();
    expect(await openCommittedPhotos({ uploadId: null }, store({ analysisId: null, pageCount: 1 }, {}))).toBeNull();
    expect(await openCommittedPhotos({ uploadId: UPLOAD }, store({ analysisId: null, pageCount: 0 }, {}))).toBeNull();
  });
});

describe('fitJpeg', () => {
  it('한 변 상한에 맞추고 작은 것은 키우지 않는다', async () => {
    const big = await sharp(await fitJpeg(await jpeg(400, 200), 100)).metadata();
    expect([big.width, big.height]).toEqual([100, 50]);
    const small = await sharp(await fitJpeg(await jpeg(40, 20), 100)).metadata();
    expect([small.width, small.height]).toEqual([40, 20]);
  });
});

describe('parseFigureQuery', () => {
  it('미리보기 주소와 짝이고, 범위를 벗어나면 null', () => {
    const fig = { page: 2, x: 0.1, y: 0.2, w: 0.3, h: 0.4 };
    const url = new URL(figurePreviewUrl('job', fig), 'http://x');
    expect(parseFigureQuery(url.searchParams, 2)).toEqual(fig);
    expect(parseFigureQuery(url.searchParams, 1)).toBeNull();
    expect(parseFigureQuery(new URLSearchParams('page=1&x=0&y=0&w=0&h=1'), 1)).toBeNull();
    expect(parseFigureQuery(new URLSearchParams('page=1&x=0&y=0&w=1'), 1)).toBeNull();
    expect(parseFigureQuery(new URLSearchParams('page=1.5&x=0&y=0&w=1&h=1'), 2)).toBeNull();
  });
});
