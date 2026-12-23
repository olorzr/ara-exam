/**
 * 한 주인 읽기의 추가 검사(순수 함수) — `owner-readings.ts` 가 주인을 정한 뒤 부른다(300줄 상한으로 뗐다, 코덱스 22R).
 *
 *  - 지문: 주인 묶음 조각을 이은 것과 자리까지 똑같은가(`passage_fragment_lost`) · 쪽 경계 되풀이(`passage_boundary_repeat`) ·
 *    끝나지 않은 이어짐(`passage_open`) · **머리 없는 이어짐**(`passage_head_missing` — 주인 묶음의 첫 조각이 '앞 쪽에서 이어진다' 인데
 *    앞 조각이 없다, 코덱스 22R)
 *  - 문항: 주인 묶음의 그 문항 항목과 발문·선지가 그대로인가(`content_changed` — 묶음 하나를 합치는 길이 글을 바꾸면 막는다) ·
 *    딸린 지문 참조가 **어느 묶음에서든** 안 풀렸는가(`passage_link_lost` — 지문 없이 넣지 않는다, 코덱스 22R. 23R — 주인이 아닌
 *    읽기의 풀리지 않은 참조는 '참조 없음' 과 같아 보여 주인 대조를 지나갔다)
 * 안 본 쪽을 적은 그림·항목은 여기서 견주지 않는다 — `item-flags.ts` 가 늘 막는다(코덱스 24R).
 */
import type { PassageDraft, ProblemDraft } from '@/lib/problem-ocr/merge';
import type { OcrDraft, OcrItem } from '@/lib/problem-ocr/schema';
import { ingestWarning, pageTarget } from './draft-warnings';
import { hasBoundaryRepeat } from './passage-boundary';
import { problemSlotLabel } from './problem-slot';
import { containsReading, identicalReading, toReading } from '@/lib/problem-ocr/reading-marks';
import type { AutoIngestWarning } from './types';

const HAND_OFF = ' 이 초안은 넣을 수 없어요 — 버리고 사진을 다시 올리거나 원장님께 알려 주세요.';

/** 한 주인 읽기가 보는 묶음 */
export interface OwnerBatch { draft: OcrDraft; pages: number[] }

/** 견줄 자리 — 합친 문항이나 지문 */
export type Slot = { kind: 'problem'; draft: ProblemDraft } | { kind: 'passage'; draft: PassageDraft };

function slotLabel(slot: Slot): string {
  if (slot.kind === 'passage') return `${slot.draft.label || `${slot.draft.page_no}쪽`} 지문`;
  const q = slot.draft;
  return q.number === null ? `${q.page_no}쪽 번호 없는 문항` : problemSlotLabel(q.question_type, q.number, q.essay_section);
}

/**
 * 자리 하나의 막는 경고.
 * @param code - 경고 코드
 * @param slot - 자리
 * @param message - 자리 이름 뒤에 붙일 글
 * @returns 경고
 */
export function block(code: string, slot: Slot, message: string): AutoIngestWarning {
  return ingestWarning(code, 'block', `${slotLabel(slot)}${message}${HAND_OFF}`, pageTarget(slot.draft.page_no));
}

/** 묶음에서 이 자리로 합쳐진 항목(응답 차례) */
function itemsOf(slot: Slot, batch: OwnerBatch, refIds: ReadonlyMap<string, string> | undefined): OcrItem[] {
  return batch.draft.items.filter((it) => it.kind === slot.kind && refIds?.get(it.ref) === slot.draft.id);
}

/**
 * 다른 읽기가 주인과 다르게 이어짐을 적었는가(코덱스 29R) — 주인 묶음이 본 쪽의 조각을 다른 읽기가 '다음 쪽으로 이어진다'(continues)·
 * '앞 쪽에서 이어진다'(continued) 로 읽었는데 주인의 그 쪽 조각에는 그 표시가 없다. 1~3쪽·3~5쪽 묶음이 같은 3쪽 지문을 읽고 뒤 묶음만
 * 이어진다고 했는데, 닫힌 주인 읽기가 그대로 지나갔다 — 어느 쪽이 맞는지 모르니 막는다.
 */
function flagDisagrees(flag: 'continues' | 'continued', own: readonly OcrItem[], others: readonly OcrItem[], pages: readonly number[]): boolean {
  return others.some((it) => it[flag] && pages.includes(it.page) && !own.some((o) => o.page === it.page && o[flag]));
}

/**
 * 지문 주인 읽기의 추가 검사 — 조각 유실·쪽 경계 되풀이·끝나지 않은 이어짐·머리 없는 이어짐(다른 읽기의 이어짐 표시까지, 코덱스 29R).
 * @param slot - 지문 자리
 * @param owner - 주인 읽기
 * @param at - 주인 묶음 차례
 * @param batches - 묶음
 * @param refIds - 묶음마다 ref → 합친 id
 * @returns 막는 경고
 */
export function passageChecks(slot: Slot, owner: PassageDraft, at: number, batches: readonly OwnerBatch[], refIds: readonly Map<string, string>[]): AutoIngestWarning[] {
  const whole = toReading(owner.html);
  const ownItems = itemsOf(slot, batches[at], refIds[at]);
  const own = ownItems.map((it) => it.html);
  const otherItems = batches.flatMap((b, i) => (i === at ? [] : itemsOf(slot, b, refIds[i])));
  const pages = batches[at].pages;
  const out: AutoIngestWarning[] = [];
  if (!identicalReading(whole, toReading(own.join('\n'))) || otherItems.some((it) => !containsReading(whole, toReading(it.html)))) {
    out.push(block('passage_fragment_lost', slot, '에서 읽은 글 조각이 밑줄·표 모양까지 그대로 남지 않았어요.'));
  }
  if (hasBoundaryRepeat(own)) out.push(block('passage_boundary_repeat', slot, '의 다음 쪽 첫머리가 앞 쪽 마지막 줄과 같아요 — 시험지에 두 번 인쇄된 줄인지 한 줄을 두 번 읽은 것인지 봐야 해요.'));
  if (owner.open || flagDisagrees('continues', ownItems, otherItems, pages)) out.push(block('passage_open', slot, '이 다음 쪽으로 이어진다고 읽혔는데 이어지는 글을 찾지 못했어요.'));
  if (ownItems[0]?.continued || flagDisagrees('continued', ownItems, otherItems, pages)) out.push(block('passage_head_missing', slot, '이 앞 쪽에서 이어진다고 읽혔는데 앞부분을 함께 읽은 읽기가 없어요.'));
  return out;
}

/**
 * 문항 주인 읽기의 추가 검사 — 주인 묶음 항목 그대로인가, 어느 읽기든 딸린 지문 참조가 풀렸는가.
 * @param slot - 문항 자리
 * @param owner - 주인 읽기(그 묶음만 합친 결과)
 * @param at - 주인 묶음 차례
 * @param batches - 묶음
 * @param refIds - 묶음마다 ref → 합친 id
 * @returns 막는 경고
 */
export function problemChecks(slot: Slot, owner: ProblemDraft, at: number, batches: readonly OwnerBatch[], refIds: readonly Map<string, string>[]): AutoIngestWarning[] {
  const items = itemsOf(slot, batches[at], refIds[at]);
  const out: AutoIngestWarning[] = [];
  if (batches.some((b, i) => itemsOf(slot, b, refIds[i]).some((it) => it.passage_unresolved))) {
    out.push(block('passage_link_lost', slot, '에 딸린 지문을 가리켰는데 그 지문을 함께 읽은 읽기가 없어 지문 없이 넣을 수 없어요.'));
  }
  const same = (a: string, b: string) => identicalReading(toReading(a), toReading(b));
  const item = items.length === 1 ? items[0] : null;
  const verbatim = item !== null && same(owner.stem_html, item.stem_html) && owner.choices.length === item.choices.length
    && owner.choices.every((c, k) => same(c, item.choices[k]));
  if (!verbatim) out.push(block('content_changed', slot, '을 읽은 그대로 옮기지 못했어요(합치는 길에서 글이 바뀌었어요).'));
  return out;
}
