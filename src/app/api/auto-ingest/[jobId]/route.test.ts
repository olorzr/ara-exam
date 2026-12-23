// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UNREAD_HTML } from '@/lib/auto-ingest/unread';

vi.mock('@/lib/require-session', async () => (await import('@/lib/auto-ingest/route-test-kit')).sessionModule);
vi.mock('@/lib/supabase-admin', async () => (await import('@/lib/auto-ingest/route-test-kit')).adminModule);

const { kit, resetKit, loginAsAdmin, loginAsOther, reviewRow, req, ctx, JOB_ID } = await import('@/lib/auto-ingest/route-test-kit');
const { GET, PATCH } = await import('./route');
const { sampleDraft } = await import('@/lib/auto-ingest/test-fixtures');

const Q = '00000000-0000-4000-8000-000000000003';
type Req = Parameters<typeof GET>[0];
const get = (id = JOB_ID) => GET(req(`/api/auto-ingest/${id}`) as unknown as Req, ctx({ jobId: id }));
const patch = (body: unknown) => PATCH(req(`/api/auto-ingest/${JOB_ID}`, { method: 'PATCH', body }) as unknown as Req, ctx({ jobId: JOB_ID }));

beforeEach(async () => { await resetKit(); });

describe('GET /api/auto-ingest/[jobId]', () => {
  it('주인에게 작업 모양과 초안을 준다 — 임대 토큰·이름 칸은 없다', async () => {
    const res = await get();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(body.job).toMatchObject({ id: JOB_ID, mine: true, status: '확인대기', draftRev: 2 });
    expect(body.draft.problems).toHaveLength(1);
    expect(JSON.stringify(body)).not.toContain('boxes');
  });

  it('닫힌 작업은 초안을 싣지 않는다', async () => {
    kit.row = reviewRow({ status: '완료' });
    const body = await (await get()).json();
    expect(body.job).toMatchObject({ status: '완료' });
    expect(body.draft).toBeNull();
  });

  it('분석이 지워진 확인 전 작업은 410 analysis_gone, 닫힌 작업은 그대로 본다(코덱스 11R)', async () => {
    kit.row = reviewRow({ analysis_id: null });
    const res = await get();
    expect(res.status).toBe(410);
    expect(await res.json()).toMatchObject({ code: 'analysis_gone' });
    kit.row = reviewRow({ analysis_id: null, status: '취소', draft: null });
    expect((await get()).status).toBe(200);
  });

  it('다른 선생님은 403, 원장은 본다, 없는 작업 404, 틀린 id 400', async () => {
    loginAsOther();
    expect((await get()).status).toBe(403);
    loginAsAdmin();
    expect((await get()).status).toBe(200);
    kit.row = null;
    expect((await get()).status).toBe(404);
    expect((await get('nope')).status).toBe(400);
  });
});

describe('PATCH /api/auto-ingest/[jobId]', () => {
  it('고친 것을 지금 초안에 적용해 update_draft 로 넘긴다', async () => {
    kit.rpc.mockResolvedValue({ data: { ok: true, rev: 3 }, error: null });
    const res = await patch({ rev: 2, edits: [{ op: 'answer', problemId: Q, answer: '④' }] });
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, rev: 3 });
    expect(body.draft.problems[0]).toMatchObject({ answer: '4', answerSource: '선생님 입력' });
    const [fn, args] = kit.rpc.mock.calls[0] as [string, Record<string, unknown>];
    expect(fn).toBe('auto_ingest_update_draft');
    expect(args).toMatchObject({ p_job_id: JOB_ID, p_rev: 2, p_is_admin: false });
    expect((args.p_draft as { warnings: unknown[] }).warnings).toHaveLength(1);
  });

  it('판이 다르면 409 stale_rev(부르지 않는다), 틀린 값은 422, 본문이 틀리면 400', async () => {
    const stale = await patch({ rev: 1, edits: [{ op: 'points', problemId: Q, points: 3 }] });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ code: 'stale_rev' });
    expect((await patch({ rev: 2, edits: [{ op: 'answer', problemId: Q, answer: '9' }] })).status).toBe(422);
    expect((await patch({ rev: 2, edits: 'x' })).status).toBe(422);
    expect((await patch({ edits: [] })).status).toBe(400);
    expect(kit.rpc).not.toHaveBeenCalled();
  });

  it('한 지문에 같은 작품명이 둘 생기면 422 duplicate_work(부르지 않는다) — 한 번에 둘 다 바꾸면 된다', async () => {
    const draft = sampleDraft();
    draft.passages[0].works = [{ label: '', title: '동백꽃', author: '김유정' }, { label: '', title: '봄봄', author: '김유정' }];
    kit.row = reviewRow({ draft });
    const P = draft.passages[0].id;
    const dup = await patch({ rev: 2, edits: [{ op: 'work', passageId: P, index: 0, title: '봄봄', author: '김유정' }] });
    expect(dup.status).toBe(422);
    expect(await dup.json()).toMatchObject({ code: 'duplicate_work' });
    expect(kit.rpc).not.toHaveBeenCalled();
    kit.rpc.mockResolvedValue({ data: { ok: true, rev: 3 }, error: null });
    const both = await patch({ rev: 2, edits: [
      { op: 'work', passageId: P, index: 0, title: '봄봄', author: '김유정' },
      { op: 'work', passageId: P, index: 1, title: '동백꽃', author: '김유정' },
    ] });
    expect(both.status).toBe(200);
  });

  it('번호가 겹치는 저장은 422 duplicate_number(부르지 않는다)', async () => {
    const draft = sampleDraft();
    const other = { ...draft.problems[0], id: '00000000-0000-4000-8000-000000000009', number: draft.problems[0].number + 1 };
    kit.row = reviewRow({ draft: { ...draft, problems: [...draft.problems, other] } });
    const res = await patch({ rev: 2, edits: [{ op: 'number', problemId: Q, number: other.number }] });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: 'duplicate_number' });
    expect(kit.rpc).not.toHaveBeenCalled();
  });

  it('못 읽은 본문을 고치면 막힘이 풀린 초안을 저장한다', async () => {
    const draft = sampleDraft();
    const warning = { code: 'body_unread', level: 'block' as const, message: 'm', target: { kind: 'problem' as const, id: Q, label: '1번' } };
    kit.row = reviewRow({ draft: { ...draft, problems: [{ ...draft.problems[0], html: UNREAD_HTML }], warnings: [warning] } });
    kit.rpc.mockResolvedValue({ data: { ok: true, rev: 3 }, error: null });
    const res = await patch({ rev: 2, edits: [{ op: 'html', id: Q, html: '<p>새 물음</p>' }] });
    expect(res.status).toBe(200);
    const [, args] = kit.rpc.mock.calls[0] as [string, { p_draft: { warnings: unknown[] } }];
    expect(args.p_draft.warnings).toEqual([]);
  });

  it('띄어쓰기만 다른 작품명도 미리 거르고, SQL 이 은행 규칙(동의어 등)으로 거절해도 422 duplicate_work', async () => {
    const draft = sampleDraft();
    draft.passages[0].works = [{ label: '', title: '동백꽃', author: '김유정' }, { label: '', title: '봄봄', author: '김유정' }];
    kit.row = reviewRow({ draft });
    const P = draft.passages[0].id;
    const spaced = await patch({ rev: 2, edits: [{ op: 'work', passageId: P, index: 1, title: '동백 꽃', author: '김유정' }] });
    expect(spaced.status).toBe(422);
    expect(kit.rpc).not.toHaveBeenCalled();
    kit.rpc.mockResolvedValue({ data: { ok: false, code: 'bad_draft', part: 'work_dupes' }, error: null });
    const alias = await patch({ rev: 2, edits: [{ op: 'work', passageId: P, index: 1, title: '동백나무꽃', author: '김유정' }] });
    expect(alias.status).toBe(422);
    expect(await alias.json()).toMatchObject({ code: 'duplicate_work' });
  });

  it('작품명 하나에 여러 작품(· 이음)이면 422 split_work — 미리 거르고, SQL 의 work_split 도 같은 코드(코덱스 5R)', async () => {
    const draft = sampleDraft();
    kit.row = reviewRow({ draft });
    const P = draft.passages[0].id;
    const joined = await patch({ rev: 2, edits: [{ op: 'work', passageId: P, index: 0, title: '동백꽃 · 봄봄', author: '김유정' }] });
    expect(joined.status).toBe(422);
    expect(await joined.json()).toMatchObject({ code: 'split_work' });
    expect(kit.rpc).not.toHaveBeenCalled();
    kit.rpc.mockResolvedValue({ data: { ok: false, code: 'bad_draft', part: 'work_split' }, error: null });
    const sql = await patch({ rev: 2, edits: [{ op: 'work', passageId: P, index: 0, title: '동백꽃', author: '김유정' }] });
    expect(sql.status).toBe(422);
    expect(await sql.json()).toMatchObject({ code: 'split_work' });
  });

  it('분석이 지워진 확인 전 작업은 410 analysis_gone(부르지 않는다)', async () => {
    kit.row = reviewRow({ analysis_id: null });
    const res = await patch({ rev: 2, edits: [{ op: 'points', problemId: Q, points: 3 }] });
    expect(res.status).toBe(410);
    expect(await res.json()).toMatchObject({ code: 'analysis_gone' });
    expect(kit.rpc).not.toHaveBeenCalled();
  });

  it('사진 때문에 닫힌 작업은 410 photo_changed(부르지 않는다, 코덱스 27R)', async () => {
    kit.row = reviewRow({ status: '취소', draft: null, cancel_reason: 'photo_changed' });
    const res = await patch({ rev: 2, edits: [{ op: 'points', problemId: Q, points: 3 }] });
    expect(res.status).toBe(410);
    expect(await res.json()).toMatchObject({ code: 'photo_changed' });
    expect(kit.rpc).not.toHaveBeenCalled();
  });

  it('분석을 지워 닫힌 작업은 410 analysis_gone(부르지 않는다, 코덱스 29R)', async () => {
    kit.row = reviewRow({ status: '취소', draft: null, analysis_id: null, cancel_reason: 'analysis_gone' });
    const res = await patch({ rev: 2, edits: [{ op: 'points', problemId: Q, points: 3 }] });
    expect(res.status).toBe(410);
    expect(await res.json()).toMatchObject({ code: 'analysis_gone' });
    expect(kit.rpc).not.toHaveBeenCalled();
  });

  it('확인대기가 아니면 409 not_ready, DB 의 stale_rev 도 409', async () => {
    kit.row = reviewRow({ status: '완료' });
    expect((await patch({ rev: 2, edits: [{ op: 'points', problemId: Q, points: 3 }] })).status).toBe(409);
    kit.row = reviewRow();
    kit.rpc.mockResolvedValue({ data: { ok: false, code: 'stale_rev' }, error: null });
    const res = await patch({ rev: 2, edits: [{ op: 'points', problemId: Q, points: 3 }] });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'stale_rev' });
  });
});
