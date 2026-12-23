/**
 * 한 주인 읽기의 추가 검사(순수 함수) — `owner-readings.ts` 가 주인을 정한 뒤 부른다(300줄 상한으로 뗐다, 코덱스 22R).
 *
 *  - 지문: 주인 묶음 조각을 이은 것과 똑같은가(`passage_fragment_lost`) · 쪽 경계 되풀이(`passage_boundary_repeat`) ·
 *    끝나지 않은 이어짐(`passage_open`) · **머리 없는 이어짐**(`passage_head_missing`)
 *  - 문항: 주인 묶음의 그 문항 항목과 발문·선지가 그대로인가(`content_changed`) · 딸린 지문 참조가 **어느 묶음에서든** 안 풀렸는가(`passage_link_lost`)
 * 모두 '확인' 경고이고 그 지문·문항 카드를 가리킨다(원장님 결정 2026-12-23 — 막지 않는다).
 */
import type { PassageDraft, ProblemDraft } from '@/lib/problem-ocr/merge';
import type { OcrDraft, OcrItem } from '@/lib/problem-ocr/schema';
import { ingestWarning } from './draft-warnings';
import { hasBoundaryRepeat } from './passage-boundary';
import { problemSlotLabel } from './problem-slot';
import { identicalReading, toReading } from '@/lib/problem-ocr/reading-marks';
import type { AutoIngestWarning } from './types';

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
 * 자리 하나의 확인 경고 — 그 카드를 가리킨다(이름표는 초안이 만들어진 뒤 `retargetWarnings` 가 맞춘다).
 * @param code - 경고 코드
 * @param slot - 자리
 * @param message - 선생님께 보일 글(자리 이름은 이름표에 있다)
 * @returns 경고
 */
export function notice(code: string, slot: Slot, message: string): AutoIngestWarning {
  return ingestWarning(code, 'warn', message, { kind: slot.kind, id: slot.draft.id, page: slot.draft.page_no, label: slotLabel(slot) });
}

/** 묶음에서 이 자리로 합쳐진 항목(응답 차례) */
function itemsOf(slot: Slot, batch: OwnerBatch, refIds: ReadonlyMap<string, string> | undefined): OcrItem[] {
  return batch.draft.items.filter((it) => it.kind === slot.kind && refIds?.get(it.ref) === slot.draft.id);
}

/**
 * 다른 읽기가 **주인 묶음이 못 본 쪽으로** 이어진다고 적었는가(코덱스 29R) — 주인 묶음의 마지막 쪽 조각을 다른 읽기가 '다음 쪽으로 이어진다'
 * (continues)로, 첫 쪽 조각을 '앞 쪽에서 이어진다'(continued)로 읽었다. 주인 묶음이 그 앞뒤 쪽을 함께 봤으면 주인을 믿는다 — 지문의 뒤쪽만
 * 본 묶음은 앞이 있는지 모르고 표시를 잘못 달기 쉽다(시험 운전 4건의 표시 대부분이 그랬다).
 * 단 '이어진다' 고 읽힌 쪽에서 **주인 읽기가 끝나 버렸으면** 알린다 — 다음 쪽을 봤어도 둘째 작품을 빠뜨렸을 수 있다.
 */
function flagAtEdge(flag: 'continues' | 'continued', others: readonly OcrItem[], pages: readonly number[], ownEnd = -1): boolean {
  const edge = flag === 'continues' ? pages.at(-1) : pages[0];
  return others.some((it) => it[flag] && (it.page === edge || it.page === ownEnd));
}

/**
 * 지문 주인 읽기의 추가 검사 — 조각 유실·쪽 경계 되풀이·끝나지 않은 이어짐·머리 없는 이어짐.
 * @param slot - 지문 자리
 * @param owner - 주인 읽기
 * @param at - 주인 묶음 차례
 * @param batches - 묶음
 * @param refIds - 묶음마다 ref → 합친 id
 * @returns 확인 경고
 */
export function passageChecks(slot: Slot, owner: PassageDraft, at: number, batches: readonly OwnerBatch[], refIds: readonly Map<string, string>[]): AutoIngestWarning[] {
  const ownItems = itemsOf(slot, batches[at], refIds[at]);
  const own = ownItems.map((it) => it.html);
  const otherItems = batches.flatMap((b, i) => (i === at ? [] : itemsOf(slot, b, refIds[i])));
  const pages = batches[at].pages;
  const out: AutoIngestWarning[] = [];
  if (!identicalReading(toReading(owner.html), toReading(own.join('\n')))) {
    out.push(notice('passage_fragment_lost', slot, '읽은 조각을 이어 붙이다 글이나 밑줄·표가 달라졌을 수 있어요. 시험지와 견줘 주세요.'));
  }
  if (hasBoundaryRepeat(own)) out.push(notice('passage_boundary_repeat', slot, '쪽이 넘어가는 곳에 같은 줄이 두 번 있어요. 시험지에도 두 번 인쇄됐는지 봐 주세요.'));
  if (owner.open || flagAtEdge('continues', otherItems, pages, Math.max(...ownItems.map((it) => it.page)))) out.push(notice('passage_open', slot, '다음 쪽으로 이어지는 지문일 수 있어요. 끝까지 있는지 봐 주세요.'));
  if (ownItems[0]?.continued || flagAtEdge('continued', otherItems, pages)) out.push(notice('passage_head_missing', slot, '앞 쪽에서 이어지는 지문일 수 있어요. 처음부터 있는지 봐 주세요.'));
  return out;
}

/**
 * 문항 주인 읽기의 추가 검사 — 주인 묶음 항목 그대로인가, 어느 읽기든 딸린 지문 참조가 풀렸는가.
 * @param slot - 문항 자리
 * @param owner - 주인 읽기(그 묶음만 합친 결과)
 * @param at - 주인 묶음 차례
 * @param batches - 묶음
 * @param refIds - 묶음마다 ref → 합친 id
 * @returns 확인 경고
 */
export function problemChecks(slot: Slot, owner: ProblemDraft, at: number, batches: readonly OwnerBatch[], refIds: readonly Map<string, string>[]): AutoIngestWarning[] {
  const items = itemsOf(slot, batches[at], refIds[at]);
  const out: AutoIngestWarning[] = [];
  if (batches.some((b, i) => itemsOf(slot, b, refIds[i]).some((it) => it.passage_unresolved))) {
    out.push(notice('passage_link_lost', slot, '딸린 지문이 있다고 읽혔는데 어느 지문인지 못 찾았어요. 딸린 지문을 골라 주세요.'));
  }
  const same = (a: string, b: string) => identicalReading(toReading(a), toReading(b));
  const item = items.length === 1 ? items[0] : null;
  const verbatim = item !== null && same(owner.stem_html, item.stem_html) && owner.choices.length === item.choices.length
    && owner.choices.every((c, k) => same(c, item.choices[k]));
  if (!verbatim) out.push(notice('content_changed', slot, '합치는 중에 글이 달라졌을 수 있어요. 시험지와 견줘 주세요.'));
  return out;
}
