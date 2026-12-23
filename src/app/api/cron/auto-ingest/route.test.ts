// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 자동 적재 크론 — 비밀 없으면 503, 틀리면 401, 스위치 꺼지면 skipped, 켜지면 크론 한 번을 돌린다.
 */

const tick = vi.fn(async () => ({ sweep: null, job: null, notified: 0, errors: [] as string[] }));

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }));
vi.mock('@/lib/auto-ingest/cron-deps', () => ({ buildCronDeps: () => ({}) }));
vi.mock('@/lib/auto-ingest/cron', async (orig) => ({
  ...(await orig<typeof import('@/lib/auto-ingest/cron')>()),
  runCronTick: tick,
}));

const { GET, maxDuration } = await import('./route');

function call(auth?: string) {
  const headers = auth === undefined ? undefined : { authorization: auth };
  return GET(new Request('http://x/api/cron/auto-ingest', { headers }) as unknown as Parameters<typeof GET>[0]);
}

beforeEach(() => {
  tick.mockClear();
  vi.stubEnv('CRON_SECRET', 'secret-value');
  vi.stubEnv('AUTO_INGEST_ENABLED', '1');
});
afterEach(() => vi.unstubAllEnvs());

describe('GET /api/cron/auto-ingest', () => {
  it('함수 시한은 800초', () => {
    expect(maxDuration).toBe(800);
  });

  it('CRON_SECRET 이 없으면 거부한다', async () => {
    vi.stubEnv('CRON_SECRET', '');
    const res = await call('Bearer ');
    expect(res.status).toBe(503);
    expect(tick).not.toHaveBeenCalled();
  });

  it('비밀이 틀리거나 없으면 401', async () => {
    expect((await call('Bearer nope')).status).toBe(401);
    expect((await call()).status).toBe(401);
    expect((await call('secret-value')).status).toBe(401);
    expect(tick).not.toHaveBeenCalled();
  });

  it('스위치가 꺼져 있으면 아무것도 안 한다', async () => {
    vi.stubEnv('AUTO_INGEST_ENABLED', '0');
    const res = await call('Bearer secret-value');
    await expect(res.json()).resolves.toEqual({ ok: true, skipped: 'off' });
    expect(tick).not.toHaveBeenCalled();
  });

  it('켜져 있으면 크론 한 번을 돌리고 요약을 돌려준다', async () => {
    const res = await call('Bearer secret-value');
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ ok: true, notified: 0, job: null });
    expect(tick).toHaveBeenCalledTimes(1);
  });

  it('크론이 던지면 500, 내용은 싣지 않는다', async () => {
    tick.mockRejectedValueOnce(new Error('db down'));
    const res = await call('Bearer secret-value');
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ ok: false, reason: 'failed' });
  });
});
