// @vitest-environment node
import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/require-session', async () => (await import('@/lib/auto-ingest/route-test-kit')).sessionModule);
vi.mock('@/lib/supabase-admin', async () => (await import('@/lib/auto-ingest/route-test-kit')).adminModule);
vi.mock('@/lib/auto-ingest/photos', async (orig) => ({
  ...(await orig<typeof import('@/lib/auto-ingest/photos')>()),
  supabasePhotoStore: (await import('@/lib/auto-ingest/route-test-kit')).fakePhotoStore,
}));

const { kit, resetKit, req, ctx, reviewRow, JOB_ID, OWNER_ID } = await import('@/lib/auto-ingest/route-test-kit');
const { GET } = await import('./route');

const call = (query: string) =>
  GET(req(`/api/auto-ingest/${JOB_ID}/figure?${query}`) as unknown as Parameters<typeof GET>[0], ctx({ jobId: JOB_ID }));

beforeEach(async () => { await resetKit(); });

describe('GET /api/auto-ingest/[jobId]/figure', () => {
  it('쪽 비율로 잘라 비공개 JPEG 로 준다', async () => {
    const res = await call('page=1&x=0.5&y=0.5&w=0.2&h=0.2');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const meta = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
    // 0.2 + 사방 2% 물림 → 폭 24px
    expect(meta.width).toBe(24);
  });

  it('쿼리가 틀리면 400, 사진이 없으면 410', async () => {
    expect((await call('page=2&x=0&y=0&w=0.5&h=0.5')).status).toBe(400);
    expect((await call('page=1&x=0&y=0&w=0&h=0.5')).status).toBe(400);
    kit.photos = { readUpload: async () => null, download: async () => null };
    expect((await call('page=1&x=0&y=0&w=0.5&h=0.5')).status).toBe(410);
  });

  it('코덱스 22R: 건너뜀 작업이거나 묶음이 다른 작업·다른 사람 것이면 그림을 주지 않는다(410)', async () => {
    const q = 'page=1&x=0&y=0&w=0.5&h=0.5';
    const bound = kit.photos;
    kit.row = reviewRow({ status: '건너뜀' });
    expect((await call(q)).status).toBe(410);
    kit.row = reviewRow();
    const row = { analysisId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', pageCount: 1 };
    kit.photos = { ...bound, readUpload: async () => ({ ...row, ingestJobId: null, createdBy: OWNER_ID }) };
    expect((await call(q)).status).toBe(410);
    kit.photos = { ...bound, readUpload: async () => ({ ...row, ingestJobId: JOB_ID, createdBy: null }) };
    expect((await call(q)).status).toBe(410);
    kit.photos = bound;
    expect((await call(q)).status).toBe(200);
  });
});
