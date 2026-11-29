import { sourceLabelWithNumber, type SourceLabelInput } from '@/lib/problem-bank/source-label';
import type { StoredPaperItem } from '@/lib/problem-paper/edit-items';
import { reportSourceInput } from './display';

/** 무엇을 신고하나 — 문제지(번호를 고른다) 또는 문제 은행 문항 하나 */
export type ReportTarget =
  /** `revision` = 화면이 보고 있는 문제지 판(`updated_at`) — 다른 곳에서 순서를 바꿨으면 번호가 어긋나 신고를 막는다 */
  | { kind: 'paper'; paperId: string; revision: string }
  | { kind: 'problem'; problemId: string; label: string }
  /**
   * 저장된 문제지 항목 하나(고치기 화면) — 번호를 고르지 않고 그 항목 스냅샷을 굳힌다(선생님이 본 모습이 증거로 남는다).
   * `revision` 은 그 화면이 읽은 문제지 판, `problemId` 는 원본 쪽을 보여 줄 문항(지워졌으면 null)
   */
  | { kind: 'paperItem'; itemId: string; revision: string; problemId: string | null; label: string };

/** 저장된 문제지 항목 신고 대상 */
export type PaperItemReportTarget = Extract<ReportTarget, { kind: 'paperItem' }>;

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
 * 문제지 고치기 화면의 저장 항목을 신고 대상으로 — **그 항목**으로 신고한다(Stop 게이트). 원본 문항으로 신고하면 신고가
 * 지금 원본을 굳혀, 문제지를 만든 뒤 원본이 바뀌었을 때 선생님이 본 스냅샷(오류의 증거)이 남지 않는다. 항목 신고는 그
 * 화면이 읽은 문제지 판과 묶인다(다른 곳에서 고쳤으면 RPC 가 거절한다). 머리 줄은 스냅샷의 출처 + 원래 번호.
 * @param stored - 저장된 항목
 * @param revision - 고치기 화면이 읽은 문제지 `updated_at`(글자 그대로)
 * @returns 신고 대상 — 원본이 지워진 항목도 스냅샷이 있어 신고할 수 있다
 */
export function reportTargetOfStored(stored: StoredPaperItem, revision: string): PaperItemReportTarget {
  const { snapshot } = stored;
  const source = reportSourceInput(snapshot.source);
  const no = typeof snapshot.number === 'number' && Number.isFinite(snapshot.number) ? `${snapshot.number}번` : '';
  const label = source ? sourceLabelWithNumber(source, snapshot.number) : no;
  return { kind: 'paperItem', itemId: stored.id, revision, problemId: stored.problemId, label };
}
