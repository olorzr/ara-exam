import { supabase } from '@/lib/supabase';
import type { SourceLabelInput } from './source-label';
import type { QuestionType } from '@/types/problem-bank';

/**
 * 비슷한 문제 (sql/148 `exam.similar_problems`).
 *
 * 함수가 견줄 울타리를 하나 고르고(같은 작품 · 같은 문법 · 같은 소단원) 세 단으로 나눠 준다.
 * 보관함 문항은 **원장 계정일 때만** 섞여 온다 — 그 판정은 함수 안에 있다(여기서 거르지 않는다).
 */

/** 무엇이 같은 문항끼리 견줬는가 */
export type SimilarAxis = 'work' | 'grammar' | 'unit';

/** 가까운 정도 — 1 유형도 묻는 곳도 같다 · 2 한쪽이 같다 · 3 울타리만 같다 */
export type SimilarTier = 1 | 2 | 3;

/** 함수가 주는 한 줄 */
export interface SimilarProblem {
  problem_id: string;
  /** 비공개 보관함 문항인가 */
  vault: boolean;
  axis: SimilarAxis;
  tier: SimilarTier;
  /** 이 단 · 이 자료 종류의 전체 수 (줄은 그중 앞의 몇 개다) */
  tier_total: number;
  kind: string | null;
  focus: string[];
  number: number | null;
  question_type: QuestionType;
  page_no: number;
  stem_html: string;
  source: SourceLabelInput;
}

/** 화면에 그리는 단 하나 */
export interface SimilarGroup {
  tier: SimilarTier;
  title: string;
  /** 자료 종류를 다 더한 전체 수 */
  total: number;
  rows: SimilarProblem[];
}

const TIER_TITLES: Record<SimilarAxis, Record<SimilarTier, string>> = {
  work: { 1: '같은 곳을 묻는 문제', 2: '같은 유형', 3: '같은 작품의 다른 문제' },
  grammar: { 1: '같은 문법을 같은 방식으로 묻는 문제', 2: '같은 문법 현상', 3: '같은 문법 단원의 다른 문제' },
  unit: { 1: '같은 곳을 묻는 문제', 2: '같은 유형', 3: '같은 소단원의 다른 문제' },
};

/**
 * 비슷한 문제를 읽는다.
 * @param problemId - 기준 문항 id
 * @param fromVault - 기준 문항이 보관함 문항인가
 * @returns 단 · 자료 종류마다 앞의 몇 개
 */
export async function fetchSimilarProblems(problemId: string, fromVault: boolean): Promise<SimilarProblem[]> {
  const { data, error } = await supabase.rpc('similar_problems', { p_problem_id: problemId, p_from_vault: fromVault });
  if (error) throw error;
  return (data ?? []) as SimilarProblem[];
}

/**
 * 단마다 묶는다.
 * @param rows - 함수 결과 (단 → 자료 종류 차례로 온다)
 * @returns 비지 않은 단만, 가까운 것부터
 */
export function groupSimilar(rows: SimilarProblem[]): SimilarGroup[] {
  const groups: SimilarGroup[] = [];
  for (const tier of [1, 2, 3] as const) {
    const inTier = rows.filter((r) => r.tier === tier);
    if (inTier.length === 0) continue;
    // 전체 수는 자료 종류마다 같은 값이 줄줄이 실려 온다 — 종류별로 한 번만 더한다
    const totals = new Map(inTier.map((r) => [r.source.source_type, Number(r.tier_total)]));
    groups.push({
      tier,
      title: TIER_TITLES[inTier[0].axis][tier],
      total: [...totals.values()].reduce((a, b) => a + b, 0),
      rows: inTier,
    });
  }
  return groups;
}
