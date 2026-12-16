import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireSession } from '@/lib/require-session';
import { isUuid } from '@/lib/mini-mock/request';

/**
 * 미니 모의고사 한 회차 미리보기 (2026-12-15, sql/138 `exam.mini_mock_preview`).
 *
 * 자리별 묶음을 **지금 원본으로** 굳힌 스냅샷과, 확정했으면 학년판 문제지 id 를 돌려준다. 모양 검사는 화면이 한다
 * (`parseMiniMockPreview`) — 여기서는 그대로 넘긴다.
 * @param request - 로그인한 선생님의 요청
 * @param context - 경로의 회차 id
 * @returns `{ ok, preview }`
 */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const session = await requireSession(request);
  if (!session.ok) return session.response;

  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ ok: false, reason: 'invalid' }, { status: 400 });

  const { data, error } = await supabaseAdmin.rpc('mini_mock_preview', { p_set_id: id });
  if (error) {
    console.error(`[mini-mock] 미리보기를 못 읽었다 set=${id}: ${error.message}`);
    return NextResponse.json({ ok: false, reason: 'failed' }, { status: 500 });
  }
  if (!data) return NextResponse.json({ ok: false, reason: 'not_found' }, { status: 404 });
  return NextResponse.json({ ok: true, preview: data });
}
