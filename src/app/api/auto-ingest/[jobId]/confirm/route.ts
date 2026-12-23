import { NextResponse, type NextRequest } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { supabaseBankStore } from '@/lib/auto-ingest/bank-assets';
import { confirmJob } from '@/lib/auto-ingest/confirm';
import { readJob } from '@/lib/auto-ingest/jobs';
import { assetsMessage } from '@/lib/auto-ingest/review-view';
import { supabasePhotoStore } from '@/lib/auto-ingest/photos';
import {
  PRIVATE_NO_STORE, errorJson, readJsonBody, requireJobAccess,
} from '@/lib/auto-ingest/route-access';

/**
 * [확인하고 문제은행에 넣기](sql/145 `auto_ingest_commit`) — 올린 선생님 또는 원장만. 본문 `{ rev }`(화면이 본 판).
 * 넣기 임대(`auto_ingest_begin_confirm`, 6분)를 잡고 → **아무것도 올리지 않고** 임대 표지로 commit 한 뒤 → 같은 요청 안에서
 * 쪽 사진·그림을 은행 버킷에 올린다(이름 칸 가림, 코덱스 3R — 먼저 커밋, 그다음 올리기). 자세한 차례는 `lib/auto-ingest/confirm.ts`.
 * · 성공 `{ ok, sourceId, assetsPending }` — 못 다 올렸으면 `assetsPending: true` + `warning`('곧 채워져요' — 크론이 다시 올린다)
 * · 닮은 작품명이면 409 `{ ok:false, code:'similar_title', suspects:[{title, similar, author, reason}] }`(넣지 않음)
 * · 그 밖의 거절 코드 → 상태는 review-view 의 표 한 곳
 */

/** 커밋 뒤 쪽 30장 + 그림을 내려받아 자르고 올린다 — 넉넉히 */
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ jobId: string }> };

export async function POST(request: NextRequest, context: Context) {
  const { jobId } = await context.params;
  const access = await requireJobAccess(request, jobId);
  if (!access.ok) return access.response;
  const { job, actor } = access.access;

  const body = await readJsonBody(request);
  const rev = body?.rev;
  if (typeof rev !== 'number' || !Number.isInteger(rev)) return errorJson('bad_body');

  try {
    const outcome = await confirmJob(job, actor, rev, {
      rpc: supabaseAdmin,
      assets: { photos: supabasePhotoStore(supabaseAdmin), bank: supabaseBankStore(supabaseAdmin) },
      reread: () => readJob(supabaseAdmin, actor.jobId),
      now: () => Date.now(),
    });
    if (outcome.ok) {
      const { sourceId, assetsPending } = outcome;
      const warning = assetsPending ? assetsMessage('pending') : null;
      return NextResponse.json({ ok: true, sourceId, assetsPending, ...(warning ? { warning } : {}) }, { headers: PRIVATE_NO_STORE });
    }
    const { code, part, suspects } = outcome;
    return errorJson(code, { ...(part ? { part } : {}), ...(suspects ? { suspects } : {}) });
  } catch (error) {
    // RPC 클라이언트가 던진 경우 — 커밋 전에는 버킷에 아무것도 올리지 않는다. 커밋이 됐으면 assets_pending 이 남아
    // 크론이 올리고, 안 됐으면 임대가 6분 뒤 끝나 다시 누를 수 있다
    console.error('[auto-ingest/confirm] 실패', error instanceof Error ? error.name : 'unknown');
    return errorJson('failed');
  }
}
