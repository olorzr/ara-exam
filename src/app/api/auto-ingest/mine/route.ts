import { NextResponse, type NextRequest } from 'next/server';
import { isAdminEmail } from '@/lib/constants';
import { requireSession } from '@/lib/require-session';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { AUTO_INGEST_LIVE_STATES } from '@/lib/auto-ingest/types';
import { PRIVATE_NO_STORE, errorJson } from '@/lib/auto-ingest/route-access';
import { toListItem, type AutoIngestListItem } from '@/lib/auto-ingest/review-view';

/**
 * 내 자동 적재 대기 목록(sql/145) — 살아 있는 작업(대기·진행중·확인대기)만, 최근 것부터. 원장은 모든 선생님 것.
 * · 표가 아직 없으면(sql/145 전) 빈 목록 + `unavailable` — 배너가 조용히 안 뜬다.
 * · 초안(draft)은 싣지 않는다(무겁다) — 화면은 줄을 누르면 `[jobId]` 로 읽는다.
 */

export const dynamic = 'force-dynamic';

/** 한 번에 보여 줄 줄 수 */
const LIST_LIMIT = 100;
/** 표가 없을 때의 오류 코드(PostgREST · Postgres) */
const MISSING_TABLE_CODES = new Set(['PGRST205', '42P01']);
const COLUMNS = 'id, owner_id, school_name, year, grade, semester, exam_type, subject, status, expires_at, created_at';

export async function GET(request: NextRequest) {
  const session = await requireSession(request);
  if (!session.ok) return session.response;
  const isAdmin = isAdminEmail(session.user.email);

  let query = supabaseAdmin.from('auto_ingest_jobs').select(COLUMNS)
    .in('status', [...AUTO_INGEST_LIVE_STATES]).order('created_at', { ascending: false }).limit(LIST_LIMIT);
  if (!isAdmin) query = query.eq('owner_id', session.user.id);
  const { data, error } = await query;
  if (error) {
    if (error.code && MISSING_TABLE_CODES.has(error.code)) {
      return NextResponse.json({ ok: true, jobs: [], unavailable: true }, { headers: PRIVATE_NO_STORE });
    }
    console.error(`[auto-ingest/mine] 목록을 못 읽었다: ${error.code ?? 'unknown'}`);
    return errorJson('db_error');
  }
  const rows = (data ?? []) as unknown as Record<string, unknown>[];
  const jobs = rows.map((r) => toListItem(r, session.user.id)).filter((j): j is AutoIngestListItem => j !== null);
  return NextResponse.json({ ok: true, jobs, isAdmin }, { headers: PRIVATE_NO_STORE });
}
