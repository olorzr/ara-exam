import { sourceLabelWithNumber, type SourceLabelInput } from '@/lib/problem-bank/source-label';
import type { StoredPaperItem } from '@/lib/problem-paper/edit-items';
import { reportSourceInput } from './display';

/** 무엇을 신고하나 — 문제지(번호를 고른다) 또는 문제 은행 문항 하나 */
export type ReportTarget =
  /** `revision` = 화면이 보고 있는 문제지 판(`updated_at`) — 다른 곳에서 순서를 바꿨으면 번호가 어긋나 신고를 막는다 */
  | { kind: 'paper'; paperId: string; revision: string }
  | { kind: 'problem'; problemId: string; label: string };

/** 문제 은행 문항 신고 대상 */
export type ProblemReportTarget = Extract<ReportTarget, { kind: 'problem' }>;

/**
 * 문제 은행 문항 하나를 신고 대상으로 — 머리 줄은 카드와 같은 '출처 + 원래 번호'.
 * 상세 창·아카이브 카드·조합 화면이 같이 쓴다(규칙 한 곳).
 * @param problem - 문항 id 와 원래 번호
 * @param source - 출처
 * @returns 신고 대상
 */
export function reportTargetOf(
  problem: { id: string; number: number | null },
  source: SourceLabelInput,
): ProblemReportTarget {
  return { kind: 'problem', problemId: problem.id, label: sourceLabelWithNumber(source, problem.number) };
}

/**
 * 문제지 고치기 화면의 저장 항목을 신고 대상으로 — 원본 문항으로 신고한다(캔버스는 저장 전 차례라 문제지 판·인쇄 번호에
 * 묶을 수 없다). 머리 줄은 화면이 그린 스냅샷의 출처 + 원래 번호.
 * @param stored - 저장된 항목
 * @returns 신고 대상 — 원본이 지워졌으면 null(신고할 문항이 없다)
 */
export function reportTargetOfStored(stored: StoredPaperItem): ProblemReportTarget | null {
  if (!stored.problemId) return null;
  const { snapshot } = stored;
  const source = reportSourceInput(snapshot.source);
  const no = typeof snapshot.number === 'number' && Number.isFinite(snapshot.number) ? `${snapshot.number}번` : '';
  const label = source ? sourceLabelWithNumber(source, snapshot.number) : no;
  return { kind: 'problem', problemId: stored.problemId, label };
}
