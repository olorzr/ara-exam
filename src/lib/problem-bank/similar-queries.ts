import { supabase } from '@/lib/supabase';
import type { SourceLabelInput } from './source-label';
import type { QuestionType } from '@/types/problem-bank';

/**
 * 비슷한 문제 (sql/149 `exam.similar_problems`).
 *
 * 함수가 **유형도 같고 꼴(묻는 것)도 같은 문항만** 돌려준다 — 같은 작품 · 같은 문법 현상 · 같은 소단원 안에서.
 * 유형이 아직 안 붙었거나 짝이 없는 문항은 빈 결과다(원장님: "비슷한 게 없으면 냅둬도 되지만 진짜 비슷한 것만").
 * 보관함 문항은 **원장 계정일 때만** 섞여 온다 — 그 판정은 함수 안에 있다(여기서 거르지 않는다).
 */

/** 무엇이 같은 문항끼리 견줬는가 */
export type SimilarAxis = 'work' | 'grammar' | 'unit' | 'mock';

/** 가까운 정도 — 1: 유형도 꼴도 같다 · 2: 모의고사끼리 같은 분야 · 같은 유형(sql/151) */
export type SimilarTier = 1 | 2;

/** 함수가 주는 한 줄 */
export interface SimilarProblem {
  problem_id: string;
  /** 비공개 보관함 문항인가 */
  vault: boolean;
  axis: SimilarAxis;
  tier: SimilarTier;
  /** 이 자료 종류의 전체 수 (줄은 그중 앞의 몇 개다) */
  tier_total: number;
  kind: string | null;
  focus: string[];
  number: number | null;
  question_type: QuestionType;
  page_no: number;
  stem_html: string;
  source: SourceLabelInput;
}

/** 화면에 그리는 목록 */
export interface SimilarList {
  /** 자료 종류를 다 더한 전체 수 */
  total: number;
  rows: SimilarProblem[];
}

/** 모의고사 단 — 줄마다 같은 유형이라 이름은 제목에 한 번만 쓴다 */
export interface SimilarMockList extends SimilarList {
  label: string;
}

/** 자료 종류마다 가져오는 줄 수 */
const ROWS_PER_SOURCE_TYPE = 20;

/**
 * 비슷한 문제를 읽는다.
 * @param problemId - 기준 문항 id
 * @param fromVault - 기준 문항이 보관함 문항인가
 * @returns 자료 종류마다 앞의 몇 개 (꼴이 꼭 같은 것 → 같은 문항 형태 → 최근 연도)
 */
export async function fetchSimilarProblems(problemId: string, fromVault: boolean): Promise<SimilarProblem[]> {
  const { data, error } = await supabase.rpc('similar_problems', { p_problem_id: problemId, p_from_vault: fromVault, p_limit: ROWS_PER_SOURCE_TYPE });
  if (error) throw error;
  return (data ?? []) as SimilarProblem[];
}

/**
 * 모의고사 문항이면 같은 분야 · 같은 유형의 다른 모의고사 문항을 읽는다 (sql/151 `exam.similar_mock_problems`).
 * 모의고사가 아닌 문항은 함수가 빈 결과를 준다 — 내신 문항에는 '같은 유형' 단이 없다.
 * @param problemId - 기준 문항 id (보관함 문항이 아니다)
 * @returns 같은 학년 시험 → 같은 주관 → 최근 연도 차례의 앞 몇 개
 */
export async function fetchSimilarMockProblems(problemId: string): Promise<SimilarProblem[]> {
  const { data, error } = await supabase.rpc('similar_mock_problems', { p_problem_id: problemId, p_limit: ROWS_PER_SOURCE_TYPE });
  if (error) throw error;
  return (data ?? []) as SimilarProblem[];
}

/**
 * 모의고사 단을 묶는다.
 * @param rows - `fetchSimilarMockProblems` 결과
 * @returns 전체 수 · 줄 · 무엇이 같은지('과학 · 〈보기〉·자료 활용')
 */
export function listSimilarMock(rows: SimilarProblem[]): SimilarMockList {
  return { total: rows.length > 0 ? Number(rows[0].tier_total) : 0, rows, label: rows[0]?.kind ?? '' };
}

/**
 * 목록 하나로 묶는다.
 * @param rows - 함수 결과 (자료 종류 차례로 온다)
 * @returns 전체 수와 줄. 옛 함수(sql/148)가 섞어 주던 2 · 3단 줄은 버린다 — DB 보다 앱이 먼저 나가도 섞이지 않게
 */
export function listSimilar(rows: SimilarProblem[]): SimilarList {
  const exact = rows.filter((r) => Number(r.tier) === 1);
  // 전체 수는 자료 종류마다 같은 값이 줄줄이 실려 온다 — 종류별로 한 번만 더한다
  const totals = new Map(exact.map((r) => [r.source.source_type, Number(r.tier_total)]));
  return { total: [...totals.values()].reduce((a, b) => a + b, 0), rows: exact };
}

/**
 * 줄에 보일 꼴 이름. 작품 문항의 focus 는 '작품 > 꼴 이름' 이다(다른 작품의 같은 이름과 섞이지 않게 붙여 둔다) — 화면에는 꼴 이름만 보인다.
 * @param focus - 태그의 focus 값 하나 (문법은 현상 이름 그대로)
 * @returns 꼴 이름
 */
export function shapeLabel(focus: string): string {
  const at = focus.indexOf(' > ');
  return at < 0 ? focus : focus.slice(at + 3);
}
