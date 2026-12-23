// @vitest-environment node
import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/require-session', async () => (await import('@/lib/auto-ingest/route-test-kit')).sessionModule);
vi.mock('@/lib/supabase-admin', async () => (await import('@/lib/auto-ingest/route-test-kit')).adminModule);
vi.mock('@/lib/auto-ingest/photos', async (orig) => ({
  ...(await orig<typeof import('@/lib/auto-ingest/photos')>()),
  supabasePhotoStore: (await import('@/lib/auto-ingest/route-test-kit')).fakePhotoStore,
}));

const { kit, resetKit, loginAsOther, loginAsAdmin, req, ctx, reviewRow, JOB_ID, OWNER_ID } = await import('@/lib/auto-ingest/route-test-kit');
const { GET } = await import('./route');

const call = (n: string) => GET(req(`/api/auto-ingest/${JOB_ID}/pages/${n}`) as unknown as Parameters<typeof GET>[0], ctx({ jobId: JOB_ID, n }));

beforeEach(async () => { await resetKit(); });

describe('GET /api/auto-ingest/[jobId]/pages/[n]', () => {
  it('이름 칸을 가린 JPEG 를 비공개·캐시 없이 준다', async () => {
    const res = await call('1');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const bytes = Buffer.from(await res.arrayBuffer());
    // 이름 칸(왼쪽 위 30% × 10%)은 회색으로 가려졌다
    const { data } = await sharp(bytes).extract({ left: 2, top: 2, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
    expect(data[0]).toBeLessThan(220);
  });

  it('쪽 번호가 틀리거나 쪽 수를 넘으면 400, 사진이 안 묶였으면 410, 남이면 403', async () => {
    expect((await call('0')).status).toBe(400);
    expect((await call('abc')).status).toBe(400);
    expect((await call('2')).status).toBe(400);
    kit.photos = { readUpload: async () => null, download: async () => null };
    expect((await call('1')).status).toBe(410);
    loginAsOther();
    expect((await call('1')).status).toBe(403);
  });

  it('코덱스 22R: 건너뜀·닫힌 작업이거나 묶음이 다른 작업·다른 사람 것이면 쪽을 주지 않는다(410)', async () => {
    const bound = kit.photos;
    for (const status of ['건너뜀', '완료', '취소', '진행중']) {
      kit.row = reviewRow({ status });
      expect((await call('1')).status).toBe(410);
    }
    kit.row = reviewRow();
    const row = { analysisId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', pageCount: 1 };
    kit.photos = { ...bound, readUpload: async () => ({ ...row, ingestJobId: 'ffffffff-0000-4000-8000-000000000000', createdBy: OWNER_ID }) };
    expect((await call('1')).status).toBe(410);
    kit.photos = { ...bound, readUpload: async () => ({ ...row, ingestJobId: JOB_ID, createdBy: 'ffffffff-ffff-4fff-8fff-ffffffffffff' }) };
    expect((await call('1')).status).toBe(410);
    kit.photos = bound;
    loginAsAdmin();
    expect((await call('1')).status).toBe(200);
  });
});
