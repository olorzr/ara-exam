// 학원 AI 사용량 — 설정 화면(`/settings/ai`)의 회사별 사용률·다시 열리는 날(2026-12-18).
//
// 관리자센터 사용량 창구(status)에 물어 그대로 좁혀 돌려준다. `/api/ai/status` 와 따로 둔 까닭:
// 그쪽은 AI 작업을 시작할 때마다 부르는 게이트라, 관리자센터 왕복을 붙이면 모든 작업이 늦어진다.

import { NextRequest, NextResponse } from 'next/server';
import { requireSession } from '@/lib/require-session';
import { isAiOcrEnabled } from '@/lib/ai/flags';
import { readUsageStatus } from '@/lib/ai/server/usageIntake';

/**
 * GET /api/ai/usage
 * @returns `{ counted, providers: [{ provider, percent, blocked, resetsOn }] }` · 재직 직원이 아니면 403 · 못 읽으면 503 · 꺼져 있으면 404
 */
export async function GET(request: NextRequest) {
  const session = await requireSession(request);
  if (!session.ok) return session.response;
  if (!isAiOcrEnabled()) return NextResponse.json({ error: 'feature_disabled' }, { status: 404 });
  const status = await readUsageStatus(session.user.id);
  if (status === 'access_denied') return NextResponse.json({ error: 'access_denied' }, { status: 403 });
  if (!status) return NextResponse.json({ error: 'provider_unavailable' }, { status: 503 });
  return NextResponse.json(status);
}
