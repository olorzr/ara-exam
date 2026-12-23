import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import type { BankStore } from './bank-assets';
import { confirmJob, confirmPrecheck, type ConfirmDeps } from './confirm';
import { parseJobRow } from './job-row';
import type { RpcErrorLike } from './rpc';
import type { AutoIngestJob } from './types';
import { sampleDraft, sampleJobRow } from './test-fixtures';

const ANALYSIS = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const NOW = Date.parse('2026-12-23T00:00:00Z');

function job(over: Record<string, unknown> = {}): AutoIngestJob {
  const j = parseJobRow(sampleJobRow({
    status: '확인대기', draft: sampleDraft(), draft_rev: 2, lease_token: null, expires_at: '2027-01-20T00:00:00Z', ...over,
  }));
  if (!j) throw new Error('견본이 틀렸다');
  return j;
}
const ACTOR = { jobId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', actorId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', isAdmin: false };

type RpcReply = { data: unknown; error: RpcErrorLike | null };
const TOKEN = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const LEASE: RpcReply = { data: { ok: true, token: TOKEN }, error: null };
const OK: RpcReply = { data: true, error: null };

/** 차례 기록 — RPC 이름과 'put' 을 부른 순서대로 */
async function deps(rpcResult: RpcReply, reread: AutoIngestJob | null = null, begin: RpcReply = LEASE, putOk = true) {
  const img = await sharp({ create: { width: 100, height: 140, channels: 3, background: '#fff' } }).jpeg().toBuffer();
  const files = new Map<string, Buffer>();
  const order: string[] = [];
  const bank: BankStore = {
    put: vi.fn(async (p: string, b: Buffer) => { order.push('put'); if (putOk) files.set(p, b); return putOk; }),
  };
  const rpc = vi.fn<(fn: string, args?: Record<string, unknown>) => Promise<RpcReply>>(async (fn) => {
    order.push(fn);
    if (fn === 'auto_ingest_begin_confirm') return begin;
    if (fn === 'auto_ingest_end_confirm' || fn === 'auto_ingest_assets_done') return OK;
    return rpcResult;
  });
  const d: ConfirmDeps = {
    rpc: { rpc },
    assets: { photos: { readUpload: async () => ({ analysisId: ANALYSIS, pageCount: 1, ingestJobId: null, createdBy: null }), download: async () => img }, bank },
    reread: async () => ({ ok: true, value: reread }),
    now: () => NOW,
  };
  return { d, files, rpc, bank, order };
}

describe('confirmPrecheck', () => {
  it('상태·판·기한·막는 경고를 올리기 전에 거른다', () => {
    expect(confirmPrecheck(job(), 2, NOW)).toBeNull();
    expect(confirmPrecheck(job({ status: '대기' }), 2, NOW)).toBe('not_ready');
    expect(confirmPrecheck(job(), 1, NOW)).toBe('stale_rev');
    expect(confirmPrecheck(job({ expires_at: '2026-12-01T00:00:00Z' }), 2, NOW)).toBe('expired');
    expect(confirmPrecheck(job({ warnings: [{ code: 'x', level: 'block', message: 'm' }] }), 2, NOW)).toBe('blocked');
  });

  it('사진 때문에 닫힌 작업은 not_ready 가 아니라 photo_changed(코덱스 27R) — 까닭 없는 취소는 not_ready', () => {
    expect(confirmPrecheck(job({ status: '취소', draft: null, cancel_reason: 'photo_changed' }), 2, NOW)).toBe('photo_changed');
    // 29R — 분석을 지워 닫힌 작업은 analysis_gone
    expect(confirmPrecheck(job({ status: '취소', draft: null, cancel_reason: 'analysis_gone' }), 2, NOW)).toBe('analysis_gone');
    expect(confirmPrecheck(job({ status: '취소', draft: null }), 2, NOW)).toBe('not_ready');
    expect(confirmPrecheck(job({ cancel_reason: null }), 2, NOW)).toBeNull();
  });
});

describe('confirmJob', () => {
  it('먼저 commit, 그다음 올리기 — 다 올리면 assets_done', async () => {
    const { d, files, rpc, order } = await deps({ data: { ok: true, source_id: 'src-1' }, error: null });
    expect(await confirmJob(job(), ACTOR, 2, d)).toEqual({ ok: true, sourceId: 'src-1', assetsPending: false });
    expect(files.size).toBe(2);
    expect(rpc).toHaveBeenCalledWith('auto_ingest_commit',
      { p_job_id: ACTOR.jobId, p_actor: ACTOR.actorId, p_is_admin: false, p_rev: 2, p_token: TOKEN });
    expect(order).toEqual(['auto_ingest_begin_confirm', 'auto_ingest_commit', 'put', 'put', 'auto_ingest_assets_done']);
    // 끝내기는 확인 임대 토큰으로(commit 이 올리기 토큰으로 옮겨 둔다)
    expect(rpc).toHaveBeenCalledWith('auto_ingest_assets_done', { p_job_id: ACTOR.jobId, p_token: TOKEN });
  });

  it('커밋 전에는 올리기 호출이 0번이다', async () => {
    const { d, order } = await deps({ data: { ok: true, source_id: 'src-1' }, error: null });
    await confirmJob(job(), ACTOR, 2, d);
    expect(order.slice(0, order.indexOf('auto_ingest_commit'))).not.toContain('put');
  });

  it('못 다 올리면 넣기는 성공 + assetsPending — assets_done 은 부르지 않는다(크론이 채운다)', async () => {
    const { d, order } = await deps({ data: { ok: true, source_id: 'src-1' }, error: null }, null, LEASE, false);
    expect(await confirmJob(job(), ACTOR, 2, d)).toEqual({ ok: true, sourceId: 'src-1', assetsPending: true });
    expect(order).not.toContain('auto_ingest_assets_done');
  });

  it('올리다 던져도 넣기는 성공 + assetsPending', async () => {
    const { d, bank } = await deps({ data: { ok: true, source_id: 'src-1' }, error: null });
    bank.put = vi.fn(async () => { throw new Error('boom'); });
    expect(await confirmJob(job(), ACTOR, 2, d)).toEqual({ ok: true, sourceId: 'src-1', assetsPending: true });
  });

  it('임대를 못 잡으면(busy·analysis_changed) 커밋도 올리기도 없다', async () => {
    const { d, bank, order } = await deps(LEASE, null, { data: { ok: false, code: 'busy' }, error: null });
    expect(await confirmJob(job(), ACTOR, 2, d)).toEqual({ ok: false, code: 'busy' });
    const b = await deps(LEASE, null, { data: { ok: false, code: 'analysis_changed' }, error: null });
    expect(await confirmJob(job(), ACTOR, 2, b.d)).toEqual({ ok: false, code: 'analysis_changed' });
    // 코덱스 26R — 사진 칸이 비거나 바뀐 분석: 임대 단계에서 photo_changed(작업은 DB 가 닫았다)
    const c = await deps(LEASE, null, { data: { ok: false, code: 'photo_changed' }, error: null });
    expect(await confirmJob(job(), ACTOR, 2, c.d)).toEqual({ ok: false, code: 'photo_changed' });
    expect(bank.put).not.toHaveBeenCalled();
    expect(order).toEqual(['auto_ingest_begin_confirm']);
  });

  it('임대를 잃었으면(confirm_lost) 올리지도 풀지도 않는다', async () => {
    const { d, order } = await deps({ data: { ok: false, code: 'confirm_lost' }, error: null });
    expect(await confirmJob(job(), ACTOR, 2, d)).toEqual({ ok: false, code: 'confirm_lost' });
    expect(order).toEqual(['auto_ingest_begin_confirm', 'auto_ingest_commit']);
  });

  it('닮은 작품명이면 올리지 않고 임대를 풀고 suspects 를 돌려준다', async () => {
    const detail = JSON.stringify([{ title: '동백꽃', similar: '동백 꽃', author: '김유정', reason: 'spacing' }]);
    const { d, order } = await deps({ data: null, error: { code: 'P0001', message: 'auto_ingest_similar_title', details: detail } });
    expect(await confirmJob(job(), ACTOR, 2, d)).toEqual({
      ok: false, code: 'similar_title', suspects: [{ title: '동백꽃', similar: '동백 꽃', author: '김유정', reason: 'spacing' }],
    });
    expect(order).toEqual(['auto_ingest_begin_confirm', 'auto_ingest_commit', 'auto_ingest_end_confirm']);
  });

  it('거절 코드(already_in_bank 등)면 올리지 않고 임대를 푼다(인자 둘)', async () => {
    const { d, rpc, bank } = await deps({ data: { ok: false, code: 'already_in_bank' }, error: null });
    expect(await confirmJob(job(), ACTOR, 2, d)).toEqual({ ok: false, code: 'already_in_bank' });
    expect(rpc).toHaveBeenCalledWith('auto_ingest_end_confirm', { p_job_id: ACTOR.jobId, p_token: TOKEN });
    expect(bank.put).not.toHaveBeenCalled();
  });

  it('결과를 모르면 다시 읽어 완료면 성공(올리기가 남았으면 올린다), 아니면 commit_unknown', async () => {
    const done = job({ status: '완료', source_id: 'src-9', assets_pending: true });
    const a = await deps({ data: null, error: { message: 'fetch failed' } }, done);
    expect(await confirmJob(job(), ACTOR, 2, a.d)).toEqual({ ok: true, sourceId: 'src-9', assetsPending: false });
    expect(a.files.size).toBe(2);
    const settled = await deps({ data: null, error: { message: 'fetch failed' } }, job({ status: '완료', source_id: 'src-9' }));
    expect(await confirmJob(job(), ACTOR, 2, settled.d)).toEqual({ ok: true, sourceId: 'src-9', assetsPending: false });
    expect(settled.bank.put).not.toHaveBeenCalled();
    const b = await deps({ data: null, error: { message: 'fetch failed' } }, job());
    expect(await confirmJob(job(), ACTOR, 2, b.d)).toEqual({ ok: false, code: 'commit_unknown' });
    expect(b.bank.put).not.toHaveBeenCalled();
    expect(b.order).not.toContain('auto_ingest_end_confirm');
  });

  it('앞 검사에 걸리면 아무것도 부르지 않는다', async () => {
    const { d, bank, rpc } = await deps({ data: { ok: true, source_id: 'x' }, error: null });
    expect(await confirmJob(job(), ACTOR, 1, d)).toEqual({ ok: false, code: 'stale_rev' });
    expect(bank.put).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });
});
