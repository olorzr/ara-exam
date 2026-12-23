// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/require-session', async () => (await import('@/lib/auto-ingest/route-test-kit')).sessionModule);
vi.mock('@/lib/supabase-admin', async () => (await import('@/lib/auto-ingest/route-test-kit')).adminModule);

const { kit, resetKit, loginAsAdmin, req, OWNER_ID } = await import('@/lib/auto-ingest/route-test-kit');
const { GET } = await import('./route');

const call = () => GET(req('/api/auto-ingest/mine') as unknown as Parameters<typeof GET>[0]);

beforeEach(async () => { await resetKit(); });

describe('GET /api/auto-ingest/mine', () => {
  it('로그인이 없으면 401', async () => {
    kit.user = null;
    expect((await call()).status).toBe(401);
  });

  it('선생님은 자기 작업만(owner_id 로 거른다), 살아 있는 상태만', async () => {
    kit.list = { data: [
      { id: 'j1', owner_id: OWNER_ID, school_name: '검증중학교', year: 2025, grade: '중2', semester: 1, exam_type: '중간',
        subject: null, status: '확인대기', expires_at: null, created_at: '2026-12-23T00:00:00Z' },
      { id: 'bad', status: '???' },
    ], error: null };
    const res = await call();
    const body = await res.json();
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(body.jobs).toEqual([expect.objectContaining({ id: 'j1', mine: true, schoolName: '검증중학교', status: '확인대기' })]);
    expect(kit.listCalls).toContainEqual(['eq', ['owner_id', OWNER_ID]]);
    expect(kit.listCalls).toContainEqual(['in', ['status', ['대기', '진행중', '확인대기']]]);
  });

  it('원장은 거르지 않는다', async () => {
    loginAsAdmin();
    const body = await (await call()).json();
    expect(body.isAdmin).toBe(true);
    expect(kit.listCalls.some(([name]) => name === 'eq')).toBe(false);
  });

  it('표가 아직 없으면 빈 목록 + unavailable, 그 밖의 오류는 500', async () => {
    kit.list = { data: null, error: { code: 'PGRST205', message: 'x' } };
    expect(await (await call()).json()).toEqual({ ok: true, jobs: [], unavailable: true });
    kit.list = { data: null, error: { code: 'XX000', message: 'x' } };
    const res = await call();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ ok: false, code: 'db_error' });
  });
});
