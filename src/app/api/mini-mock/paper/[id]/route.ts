import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireSession } from '@/lib/require-session';
import { isUuid } from '@/lib/mini-mock/request';

/**
 * 이 문제지가 확정한 미니 모의고사 문제지인가 (sql/138 `exam.is_mini_mock_paper`, service_role 전용).
 *
 * 문제지 보기 화면이 인쇄 처음 값(수능형 + 묻는 작품만)을 정할 때 묻는다. 함수를 브라우저 롤에 열면 세션 검증을
 * 다른 미니 모의고사 함수와 다르게 비켜 가서 이 라우트를 거친다(코덱스 r41).
 * @param request - 로그인한 선생님의 요청
 * @param context - 경로의 문제지 id
 * @returns `{ ok, miniMock }`
 */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const session = await requireSession(request);
  if (!session.ok) return session.response;

  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ ok: false, reason: 'invalid' }, { status: 400 });

  const { data, error } = await supabaseAdmin.rpc('is_mini_mock_paper', { p_paper_id: id });
  if (error) {
    console.error(`[mini-mock] 문제지 판별을 못 했다 paper=${id}: ${error.message}`);
    return NextResponse.json({ ok: false, reason: 'failed' }, { status: 500 });
  }
  // 참·거짓이 아닌 답(null·글자·객체)은 '아니다' 가 아니라 못 물은 것이다 — 화면이 인쇄를 잠그고 다시 묻게 한다(코덱스 r67)
  if (typeof data !== 'boolean') {
    console.error(`[mini-mock] 문제지 판별 답이 참·거짓이 아니다 paper=${id}: ${typeof data}`);
    return NextResponse.json({ ok: false, reason: 'failed' }, { status: 500 });
  }
  return NextResponse.json({ ok: true, miniMock: data });
}
