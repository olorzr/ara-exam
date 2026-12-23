import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleDraft } from './test-fixtures';

const { authFetch } = vi.hoisted(() => ({ authFetch: vi.fn() }));
vi.mock('@/lib/auth-fetch', () => ({ authFetch }));

import { confirmReview, discardReview, fetchImageBlob, fetchMyJobs, fetchReview, saveReviewEdits } from './review-client';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const JOB = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

describe('review-client', () => {
  beforeEach(() => authFetch.mockReset());

  it('목록', async () => {
    authFetch.mockResolvedValue(json(200, { ok: true, jobs: [{ id: 'x' }], isAdmin: true }));
    expect(await fetchMyJobs()).toEqual({ ok: true, jobs: [{ id: 'x' }], isAdmin: true });
  });

  it('초안 — 모양이 틀린 초안은 null', async () => {
    authFetch.mockResolvedValueOnce(json(200, { ok: true, job: { id: JOB }, draft: sampleDraft() }));
    const good = await fetchReview(JOB);
    expect(good.ok && good.draft?.problems).toHaveLength(1);
    authFetch.mockResolvedValueOnce(json(200, { ok: true, job: { id: JOB }, draft: { bad: 1 } }));
    const bad = await fetchReview(JOB);
    expect(bad.ok && bad.draft).toBeNull();
  });

  it('실패 코드와 닮은 작품명을 읽는다', async () => {
    const suspects = [{ title: 'a', similar: 'b', author: 'c', reason: 'd' }];
    authFetch.mockResolvedValue(json(409, { ok: false, code: 'similar_title', suspects }));
    expect(await confirmReview(JOB, 1)).toEqual({ ok: false, code: 'similar_title', suspects });
  });

  it('저장은 PATCH 로 판·고친 것을 싣는다', async () => {
    authFetch.mockResolvedValue(json(200, { ok: true, rev: 2, draft: sampleDraft() }));
    const res = await saveReviewEdits(JOB, 1, []);
    expect(res.ok && res.rev).toBe(2);
    const [url, init] = authFetch.mock.calls[0];
    expect(url).toBe(`/api/auto-ingest/${JOB}`);
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body)).toEqual({ rev: 1, edits: [] });
  });

  it('응답을 못 읽거나 연결이 끊기면 failed, 401 은 unauthorized', async () => {
    authFetch.mockResolvedValueOnce(new Response('oops', { status: 500 }));
    expect(await discardReview(JOB)).toEqual({ ok: false, code: 'failed' });
    authFetch.mockResolvedValueOnce(new Response('', { status: 401 }));
    expect(await discardReview(JOB)).toEqual({ ok: false, code: 'unauthorized' });
    authFetch.mockRejectedValueOnce(new Error('net'));
    expect(await discardReview(JOB)).toEqual({ ok: false, code: 'failed' });
  });

  it('사진은 Blob, 실패면 null', async () => {
    authFetch.mockResolvedValueOnce(new Response(new Blob(['x']), { status: 200 }));
    expect(await fetchImageBlob('/p')).toBeInstanceOf(Blob);
    authFetch.mockResolvedValueOnce(new Response('', { status: 404 }));
    expect(await fetchImageBlob('/p')).toBeNull();
  });
});
