// AI 기능 활성화 여부 조회 — 화면이 AI UI 를 그릴지 판단하는 용도.
//
// 플래그는 서버 전용 env 라 클라이언트가 직접 못 읽는다.
// **사용량은 여기서 다루지 않는다** — AI 작업을 시작할 때마다 부르는 게이트라 가볍게 둔다.
// 사용량은 `/api/ai/usage`(설정 화면), 한도 확인은 `/api/ai/draft` 가 호출마다 한다.

import { NextRequest, NextResponse } from 'next/server';
import { requireSession } from '@/lib/require-session';
import { isAiOcrEnabled, isFeatureEnabled } from '@/lib/ai/flags';

/** 꺼진 상태 응답 — 마스터가 꺼져 있으면 "없는 기능"처럼 보이게 한다. */
const OFF = {
  enabled: false,
  features: {
    problem_ocr: false, print_ocr: false, concept_pick: false, passage_quiz: false,
    print_qa: false,
  },
} as const;

/**
 * GET /api/ai/status
 * @returns `{ enabled, features: { problem_ocr, print_ocr, concept_pick, passage_quiz, print_qa } }`
 *   (로그인 안 됐으면 401)
 */
export async function GET(request: NextRequest) {
  const session = await requireSession(request);
  if (!session.ok) return session.response;

  if (!isAiOcrEnabled()) return NextResponse.json(OFF);

  return NextResponse.json({
    enabled: true,
    features: {
      problem_ocr: isFeatureEnabled('problem_ocr'),
      print_ocr: isFeatureEnabled('print_ocr'),
      concept_pick: isFeatureEnabled('concept_pick'),
      passage_quiz: isFeatureEnabled('passage_quiz'),
      print_qa: isFeatureEnabled('print_qa'),
    },
  });
}
