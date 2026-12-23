/**
 * 초안 끝 글 지키기 — 교정까지 마친 바탕과 검사(checkDraft)를 마친 초안의 글이 같은가(순수 함수, 코덱스 22R).
 *
 * 파서는 날 칸 → 저장 칸을(`field-fidelity.ts`), 교정 적용은 고친 칸의 정화를(`proof-apply.ts`) 따로 본다. 그 뒤에도 검사가 칸을
 * 다시 정화하고 선지를 자르므로, 바탕(교정 적용 뒤)을 떠 두었다가 완성된 초안과 **글자·구조(`fidelityText`)와 모든 요소·속성
 * (`sameMarkup`, 코덱스 26R)** 를 견준다. 다르면 `content_changed` 로 넣기를 막는다.
 *
 * 견주지 않는 것: 초안에 없는 항목(번호 없음·상한 밖 — 다른 검사가 막는다), 못 읽은 자리 글(`UNREAD_HTML`·`UNREAD_CHOICE` — 이미 막혔다),
 * 객관식이 아닌 문항의 선지(초안이 일부러 비운다). 그림 자리표시자는 `fidelityText` 가 빼고 견준다(그림 맞추기는 따로 알린다).
 */
import type { MergeResult } from '@/lib/problem-ocr/merge';
import { fidelityText, type FidelityField } from '@/lib/problem-ocr/field-fidelity';
import { sameMarkup } from '@/lib/problem-ocr/photo-markup';
import { UNREAD_CHOICE, UNREAD_HTML } from './checks';
import { ingestWarning, passageTarget, problemTarget } from './draft-warnings';
import { problemSlotLabel } from './problem-slot';
import type { AutoIngestDraft, AutoIngestWarning } from './types';

/** 교정까지 마친 바탕의 글(항목 id 로) */
export interface FidelitySnapshot {
  passages: Map<string, string>;
  problems: Map<string, { stem: string; choices: string[] }>;
}

/**
 * 바탕의 글을 떠 둔다(교정 적용 뒤, 초안 만들기 전).
 * @param merged - 바탕
 * @returns 떠 둔 글
 */
export function snapshotFidelity(merged: Pick<MergeResult, 'passages' | 'problems'>): FidelitySnapshot {
  return {
    passages: new Map(merged.passages.map((p) => [p.id, p.html])),
    problems: new Map(merged.problems.map((q) => [q.id, { stem: q.stem_html, choices: [...q.choices] }])),
  };
}

/**
 * 두 칸의 글이 같은가.
 * @param before - 바탕 칸
 * @param after - 초안 칸
 * @param field - 칸 종류
 * @returns 같으면 true
 */
export function sameField(before: string, after: string, field: FidelityField): boolean {
  return fidelityText(before, field) === fidelityText(after, field) && sameMarkup(before, after);
}

const MESSAGE = '의 글이 저장 모양으로 다듬는 중에 달라졌어요(지워진 글·서식이 있어요). 시험지와 견줘 고쳐 주세요.';

function choicesSame(before: readonly string[], after: readonly string[]): boolean {
  if (before.length > after.length) return false;
  return before.every((c, i) => after[i] === UNREAD_CHOICE || sameField(c, after[i], 'choice'));
}

/**
 * 완성된 초안을 바탕과 견준다.
 * @param snap - 교정 적용 뒤 떠 둔 바탕
 * @param draft - checkDraft 까지 마친 초안
 * @returns 막는 경고(달라진 항목마다)
 */
export function draftFidelityWarnings(snap: FidelitySnapshot, draft: AutoIngestDraft): AutoIngestWarning[] {
  const out: AutoIngestWarning[] = [];
  for (const p of draft.passages) {
    const before = snap.passages.get(p.id);
    if (before === undefined || p.html === UNREAD_HTML || sameField(before, p.html, 'passage')) continue;
    out.push(ingestWarning('content_changed', 'block', `지문 '${p.label || p.order + 1}'${MESSAGE}`, passageTarget(p)));
  }
  for (const q of draft.problems) {
    const before = snap.problems.get(q.id);
    if (before === undefined) continue;
    const stemOk = q.html === UNREAD_HTML || sameField(before.stem, q.html, 'stem');
    const choicesOk = q.type !== '객관식' || choicesSame(before.choices, q.choices);
    if (stemOk && choicesOk) continue;
    out.push(ingestWarning('content_changed', 'block', `${problemSlotLabel(q.type, q.number, q.essaySection === true)}${MESSAGE}`, problemTarget(q)));
  }
  return out;
}
