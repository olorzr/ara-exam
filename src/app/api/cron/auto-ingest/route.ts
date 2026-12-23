import { NextResponse, type NextRequest } from 'next/server';
import { bearerMatches, runCronTick } from '@/lib/auto-ingest/cron';
import { buildCronDeps } from '@/lib/auto-ingest/cron-deps';
import { supabaseAdmin } from '@/lib/supabase-admin';

/**
 * 문제은행 자동 적재 크론(매분, vercel.json crons) — 내신 분석 사진을 읽어 초안을 만든다(sql/145).
 * · Vercel 크론은 `Authorization: Bearer <CRON_SECRET>` 을 싣는다. 비밀이 없으면 거부(503), 틀리면 401.
 * · `AUTO_INGEST_ENABLED` 가 '1' 이 아니면 아무것도 안 한다(`{ skipped: 'off' }`).
 * · 한 번에 작업 하나 · 시간 예산 700초(runs.CRON_BUDGET_MS) — 남은 몫은 진행을 저장하고 다음 실행에 넘긴다.
 * · 은행에는 쓰지 않는다 — 선생님이 확인 화면에서 넣는다.
 */

/** 함수 시한(초) — runs.CRON_MAX_DURATION_S 와 같아야 한다(runs.test 가 대조) */
export const maxDuration = 800;
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, reason: 'not_configured' }, { status: 503 });
  if (!bearerMatches(request.headers.get('authorization'), secret)) {
    return NextResponse.json({ ok: false, reason: 'unauthorized' }, { status: 401 });
  }
  if (process.env.AUTO_INGEST_ENABLED !== '1') return NextResponse.json({ ok: true, skipped: 'off' });
  try {
    const summary = await runCronTick(buildCronDeps(supabaseAdmin));
    if (summary.errors.length > 0) console.error('[cron/auto-ingest]', summary.errors.join(' '));
    return NextResponse.json({ ok: true, ...summary });
  } catch (error) {
    console.error('[cron/auto-ingest] 실패', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ ok: false, reason: 'failed' }, { status: 500 });
  }
}
