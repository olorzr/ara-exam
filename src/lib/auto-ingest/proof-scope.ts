/**
 * 교정 묶음 결과의 범위 거르기(순수 함수).
 *
 * 쪽 묶음 교정(proof-steps)은 묶음마다 그 쪽에서 **시작하는** 지문·문항만 보낸다(proofPayload). 그런데 응답이 표식·고칠 곳의
 * 번호를 잘못 붙이면(1~8쪽 묶음이 9쪽에서 시작하는 Q12 의 표식을 냄) 그 값이 9쪽 묶음의 실패·다른 표식과 상관없이 남아
 * 독립된 두 번째 읽기로 쓰였다(코덱스 2R). 그래서 묶음 결과(새로 받은 것·저장해 둔 것 모두)는 그 묶음이 덮는 쪽의 문항·지문만
 * 받는다. 두 묶음이 같은 자리에 다른 표식을 내면(같은 번호가 두 쪽에 있을 때) 비우고 알린다(combineProofs).
 */
import type { MergeResult } from '@/lib/problem-ocr/merge';
import type { ProblemMark } from './answers';
import { sameReading } from './photo-marks';
import { inEssaySection, slotKeyOf } from './problem-slot';
import { problemByTarget, type ProofEdit, type ProofPageRange, type ProofResult } from './proof';

type Merged = Pick<MergeResult, 'passages' | 'problems'>;

const inRange = (page: number, range: ProofPageRange) => page >= range.first && page <= range.last;

/**
 * 묶음이 덮는 문항 자리 열쇠(그 쪽에서 시작하는 문항).
 * @param merged - 합친 전사
 * @param range - 묶음 쪽 범위
 * @returns 자리 열쇠 모음
 */
export function slotsInRange(merged: Merged, range: ProofPageRange): Set<string> {
  return new Set(merged.problems.flatMap((q) => (
    q.number !== null && inRange(q.page_no, range) ? [slotKeyOf(inEssaySection(q.question_type, q.essay_section), q.number)] : []
  )));
}

/**
 * 전사 묶음 하나의 채점 표식을 그 묶음이 **본 쪽**에서 시작하는 문항 자리로 거른다(교정의 `scopeProof` 와 같은 규칙).
 * 뒤 쪽 묶음이 1쪽 문항의 표식을 지어내 그 문항의 유일한 지피티 표식이 되면, 클로드가 같은 답을 냈을 때 독립된 두 읽기의
 * 합의로 정답이 들어갔다(코덱스 15R).
 * @param marks - 묶음 하나의 표식(자리 열쇠 → 표식)
 * @param merged - 합친 전사
 * @param pages - 그 묶음이 본 쪽
 * @returns 거른 표식
 */
export function scopeBatchMarks(marks: ReadonlyMap<string, ProblemMark>, merged: Merged, pages: readonly number[]): Map<string, ProblemMark> {
  const seen = new Set(pages);
  const slots = new Set(merged.problems.flatMap((q) => (
    q.number !== null && seen.has(q.page_no) ? [slotKeyOf(inEssaySection(q.question_type, q.essay_section), q.number)] : []
  )));
  return new Map([...marks].filter(([slot]) => slots.has(slot)));
}

/**
 * 고칠 곳이 이 묶음이 덮는 지문·문항을 가리키는가.
 * @param edit - 고칠 곳
 * @param merged - 합친 전사
 * @param range - 묶음 쪽 범위
 * @returns 덮으면 true
 */
export function editInRange(edit: ProofEdit, merged: Merged, range: ProofPageRange): boolean {
  if (edit.target.startsWith('P')) {
    const passage = merged.passages[Number(edit.target.slice(1)) - 1];
    return passage !== undefined && inRange(passage.page_no, range);
  }
  const problem = problemByTarget(merged.problems, edit.target);
  return problem !== undefined && inRange(problem.page_no, range);
}

/**
 * 묶음 결과를 그 묶음이 덮는 쪽의 문항·지문으로 거른다.
 * @param proof - 묶음 하나의 교정
 * @param merged - 합친 전사
 * @param range - 묶음 쪽 범위
 * @returns 거른 교정
 */
export function scopeProof(proof: ProofResult, merged: Merged, range: ProofPageRange): ProofResult {
  const slots = slotsInRange(merged, range);
  const marks = new Map<string, ProblemMark>([...proof.marks].filter(([slot]) => slots.has(slot)));
  return { ...proof, edits: proof.edits.filter((e) => editInRange(e, merged, range)), marks };
}

/**
 * 두 표식이 같은가.
 * @param a - 하나
 * @param b - 다른 하나
 * @returns 세 칸이 모두 같으면 true
 */
export function sameMark(a: ProblemMark, b: ProblemMark): boolean {
  return sameReading(a, b);
}

/**
 * 묶음들의 표식을 합친다 — 같은 자리에 다른 표식이 오면 그 자리는 비우고 엇갈린 자리로 돌려준다.
 * @param lists - 묶음마다 표식(차례대로)
 * @returns 합친 표식과 엇갈린 자리
 */
export function combineMarks(lists: readonly Map<string, ProblemMark>[]): { marks: Map<string, ProblemMark>; conflicts: string[] } {
  const marks = new Map<string, ProblemMark>();
  const conflicts = new Set<string>();
  for (const list of lists) {
    for (const [slot, m] of list) {
      if (conflicts.has(slot)) continue;
      // 한 묶음 안에서 엇갈린 표식(코덱스 13R) — 다른 묶음과 견줄 것 없이 엇갈린 자리
      if (m.conflict) {
        marks.delete(slot);
        conflicts.add(slot);
        continue;
      }
      const prev = marks.get(slot);
      if (!prev) marks.set(slot, m);
      else if (!sameMark(prev, m)) {
        marks.delete(slot);
        conflicts.add(slot);
      }
    }
  }
  return { marks, conflicts: [...conflicts] };
}
