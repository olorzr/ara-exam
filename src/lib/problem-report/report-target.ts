import { sourceLabelWithNumber, type SourceLabelInput } from '@/lib/problem-bank/source-label';
import type { StoredPaperItem } from '@/lib/problem-paper/edit-items';
import { reportSourceInput } from './display';

/** 무엇을 신고하나 — 문제지(번호를 고른다) 또는 문제 은행 문항 하나 */
export type ReportTarget =
  /** `revision` = 화면이 보고 있는 문제지 판(`updated_at`) — 다른 곳에서 순서를 바꿨으면 번호가 어긋나 신고를 막는다 */
  | { kind: 'paper'; paperId: string; revision: string }
  /** `seen` = 화면이 띄운 때의 판들 — 창이 열 때 견줘 그사이 고쳐졌으면 알린다(신고는 지금 문항·지문·출처를 굳힌다) */
  | { kind: 'problem'; problemId: string; label: string; seen?: ProblemSeen; sourceId?: string }
  /**
   * 저장된 문제지 항목 하나(고치기 화면) — 번호를 고르지 않고 그 항목 스냅샷을 굳힌다(선생님이 본 모습이 증거로 남는다).
   * `revision` 은 그 화면이 읽은 문제지 판, `problemId` 는 원본 쪽을 보여 줄 문항(지워졌으면 null)
   */
  | { kind: 'paperItem'; paperId: string; itemId: string; revision: string; problemId: string | null; label: string };

/**
 * 화면이 본 문항의 판들(`updated_at`, 글자 그대로). 신고 스냅샷은 문항 + 지문 + 출처를 굳히는데 지문 본문을 고쳐도 문항 행은
 * 그대로라(sql/67) 문항 판만으로는 못 잡는다. 화면이 실제로 보여 준 것만 싣는다 — 카드는 지문을 안 보여 줘 `passage` 가 없다
 */
export interface ProblemSeen {
  problem: string;
  source?: string;
  /** 지문을 보여 준 화면(상세 창)만. 지문이 없던 문항이면 `null` */
  passage?: string | null;
}

/**
 * 판들을 견줄 글로 — `keys` 에 든 칸만, 정해진 차례로.
 * @param seen - 판들
 * @param keys - 견줄 칸(화면이 본 칸)
 * @returns 견줄 글
 */
export function seenToken(seen: ProblemSeen, keys: readonly (keyof ProblemSeen)[]): string {
  return JSON.stringify(keys.map((k) => seen[k] ?? null));
}

/**
 * 화면이 본 칸들.
 * @param seen - 판들
 * @returns 실린 칸
 */
export function seenKeys(seen: ProblemSeen): (keyof ProblemSeen)[] {
  return (['problem', 'source', 'passage'] as const).filter((k) => seen[k] !== undefined);
}

/** 저장된 문제지 항목 신고 대상 */
export type PaperItemReportTarget = Extract<ReportTarget, { kind: 'paperItem' }>;

/** 문제 은행 문항 신고 대상 */
export type ProblemReportTarget = Extract<ReportTarget, { kind: 'problem' }>;

/**
 * 문제 은행 문항 하나를 신고 대상으로 — 머리 줄은 카드와 같은 '출처 + 원래 번호'.
 * 상세 창·아카이브 카드·조합 화면이 같이 쓴다(규칙 한 곳).
 * @param problem - 문항 id · 원래 번호 · 화면이 읽은 `updated_at`(있으면 창이 그사이 고쳐졌는지 본다)
 * @param source - 출처(화면이 읽은 `updated_at` 이 있으면 함께 견준다)
 * @param passage - 지문을 보여 준 화면이면 그 지문(없던 문항이면 null), 안 보여 줬으면 넘기지 않는다
 * @returns 신고 대상
 */
export function reportTargetOf(
  problem: { id: string; number: number | null; updated_at?: string },
  source: SourceLabelInput & { id?: string; updated_at?: string },
  passage?: { updated_at: string } | null,
): ProblemReportTarget {
  const target: ProblemReportTarget = {
    kind: 'problem', problemId: problem.id, label: sourceLabelWithNumber(source, problem.number),
    // 출처 id — 바뀜 안내가 지문 본문까지 보이는 원본 대조 화면으로 잇는다(26R)
    ...(source.id ? { sourceId: source.id } : {}),
  };
  if (!problem.updated_at) return target;
  const seen: ProblemSeen = { problem: problem.updated_at };
  if (source.updated_at) seen.source = source.updated_at;
  if (passage !== undefined) seen.passage = passage?.updated_at ?? null;
  return { ...target, seen };
}

/**
 * 문제지 고치기 화면의 저장 항목을 신고 대상으로 — **그 항목**으로 신고한다(Stop 게이트). 원본 문항으로 신고하면 신고가
 * 지금 원본을 굳혀, 문제지를 만든 뒤 원본이 바뀌었을 때 선생님이 본 스냅샷(오류의 증거)이 남지 않는다. 항목 신고는 그
 * 화면이 읽은 문제지 판과 묶인다(다른 곳에서 고쳤으면 RPC 가 거절한다). 머리 줄은 스냅샷의 출처 + 원래 번호.
 * @param stored - 저장된 항목
 * @param paper - 문제지 id 와 고치기 화면이 읽은 `updated_at`(글자 그대로)
 * @returns 신고 대상 — 원본이 지워진 항목도 스냅샷이 있어 신고할 수 있다
 */
export function reportTargetOfStored(stored: StoredPaperItem, paper: { id: string; revision: string }): PaperItemReportTarget {
  const { snapshot } = stored;
  const source = reportSourceInput(snapshot.source);
  const no = typeof snapshot.number === 'number' && Number.isFinite(snapshot.number) ? `${snapshot.number}번` : '';
  const label = source ? sourceLabelWithNumber(source, snapshot.number) : no;
  return { kind: 'paperItem', paperId: paper.id, itemId: stored.id, revision: paper.revision, problemId: stored.problemId, label };
}

/**
 * 신고 대상의 열쇠 — 결과를 모르는 저장을 브라우저에 둘 자리(계정과 함께, `usePendingReport`).
 * @param target - 신고 대상
 * @returns 문항 `p:` · 저장 항목 `i:` · 문제지 `paper:` + id
 */
export function reportTargetKey(target: ReportTarget): string {
  if (target.kind === 'problem') return `p:${target.problemId}`;
  if (target.kind === 'paperItem') return `i:${target.itemId}`;
  return `paper:${target.paperId}`;
}
