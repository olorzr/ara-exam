// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BankStore } from '@/lib/auto-ingest/bank-assets';

const files = new Map<string, Buffer>();
let putOk = true;
const order: string[] = [];
const bank: BankStore = {
  put: async (p, b) => { order.push('put'); if (putOk) files.set(p, b); return putOk; },
};

vi.mock('@/lib/require-session', async () => (await import('@/lib/auto-ingest/route-test-kit')).sessionModule);
vi.mock('@/lib/supabase-admin', async () => (await import('@/lib/auto-ingest/route-test-kit')).adminModule);
vi.mock('@/lib/auto-ingest/photos', async (orig) => ({
  ...(await orig<typeof import('@/lib/auto-ingest/photos')>()),
  supabasePhotoStore: (await import('@/lib/auto-ingest/route-test-kit')).fakePhotoStore,
}));
vi.mock('@/lib/auto-ingest/bank-assets', async (orig) => ({
  ...(await orig<typeof import('@/lib/auto-ingest/bank-assets')>()),
  supabaseBankStore: () => bank,
}));

const { kit, resetKit, loginAsOther, reviewRow, req, ctx, JOB_ID } = await import('@/lib/auto-ingest/route-test-kit');
const { POST, maxDuration } = await import('./route');

const TOKEN = '00000000-0000-4000-8000-0000000000ff';
/** 함수 이름마다 답 — 넣기 임대는 늘 잡히고, 끝내기·올리기 끝은 true */
function rpcBy(commit: { data: unknown; error: unknown }) {
  kit.rpc.mockImplementation(async (fn: unknown) => {
    order.push(String(fn));
    if (fn === 'auto_ingest_begin_confirm') return { data: { ok: true, token: TOKEN }, error: null };
    if (fn === 'auto_ingest_end_confirm' || fn === 'auto_ingest_assets_done') return { data: true, error: null };
    return commit;
  });
}

const call = (body: unknown) => POST(req(`/api/auto-ingest/${JOB_ID}/confirm`, { method: 'POST', body }) as unknown as Parameters<typeof POST>[0],
  ctx({ jobId: JOB_ID }));

beforeEach(async () => {
  await resetKit();
  files.clear();
  order.length = 0;
  putOk = true;
});

describe('POST /api/auto-ingest/[jobId]/confirm', () => {
  it('넉넉한 시한(300초)', () => {
    expect(maxDuration).toBe(300);
  });

  it('먼저 commit, 그다음 쪽 사진·그림 올리기 — 성공이면 출처 id', async () => {
    rpcBy({ data: { ok: true, source_id: 'src-1' }, error: null });
    const res = await call({ rev: 2 });
    expect(await res.json()).toEqual({ ok: true, sourceId: 'src-1', assetsPending: false });
    expect(order).toEqual(['auto_ingest_begin_confirm', 'auto_ingest_commit', 'put', 'put', 'auto_ingest_assets_done']);
    expect([...files.keys()]).toEqual([
      'sources/00000000-0000-4000-8000-000000000001/pages/1.jpg', 'problems/00000000-0000-4000-8000-000000000003/figure-1.jpg',
    ]);
    expect(kit.rpc).toHaveBeenCalledWith('auto_ingest_begin_confirm', expect.objectContaining({ p_job_id: JOB_ID, p_rev: 2 }));
    expect(kit.rpc).toHaveBeenCalledWith('auto_ingest_commit', expect.objectContaining({ p_job_id: JOB_ID, p_rev: 2, p_token: TOKEN }));
  });

  it('못 다 올리면 성공 + assetsPending + 곧 채워져요 안내', async () => {
    rpcBy({ data: { ok: true, source_id: 'src-1' }, error: null });
    putOk = false;
    const body = await (await call({ rev: 2 })).json();
    expect(body).toMatchObject({ ok: true, sourceId: 'src-1', assetsPending: true });
    expect(body.warning).toContain('곧 채워져요');
    expect(order).not.toContain('auto_ingest_assets_done');
  });

  it('닮은 작품명이면 409 + suspects, 아무것도 올리지 않는다', async () => {
    const detail = JSON.stringify([{ title: '동백꽃', similar: '동백 꽃', author: '김유정', reason: 'spacing' }]);
    rpcBy({ data: null, error: { code: 'P0001', message: 'auto_ingest_similar_title', details: detail } });
    const res = await call({ rev: 2 });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ ok: false, code: 'similar_title', suspects: [expect.objectContaining({ similar: '동백 꽃' })] });
    expect(files.size).toBe(0);
  });

  it('막는 경고가 있거나 판이 다르면 올리지 않고 409, 본문이 틀리면 400, 남이면 403', async () => {
    kit.row = reviewRow({ warnings: [{ code: 'body_unread', level: 'block', message: '본문을 읽지 못했어요.' }] });
    expect(await (await call({ rev: 2 })).json()).toEqual({ ok: false, code: 'blocked' });
    kit.row = reviewRow();
    expect((await call({ rev: 1 })).status).toBe(409);
    expect((await call({})).status).toBe(400);
    loginAsOther();
    expect((await call({ rev: 2 })).status).toBe(403);
    expect(files.size).toBe(0);
    expect(kit.rpc).not.toHaveBeenCalled();
  });

  it('사진 때문에 닫힌 작업을 열어 둔 화면에서 확인하면 410 photo_changed, 까닭 없는 취소는 409 not_ready(코덱스 27R)', async () => {
    kit.row = reviewRow({ status: '취소', draft: null, cancel_reason: 'photo_changed' });
    const res = await call({ rev: 2 });
    expect(res.status).toBe(410);
    expect(await res.json()).toEqual({ ok: false, code: 'photo_changed' });
    // 29R — 분석을 지워 닫힌 작업도 410 analysis_gone
    kit.row = reviewRow({ status: '취소', draft: null, analysis_id: null, cancel_reason: 'analysis_gone' });
    const gone = await call({ rev: 2 });
    expect(gone.status).toBe(410);
    expect(await gone.json()).toEqual({ ok: false, code: 'analysis_gone' });
    kit.row = reviewRow({ status: '취소', draft: null });
    expect((await call({ rev: 2 })).status).toBe(409);
    expect(kit.rpc).not.toHaveBeenCalled();
    expect(files.size).toBe(0);
  });
});
