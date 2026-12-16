import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireSession } from '@/lib/require-session';
import { miniMockFailureOf } from '@/lib/mini-mock/errors';
import { MINI_MOCK_LIST_LIMIT } from '@/lib/mini-mock/next-round';
import { parseMiniMockSetRow } from '@/lib/mini-mock/preview';
import { parseMiniMockAction, type MiniMockAction } from '@/lib/mini-mock/request';

/**
 * 미니 모의고사 회차 목록·뽑기·바꿔 뽑기·확인 (2026-12-15, sql/138).
 *
 * 표·함수가 service_role 전용이라 브라우저는 이 라우트로만 닿는다. 로그인한 선생님(학원 도메인)이면 누구든
 * 뽑고 바꾸고 확정할 수 있다(원장 결정 — 선생님 한 명이 확인하면 확정). 확정하면 학년판 문제지 세 장이 생기고
 * 학원 시스템 미니모의 탭에 회차가 등록된다(같은 DB 트랜잭션).
 */

/**
 * 회차 목록 — 최근 것부터.
 * @param request - 로그인한 선생님의 요청
 * @returns `{ ok, sets }`
 */
export async function GET(request: NextRequest) {
  const session = await requireSession(request);
  if (!session.ok) return session.response;

  const { data, error } = await supabaseAdmin
    .from('mini_mock_sets')
    .select('id, year, round, status, revision, confirmed_by, confirmed_at, auto_confirmed')
    .order('year', { ascending: false })
    .order('round', { ascending: false })
    .limit(MINI_MOCK_LIST_LIMIT);
  if (error) {
    console.error(`[mini-mock] 목록을 못 읽었다: ${error.message}`);
    return NextResponse.json({ ok: false, reason: 'failed' }, { status: 500 });
  }
  const sets = (data ?? []).map(parseMiniMockSetRow).filter((s) => s !== null);
  return NextResponse.json({ ok: true, sets });
}

/** 동작 하나를 RPC 로 */
async function run(action: MiniMockAction, userId: string) {
  switch (action.action) {
    case 'generate':
      return supabaseAdmin.rpc('mini_mock_generate', { p_year: action.year, p_round: action.round });
    case 'redraw':
      return supabaseAdmin.rpc('mini_mock_redraw', {
        p_set_id: action.setId, p_slot: action.slot, p_expected_revision: action.revision,
        p_expected_token: action.token,
      });
    case 'confirm':
      return supabaseAdmin.rpc('mini_mock_confirm', {
        p_set_id: action.setId, p_user: userId, p_expected_revision: action.revision,
        p_expected_token: action.token,
      });
  }
}

/**
 * 뽑기(`generate` — 이미 있으면 그 회차) · 바꿔 뽑기(`redraw` — 자리 하나 또는 전체) · 확인 완료(`confirm`).
 * @param request - 로그인한 선생님의 요청, 본문은 `MiniMockAction`
 * @returns `{ ok, data }` 또는 `{ ok:false, reason, message }`
 */
export async function POST(request: NextRequest) {
  const session = await requireSession(request);
  if (!session.ok) return session.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, reason: 'invalid' }, { status: 400 });
  }
  const action = parseMiniMockAction(body);
  if (!action) return NextResponse.json({ ok: false, reason: 'invalid' }, { status: 400 });

  const { data, error } = await run(action, session.user.id);
  if (error) {
    const failure = miniMockFailureOf(error);
    if (failure.reason === 'failed') console.error(`[mini-mock] ${action.action} 실패: ${error.message}`);
    return NextResponse.json({ ok: false, reason: failure.reason, message: failure.message }, { status: failure.status });
  }
  return NextResponse.json({ ok: true, data });
}
