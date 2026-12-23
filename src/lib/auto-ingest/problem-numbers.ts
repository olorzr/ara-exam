/**
 * 문항 번호 정하기(순수 함수) — 번호를 못 읽었거나 같은 자리(구역·번호)가 두 번 읽힌 문항도 **초안에서 빼지 않는다**.
 *
 * 예전엔 빼고 넣기를 막았는데, 막지 않기로 한 뒤에도 빼면 그 문항이 사라진다. 그래서 그 구역의 빈 번호(읽은 차례의 바로 뒤 번호가
 * 비었으면 그 번호, 아니면 맨 뒤)를 붙이고 선생님이 번호를 고치거나 빼게 한다(원장님 결정 2026-12-23).
 */
import type { ProblemDraft } from '@/lib/problem-ocr/merge';
import { ingestWarning } from './draft-warnings';
import { inEssaySection, problemSlotKey, problemSlotLabel } from './problem-slot';
import { DRAFT_LIMITS as L, type AutoIngestWarning, type WarningTarget } from './types';

/** 번호가 정해진 문항 — `renumbered` 는 번호를 새로 붙인 까닭(읽은 번호, 못 읽었으면 null) */
export type NumberedProblem = ProblemDraft & { number: number; renumbered?: { read: number | null } };

const validNumber = (n: number | null): n is number => n !== null && n >= 1 && n <= L.number;

/** 구역에서 쓸 빈 번호 — 앞 문항의 바로 뒤가 비었으면 그것, 아니면 가장 큰 번호 뒤, 그것도 넘치면 아무 빈 번호 */
function freeNumber(used: ReadonlySet<number>, after: number): number {
  if (after + 1 <= L.number && !used.has(after + 1)) return after + 1;
  const next = Math.max(0, ...used) + 1;
  if (next <= L.number) return next;
  return Array.from({ length: L.number }, (_, i) => i + 1).find((n) => !used.has(n)) ?? L.number;
}

/**
 * 모든 문항에 구역마다 겹치지 않는 번호를 준다.
 * @param problems - 합친 문항(읽은 차례)
 * @returns 문항 전부(서술형 구역은 뒤, 구역 안은 번호 차례)
 */
export function numberProblems(problems: readonly ProblemDraft[]): NumberedProblem[] {
  const essayOf = (q: ProblemDraft) => inEssaySection(q.question_type, q.essay_section);
  const seen = new Set<string>();
  const keeps = problems.map((q) => {
    if (!validNumber(q.number)) return false;
    const slot = problemSlotKey(q.question_type, q.number, q.essay_section);
    if (seen.has(slot)) return false;
    seen.add(slot);
    return true;
  });
  const used = { true: new Set<number>(), false: new Set<number>() };
  problems.forEach((q, i) => { if (keeps[i] && q.number !== null) used[`${essayOf(q)}`].add(q.number); });
  const last = { true: 0, false: 0 };
  const out = problems.map((q, i): NumberedProblem => {
    const section = `${essayOf(q)}` as const;
    if (keeps[i] && q.number !== null) {
      last[section] = q.number;
      return { ...q, number: q.number };
    }
    const number = freeNumber(used[section], last[section]);
    used[section].add(number);
    last[section] = number;
    return { ...q, number, renumbered: { read: validNumber(q.number) ? q.number : null } };
  });
  return out.sort((a, b) => Number(essayOf(a)) - Number(essayOf(b)) || a.number - b.number);
}

/**
 * 번호를 새로 붙인 문항의 확인 경고.
 * @param q - 문항
 * @param target - 그 문항 카드
 * @returns 경고
 */
export function renumberedWarning(q: NumberedProblem, target: WarningTarget): AutoIngestWarning {
  const read = q.renumbered?.read ?? null;
  if (read === null) return ingestWarning('number_unread', 'warn', '번호를 읽지 못해 빈 번호를 붙였어요. 시험지의 번호로 고쳐 주세요.', target);
  const label = problemSlotLabel(q.question_type, read, q.essay_section);
  return ingestWarning('number_duplicate', 'warn', `${label}이 두 번 읽혀 뒤의 것에 빈 번호를 붙였어요. 같은 문항이면 빼고, 아니면 번호를 고쳐 주세요.`, target);
}
