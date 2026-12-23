/**
 * 완성도 관문 — 날 전사(묶음 응답 원문에서 센 근거)·파서 결과와 **완성된 초안**을 견준다(순수 함수, 코덱스 15·16R).
 *
 * 원칙: AI 가 덜 읽었거나 다듬는 길에서 빠진 내용이 말없이 '멀쩡한 초안' 이 되면 안 된다. 의심스러우면 막고 사람에게 넘긴다 —
 * 예외를 두지 않는다(예외마다 다음 구멍이 됐다, 16R). 확인 화면은 본문·선지·그림을 고칠 수 없으므로 여기서 나는 경고는 모두
 * **block**(넣기 잠금)이고, 글은 '버리고 다시 올리거나 원장님께' 로 끝난다. 견주는 것:
 *  - 어느 묶음이든 번호까지 읽은 문항 → 초안에 그 자리가 있는가(`problem_lost`)
 *  - 묶음들이 본 선지 칸 수의 최댓값 → 객관식 초안의 선지 수(`choice_count_lost`), 선지 칸을 읽었는데 객관식이 아님
 *    (`type_choices_conflict` — 글자 있는 칸 하나 또는 칸 둘 이상), 잘릴 만큼 긴 선지(`choice_cut`)
 *  - 주인(합친 문항·지문)·쪽마다 본 그림(파서가 실은 `figure_need` 의 최댓값과 묶음들이 낸 서로 다른 자리 수 중 큰 쪽 —
 *    `figure-need.ts`) → 초안의 그 주인 그림(`figure_lost`)
 *  - 원문 항목 수 → 파서 결과 수(`item_dropped` — 이름표 없음·겹친 이름표·묶음 상한 밖 등 무엇이든 버렸으면)
 *  - 파서가 항목에 단 표시(`markup_lost`·`content_changed`·`figure_misplaced`)와 안 본 쪽을 적은 항목(`item_page_unseen`) — `item-flags.ts`
 * 번호 없는 문항(draft.pickProblems → `number_unread`)·잘린 본문(`body_cut`)·겹쳐 읽기의 어긋남(readings → `reading_conflict`)·
 * 채점 표식의 묶음 범위(proof-scope.scopeBatchMarks)는 그 자리에서 막는다.
 */
import type { BatchEvidence } from './completeness-scan';
import { ingestWarning, pageTarget, problemTarget } from './draft-warnings';
import { figureNeedByOwner, figureWarnings, type GateBatch } from './figure-need';
import { flaggedItemWarnings, unseenItemWarnings } from './item-flags';
import { problemSlotKey } from './problem-slot';
import type { AutoIngestDraft, AutoIngestWarning, DraftProblem } from './types';

const HAND_OFF = ' 이 초안은 넣을 수 없어요 — 버리고 사진을 다시 올리거나 원장님께 알려 주세요.';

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
 * @returns 막는 경고
 */
export function slotWarnings(s: SlotSummary, q: DraftProblem | undefined): AutoIngestWarning[] {
  if (!q) return [ingestWarning('problem_lost', 'block', `${s.label}을 읽었는데 초안에서 빠졌어요.${HAND_OFF}`, pageTarget(s.page))];
  const out: AutoIngestWarning[] = [];
  const target = problemTarget(q);
  // 빈 칸 하나(['']) 라도 선지 칸을 읽었으면 막는다 — 버리면 그 칸이 조용히 사라진다(코덱스 21R)
  if (q.type !== '객관식' && s.choiceCount >= 1) {
    out.push(ingestWarning('type_choices_conflict', 'block',
      `${q.type}으로 읽혔지만 선지 칸 ${s.choiceCount}개도 함께 읽혀, 객관식인지 시험지를 봐야 해요.${HAND_OFF}`, target));
  }
  if (q.type === '객관식' && q.choices.length < s.choiceCount) {
    out.push(ingestWarning('choice_count_lost', 'block',
      `선지를 ${s.choiceCount}칸 읽었는데 초안에는 ${q.choices.length}개뿐이에요(못 읽은 칸이 겹쳐 읽기에서 빠졌어요).${HAND_OFF}`, target));
  }
  if (s.choiceCut) out.push(ingestWarning('choice_cut', 'block', `선지가 너무 길어 뒷부분이 잘렸어요.${HAND_OFF}`, target));
  return out;
}

/**
 * 파서가 원문 항목을 버린 묶음.
 * @param batches - 관문 묶음
 * @returns 막는 경고(묶음마다 하나)
 */
export function droppedWarnings(batches: readonly GateBatch[]): AutoIngestWarning[] {
  return batches.flatMap((b) => {
    const lost = b.evidence.rawItems - b.draft.items.length;
    if (lost <= 0) return [];
    const first = b.evidence.pages[0];
    return [ingestWarning('item_dropped', 'block',
      `${first ?? 1}쪽부터 읽은 묶음에서 항목 ${lost}개를 정리하지 못해 뺐어요(이름표가 없거나 겹쳤어요).${HAND_OFF}`, pageTarget(first ?? 1))];
  });
}

/**
 * 완성도 관문 — 날 전사 근거·파서 결과와 완성된 초안(검사까지 마친 것)을 견준다.
 * @param batches - 관문 묶음(입력 차례)
 * @param refIds - 묶음마다 ref → 합친 id(병합 결과)
 * @param draft - 완성된 초안
 * @returns 막는 경고(빠진 것이 없으면 빈 목록)
 */
export function completenessWarnings(batches: readonly GateBatch[], refIds: readonly Map<string, string>[], draft: AutoIngestDraft): AutoIngestWarning[] {
  const bySlot = new Map(draft.problems.map((q) => [problemSlotKey(q.type, q.number, q.essaySection), q]));
  const slots = [...summarizeSlots(batches.map((b) => b.evidence))].flatMap(([slot, s]) => slotWarnings(s, bySlot.get(slot)));
  return [...slots, ...figureWarnings(figureNeedByOwner(batches, refIds), draft), ...droppedWarnings(batches),
    ...flaggedItemWarnings(batches), ...unseenItemWarnings(batches)];
}
