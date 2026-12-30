import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireSession } from '@/lib/require-session';
import { WRONG_BOOK_ROUNDS } from '@/lib/mini-mock/wrong-book';

/** 주소의 양의 정수 — 없으면 null, 숫자가 아니면 undefined */
function positiveParam(value: string | null): number | null | undefined {
  if (value === null) return null;
  return /^[1-9]\d{0,3}$/.test(value) ? Number(value) : undefined;
}

/**
 * 미니 모의고사 오답 모음집 한 묶음 (sql/152 `exam.mini_mock_wrong_book`, service_role 전용).
 *
 * 학생 이름·반·틀린 번호와 그 문항을 돌려준다 — 로그인한 학원 계정만. 모양 검사는 화면이 한다(`parseWrongBook`).
 * @param request - 로그인한 선생님의 요청. `?year=2027&from=1` (둘 다 없으면 성적이 있는 가장 최근 묶음)
 * @returns `{ ok, book }`
 */
export async function GET(request: NextRequest) {
  const session = await requireSession(request);
  if (!session.ok) return session.response;

  const params = request.nextUrl.searchParams;
  const year = positiveParam(params.get('year'));
  const from = positiveParam(params.get('from'));
  if (year === undefined || from === undefined || (year === null) !== (from === null)
    || (from !== null && (from - 1) % WRONG_BOOK_ROUNDS !== 0)) {
    return NextResponse.json({ ok: false, reason: 'invalid' }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin.rpc('mini_mock_wrong_book', { p_year: year, p_from_round: from });
  if (error) {
    console.error(`[mini-mock] 오답 모음집을 못 읽었다 ${year ?? '-'}/${from ?? '-'}: ${error.message}`);
    return NextResponse.json({ ok: false, reason: 'failed' }, { status: 500 });
  }
  return NextResponse.json({ ok: true, book: data }, { headers: { 'Cache-Control': 'no-store' } });
}
