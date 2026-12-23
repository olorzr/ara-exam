/**
 * 겹쳐 읽은 쪽에서 구역이 엇갈린 문항 찾기(순수 함수).
 *
 * 병합 키는 (쪽, 구역, 번호)다(merge-keys.problemKeyBase) — 객관식 1번과 서술형 1번이 함께 있는 시험을 위해서. 그런데 같은 쪽을
 * 두 묶음이 읽고 한쪽은 '1번 객관식' 만, 다른 쪽은 '1번 서술형' 만 냈다면 한 문항의 유형을 달리 읽었는지, 두 문항을 하나씩
 * 놓쳤는지 가릴 수 없다(코덱스 2R). 둘 다 남겨 두고 막는 경고로 알린다 — 어느 한 묶음이라도 두 구역을 다 봤으면 실제로 두
 * 문항이 있는 것이라 막지 않는다.
 */
import type { OcrDraft } from '@/lib/problem-ocr/schema';
import { ingestWarning, pageTarget } from './draft-warnings';
import { inEssaySection } from './problem-slot';
import type { AutoIngestWarning } from './types';

/** 읽은 묶음 하나(쪽 번호 + 전사) */
export interface SectionBatch { draft: OcrDraft; pages: readonly number[] }

/** 엇갈린 자리 */
export interface SectionConflict { page: number; number: number }

/** 한 묶음이 그 쪽에서 본 번호 → 구역들 */
function sectionsOn(batch: SectionBatch, page: number): Map<number, Set<boolean>> {
  const out = new Map<number, Set<boolean>>();
  for (const item of batch.draft.items) {
    if (item.kind !== 'problem' || item.page !== page || item.number === null) continue;
    const set = out.get(item.number) ?? new Set<boolean>();
    set.add(inEssaySection(item.question_type, item.essay_section));
    out.set(item.number, set);
  }
  return out;
}

/** 한 쪽의 엇갈린 번호 — 묶음 둘 이상이 읽은 쪽만 */
function conflictsOn(batches: readonly SectionBatch[], page: number): number[] {
  const views = batches.filter((b) => b.pages.includes(page)).map((b) => sectionsOn(b, page));
  if (views.length < 2) return [];
  const numbers = new Set(views.flatMap((v) => [...v.keys()]));
  return [...numbers].filter((n) => {
    const union = new Set(views.flatMap((v) => [...(v.get(n) ?? [])]));
    return union.size === 2 && !views.some((v) => v.get(n)?.size === 2);
  }).sort((a, b) => a - b);
}

/**
 * 겹쳐 읽은 쪽에서 묶음마다 구역(서술형·아닌 것)을 달리 읽은 문항 번호.
 * @param batches - 읽은 묶음
 * @returns 엇갈린 자리(쪽 차례)
 */
export function sectionConflicts(batches: readonly SectionBatch[]): SectionConflict[] {
  const pages = [...new Set(batches.flatMap((b) => b.pages))].sort((a, b) => a - b);
  return pages.flatMap((page) => conflictsOn(batches, page).map((number) => ({ page, number })));
}

/**
 * 엇갈린 자리마다 막는 경고.
 * @param conflicts - sectionConflicts 결과
 * @returns 경고(쪽을 가리킨다)
 */
export function sectionConflictWarnings(conflicts: readonly SectionConflict[]): AutoIngestWarning[] {
  return conflicts.map(({ page, number }) => ingestWarning('section_conflict', 'block',
    `${page}쪽 ${number}번을 겹쳐 읽은 묶음이 서로 다른 구역(서술형·객관식)으로 읽었어요. 한 문항이 둘로 나뉘었을 수 있어 넣을 수 없어요 — 버리고 다시 올려 주세요.`,
    pageTarget(page)));
}
