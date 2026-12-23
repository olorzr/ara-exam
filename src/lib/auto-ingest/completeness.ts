/**
 * 완성도 관문 — 날 전사(묶음 응답 원문에서 센 근거)·파서 결과와 **완성된 초안**을 견준다(순수 함수, 코덱스 15·16R).
 *
 * 원칙: AI 가 덜 읽었거나 다듬는 길에서 빠진 내용이 **말없이** '멀쩡한 초안' 이 되면 안 된다. 의심스러우면 그 자리에 '확인' 경고를 단다 —
 * 막지 않는다(원장님 결정 2026-12-23: 확인 화면에서 본문·선지까지 고칠 수 있다). 견주는 것:
 *  - 어느 묶음이든 번호까지 읽은 문항 → 초안에 그 자리가 있는가(`problem_lost`)
 *  - 묶음들이 본 선지 칸 수의 최댓값 → 객관식 초안의 선지 수(`choice_count_lost`), 선지 칸을 읽었는데 객관식이 아님
 *    (`type_choices_conflict`), 잘릴 만큼 긴 선지(`choice_cut`)
 *  - 주인·쪽마다 본 그림 → 초안의 그 주인 그림(`figure_lost`, `figure-need.ts`)
 *  - 원문 항목 수 → 파서 결과 수(`item_dropped` — 이름표 없음·겹친 이름표·묶음 상한 밖 등 무엇이든 버렸으면)
 *  - 파서가 항목에 단 표시와 안 본 쪽을 적은 항목 — `item-flags.ts`
 * 번호 없는 문항(draft.pickProblems)·겹쳐 읽기의 어긋남(reading-diffs)·채점 표식의 묶음 범위(proof-scope)는 그 자리에서 알린다.
 */
import type { BatchEvidence } from './completeness-scan';
import { ingestWarning, pageTarget, problemTarget } from './draft-warnings';
import { figureNeedByOwner, figureWarnings, type GateBatch } from './figure-need';
import { flaggedItemWarnings, unseenItemWarnings } from './item-flags';
import { problemSlotKey } from './problem-slot';
import type { AutoIngestDraft, AutoIngestWarning, DraftProblem } from './types';

/** 묶음들을 합친 자리 하나의 근거 */
export interface SlotSummary {
  label: string;
  page: number;
  /** 가장 많이 본 선지 칸 수 */
  choiceCount: number;
  /** 가장 많이 본, 글자가 있는 선지 수 */
  filledChoices: number;
  /** 어느 읽기든 잘릴 만큼 긴 선지를 냈다 */
  choiceCut: boolean;
}

/**
 * 묶음들의 문항 근거를 자리마다 합친다(칸 수는 최댓값, 잘림은 하나라도).
 * @param evidence - 묶음 근거들
 * @returns 자리 열쇠 → 근거
 */
export function summarizeSlots(evidence: readonly BatchEvidence[]): Map<string, SlotSummary> {
  const out = new Map<string, SlotSummary>();
  for (const s of evidence.flatMap((e) => e.problems)) {
    const prev = out.get(s.slot);
    out.set(s.slot, prev
      ? {
        ...prev, choiceCount: Math.max(prev.choiceCount, s.choiceCount), filledChoices: Math.max(prev.filledChoices, s.filledChoices),
        choiceCut: prev.choiceCut || s.choiceCut,
      }
      : { label: s.label, page: s.page, choiceCount: s.choiceCount, filledChoices: s.filledChoices, choiceCut: s.choiceCut });
  }
  return out;
}

/**
 * 자리 하나의 근거와 초안 문항을 견준다.
 * @param s - 합친 근거
 * @param q - 초안의 그 자리 문항(없으면 undefined)
 * @returns 확인 경고
 */
export function slotWarnings(s: SlotSummary, q: DraftProblem | undefined): AutoIngestWarning[] {
  if (!q) return [ingestWarning('problem_lost', 'warn', `${s.label}을 읽었는데 초안에 없어요. 번호가 다르게 붙었거나 빠졌는지 봐 주세요.`, pageTarget(s.page))];
  const out: AutoIngestWarning[] = [];
  const target = problemTarget(q);
  // 빈 칸 하나(['']) 라도 선지 칸을 읽었으면 알린다 — 버리면 그 칸이 조용히 사라진다(코덱스 21R)
  if (q.type !== '객관식' && s.choiceCount >= 1) {
    out.push(ingestWarning('type_choices_conflict', 'warn',
      `${q.type}으로 읽었는데 선지도 ${s.choiceCount}개 읽혔어요. 객관식이면 [본문 고치기] 에서 선지를 적어 주세요.`, target));
  }
  if (q.type === '객관식' && q.choices.length < s.choiceCount) {
    out.push(ingestWarning('choice_count_lost', 'warn',
      `선지를 ${s.choiceCount}개로 읽은 적이 있는데 초안에는 ${q.choices.length}개예요. 빠진 선지가 없는지 봐 주세요.`, target));
  }
  if (s.choiceCut) out.push(ingestWarning('choice_cut', 'warn', '선지가 너무 길어 뒷부분이 잘렸을 수 있어요. 끝까지 있는지 봐 주세요.', target));
  return out;
}

const pageSpan = (pages: readonly number[]): string =>
  (pages.length > 1 ? `${pages[0]}~${pages[pages.length - 1]}쪽` : `${pages[0] ?? 1}쪽`);

/**
 * 파서가 원문 항목을 버린 묶음.
 * @param batches - 관문 묶음
 * @returns 확인 경고(묶음마다 하나)
 */
export function droppedWarnings(batches: readonly GateBatch[]): AutoIngestWarning[] {
  return batches.flatMap((b) => {
    const lost = b.evidence.rawItems - b.draft.items.length;
    if (lost <= 0) return [];
    const first = b.evidence.pages[0];
    return [ingestWarning('item_dropped', 'warn',
      `${pageSpan(b.evidence.pages)}을 읽은 것 중 ${lost}개를 정리하지 못해 뺐어요. 그 쪽에서 빠진 지문·문항이 없는지 봐 주세요.`, pageTarget(first ?? 1))];
  });
}

/**
 * 완성도 관문 — 날 전사 근거·파서 결과와 완성된 초안(검사까지 마친 것)을 견준다.
 * @param batches - 관문 묶음(입력 차례)
 * @param refIds - 묶음마다 ref → 합친 id(병합 결과)
 * @param draft - 완성된 초안
 * @returns 확인 경고(빠진 것이 없으면 빈 목록)
 */
export function completenessWarnings(batches: readonly GateBatch[], refIds: readonly Map<string, string>[], draft: AutoIngestDraft): AutoIngestWarning[] {
  const bySlot = new Map(draft.problems.map((q) => [problemSlotKey(q.type, q.number, q.essaySection), q]));
  const slots = [...summarizeSlots(batches.map((b) => b.evidence))].flatMap(([slot, s]) => slotWarnings(s, bySlot.get(slot)));
  return [...slots, ...figureWarnings(figureNeedByOwner(batches, refIds), draft), ...droppedWarnings(batches),
    ...flaggedItemWarnings(batches, refIds), ...unseenItemWarnings(batches)];
}
