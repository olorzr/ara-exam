import { NextResponse, type NextRequest } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { discardJob } from '@/lib/auto-ingest/jobs';
import { PRIVATE_NO_STORE, failureJson, requireJobAccess } from '@/lib/auto-ingest/route-access';

/**
 * 자동 적재 초안 버리기(sql/145 `auto_ingest_discard`) — 살아 있는 작업만 '버림' + 사진 묶음 풂. 은행은 건드리지 않는다.
 * 올린 선생님 또는 원장만. 성공 `{ ok, status }`.
 */

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ jobId: string }> };

export async function POST(request: NextRequest, context: Context) {
  const { jobId } = await context.params;
  const access = await requireJobAccess(request, jobId);
  if (!access.ok) return access.response;
  const res = await discardJob(supabaseAdmin, access.access.actor);
  if (!res.ok) return failureJson(res);
  return NextResponse.json({ ok: true, status: res.value }, { headers: PRIVATE_NO_STORE });
}
