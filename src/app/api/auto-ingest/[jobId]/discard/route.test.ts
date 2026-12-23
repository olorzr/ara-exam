// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/require-session', async () => (await import('@/lib/auto-ingest/route-test-kit')).sessionModule);
vi.mock('@/lib/supabase-admin', async () => (await import('@/lib/auto-ingest/route-test-kit')).adminModule);

const { kit, resetKit, loginAsAdmin, loginAsOther, req, ctx, JOB_ID, OWNER_ID } = await import('@/lib/auto-ingest/route-test-kit');
const { POST } = await import('./route');

const call = () => POST(req(`/api/auto-ingest/${JOB_ID}/discard`, { method: 'POST' }) as unknown as Parameters<typeof POST>[0],
  ctx({ jobId: JOB_ID }));

beforeEach(async () => { await resetKit(); });

describe('POST /api/auto-ingest/[jobId]/discard', () => {
  it('주인이 버리면 auto_ingest_discard 를 부르고 상태를 돌려준다', async () => {
    kit.rpc.mockResolvedValue({ data: { ok: true, status: '버림' }, error: null });
    expect(await (await call()).json()).toEqual({ ok: true, status: '버림' });
    expect(kit.rpc).toHaveBeenCalledWith('auto_ingest_discard', { p_job_id: JOB_ID, p_actor: OWNER_ID, p_is_admin: false });
  });

  it('원장은 p_is_admin 참, 다른 선생님은 403(부르지 않는다)', async () => {
    kit.rpc.mockResolvedValue({ data: { ok: true, status: '버림' }, error: null });
    loginAsAdmin();
    await call();
    expect(kit.rpc.mock.calls[0][1]).toMatchObject({ p_is_admin: true });
    kit.rpc.mockClear();
    loginAsOther();
    expect((await call()).status).toBe(403);
    expect(kit.rpc).not.toHaveBeenCalled();
  });

  it('DB 거절 코드는 표대로(not_ready → 409)', async () => {
    kit.rpc.mockResolvedValue({ data: { ok: false, code: 'not_ready' }, error: null });
    const res = await call();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ ok: false, code: 'not_ready' });
  });
});
