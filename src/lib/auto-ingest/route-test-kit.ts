/**
 * 확인 화면 라우트 테스트 가짜 — 로그인·supabaseAdmin(표 읽기·rpc)·사진 저장소. 테스트 전용(index 에서 내보내지 않는다).
 *
 * 쓰는 법: `vi.mock('@/lib/require-session', async () => (await import('@/lib/auto-ingest/route-test-kit')).sessionModule)`
 * 처럼 모듈 자리에 끼우고, 테스트마다 `resetKit()` 뒤 `kit` 의 값을 바꾼다.
 */
import sharp from 'sharp';
import { vi, type Mock } from 'vitest';
import { ADMIN_EMAIL } from '@/lib/constants';
import type { PhotoStore } from './photos';
import { sampleDraft, sampleJobRow } from './test-fixtures';

/** 견본 작업 id·주인 */
export const JOB_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const OWNER_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ANALYSIS = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

interface KitState {
  user: { id: string; email: string } | null;
  row: Record<string, unknown> | null;
  readError: { code?: string; message?: string } | null;
  list: { data: unknown; error: { code?: string; message?: string } | null };
  listCalls: Array<[string, unknown]>;
  rpc: Mock<(...args: unknown[]) => unknown>;
  photos: PhotoStore;
}

/** 확인대기 견본 행 */
export function reviewRow(over: Record<string, unknown> = {}): Record<string, unknown> {
  return sampleJobRow({ status: '확인대기', draft: sampleDraft(), draft_rev: 2, lease_token: null, lease_until: null,
    expires_at: '2099-01-01T00:00:00Z', batches: { names: { boxes: [{ page: 1, x: 0, y: 0, w: 0.3, h: 0.1 }] } }, ...over });
}

/** 지금 가짜 상태 */
export const kit: KitState = {
  user: null, row: null, readError: null, list: { data: [], error: null }, listCalls: [], rpc: vi.fn<(...args: unknown[]) => unknown>(),
  photos: { readUpload: async () => null, download: async () => null },
};

/** 테스트마다 처음 상태로(주인 로그인 + 확인대기 행 + 1쪽 사진) */
export async function resetKit(): Promise<void> {
  const img = await sharp({ create: { width: 100, height: 140, channels: 3, background: '#fff' } }).jpeg().toBuffer();
  kit.user = { id: OWNER_ID, email: 'teacher@araeducation.co.kr' };
  kit.row = reviewRow();
  kit.readError = null;
  kit.list = { data: [], error: null };
  kit.listCalls = [];
  kit.rpc = vi.fn(async () => ({ data: null, error: null }));
  kit.photos = { readUpload: async () => ({ analysisId: ANALYSIS, pageCount: 1, ingestJobId: JOB_ID, createdBy: OWNER_ID }), download: async () => img };
}

/** 원장으로 로그인 */
export function loginAsAdmin(): void {
  kit.user = { id: 'ffffffff-ffff-4fff-8fff-ffffffffffff', email: ADMIN_EMAIL };
}

/** 다른 선생님으로 로그인 */
export function loginAsOther(): void {
  kit.user = { id: 'ffffffff-ffff-4fff-8fff-ffffffffffff', email: 'other@araeducation.co.kr' };
}

/** require-session 자리 */
export const sessionModule = {
  requireSession: async () => {
    if (kit.user) return { ok: true, user: kit.user };
    const { NextResponse } = await import('next/server');
    return { ok: false, response: NextResponse.json({ ok: false, reason: 'unauthorized' }, { status: 401 }) };
  },
};

function listChain(): Record<string, unknown> {
  const chain: Record<string, unknown> = {};
  for (const name of ['select', 'in', 'order', 'limit', 'eq']) {
    chain[name] = (...args: unknown[]) => { kit.listCalls.push([name, args]); return chain; };
  }
  chain.maybeSingle = async () => ({ data: kit.readError ? null : kit.row, error: kit.readError });
  chain.then = (yes: (r: unknown) => unknown) => Promise.resolve(kit.list).then(yes);
  return chain;
}

/** supabase-admin 자리 */
export const adminModule = {
  supabaseAdmin: {
    from: () => listChain(),
    rpc: (...args: unknown[]) => kit.rpc(...args),
    storage: { from: () => ({}) },
  },
};

/** photos 의 supabasePhotoStore 자리 — kit.photos 로 읽는다 */
export function fakePhotoStore(): PhotoStore {
  return { readUpload: (id) => kit.photos.readUpload(id), download: (p) => kit.photos.download(p) };
}

/**
 * 라우트에 넘길 요청.
 * @param url - 주소
 * @param init - 방법·본문
 * @returns 요청
 */
export function req(url: string, init: { method?: string; body?: unknown } = {}): Request {
  return new Request(`http://x${url}`, {
    method: init.method ?? 'GET',
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

/**
 * 동적 경로 인자.
 * @param params - 경로 값
 * @returns Next 16 꼴(약속)
 */
export function ctx<T extends Record<string, string>>(params: T): { params: Promise<T> } {
  return { params: Promise.resolve(params) };
}
