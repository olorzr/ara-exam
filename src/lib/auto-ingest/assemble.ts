/**
 * 읽은 묶음 + 교정 → 초안(순수 함수 — 크론과 시험 실행이 같이 쓴다).
 *
 * 차례: 한 주인 읽기 바탕(photoBase — 문항·지문마다 읽기 하나를 그대로, 다른 읽기는 견주기만, 코덱스 18R) → 구조 검사(verifyStructure)
 * → 교정 적용(교정이 본 것과 **같은 바탕**에, 한 번만 나오는 글만) → 바탕 떠 두기(끝 글 지키기, 코덱스 22R) → 정답 결정
 * (지피티·클로드 표식 대조) → 초안 모양(buildDraft) → 검사(checkDraft) → 떠 둔 바탕과 견주기(draftFidelityWarnings) → 경고 정리.
 */
import { verifyStructure } from '@/lib/problem-ocr/verify-structure';
import { answerFromMarks, type AnswerDecision } from './answers';
import { checkDraft } from './checks';
import { buildDraft } from './draft';
import { draftFidelityWarnings, snapshotFidelity } from './draft-fidelity';
import { finalizeWarnings, ingestWarning, retargetWarnings } from './draft-warnings';
import { collectMarks, type NameBox } from './photo-marks';
import { problemSlotKey } from './problem-slot';
import type { ProofResult } from './proof';
import { applyProofEdits, type ProofApplied } from './proof-apply';
import { scopeBatchMarks } from './proof-scope';
import { completenessWarnings } from './completeness';
import { photoBase } from './owner-readings';
import { quietNotes } from './quiet-notes';
import { readingDiffWarnings } from './reading-diffs';
import { sectionConflicts, sectionConflictWarnings } from './section-overlap';
import type { ParsedBatch } from './transcribe';
import { type AutoIngestDraft, type AutoIngestWarning, type DraftPage, type JobIdentity } from './types';

/** 초안 재료 */
export interface AssembleInput {
  identity: JobIdentity;
  subject: string | null;
  textbook: string | null;
  pages: DraftPage[];
  batches: ParsedBatch[];
  /** 교정 결과 — 못 했으면 null(정답은 모두 비운다) */
  proof: ProofResult | null;
  /** 머리글 학교 이름이 달라 보였다 */
  schoolDiffers?: boolean;
  newId?: () => string;
}

/** 초안과 이름 칸 */
export interface Assembled { draft: AutoIngestDraft; nameBoxes: NameBox[] }

/**
 * 묶음들의 이름 칸을 모은다(같은 칸은 하나).
 * @param batches - 읽은 묶음
 * @returns 이름 칸
 */
export function collectNameBoxes(batches: readonly ParsedBatch[]): NameBox[] {
  const seen = new Set<string>();
  return batches.flatMap((b) => b.extras.nameBoxes).filter((box) => {
    const key = [box.page, box.x, box.y, box.w, box.h].map((v) => v.toFixed(3)).join(',');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * 쪽 번호 목록을 범위 글로('3~8, 12쪽').
 * @param pages - 쪽(차례대로)
 * @returns 범위 글
 */
export function pageRanges(pages: readonly number[]): string {
  const parts: string[] = [];
  for (let i = 0; i < pages.length; i += 1) {
    let j = i;
    while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j += 1;
    parts.push(i === j ? String(pages[i]) : `${pages[i]}~${pages[j]}`);
    i = j;
  }
  return `${parts.join(', ')}쪽`;
}

function proofWarnings(proof: ProofResult | null, applied: ProofApplied): AutoIngestWarning[] {
  if (!proof) return [ingestWarning('proof_unavailable', 'warn', '교정(두 번째 읽기)을 못 해 정답을 모두 비웠어요. 서식도 한 번 더 봐 주세요.')];
  const out = proof.notes.map((n) => n.trim()).filter(Boolean).map((n) => ingestWarning('proof_note', 'info', n));
  if (proof.missingPages && proof.missingPages.length > 0) {
    out.push(ingestWarning('proof_partial', 'warn', `${pageRanges(proof.missingPages)}은 교정을 못 해 그 쪽 정답을 비웠어요. 서식도 한 번 더 봐 주세요.`));
  }
  if (proof.markConflicts && proof.markConflicts.length > 0) {
    const slots = proof.markConflicts.map((s) => `${s}번`).join(', ');
    out.push(ingestWarning('proof_mark_conflict', 'warn', `${slots}은 교정 읽기에서 채점 표식이 엇갈려(묶음 둘이 다르게 읽었거나 한 문항에 표식이 둘) 그 정답을 비웠어요.`));
  }
  if (applied.skipped.length > 0) out.push(ingestWarning('proof_skipped', 'info', `교정 제안 ${applied.skipped.length}곳은 자리를 못 찾았거나 서로 겹쳐 적용하지 않았어요.`));
  // 지우는 고침은 버리되 알린다 — 글·서식이 정말 남는 것이 맞는지는 시험지를 봐야 안다(코덱스 19R)
  if (applied.removals.length > 0) {
    out.push(ingestWarning('proof_removal_skipped', 'warn', `교정이 글·서식·표 칸을 지우거나 그림 자리를 바꾸자고 한 ${applied.removals.length}곳은 적용하지 않았어요. 그 자리를 시험지와 견줘 주세요.`));
  }
  return out;
}

/**
 * 초안을 만든다.
 * @param input - 재료
 * @returns 초안(검사·경고 정리까지)과 이름 칸
 */
export function assembleDraft(input: AssembleInput): Assembled {
  // 교정(proof-steps.runProof)이 본 바탕과 같은 함수·같은 묶음이다 — 교정의 고칠 곳은 그 바탕에만 붙는다(코덱스 18R)
  const { merged, warnings: readingWarnings, diffs } = photoBase(input.batches, input.newId);
  merged.warnings.push(...verifyStructure(merged));
  const applied = input.proof ? applyProofEdits(merged, input.proof.edits) : { applied: 0, skipped: [], removals: [] };
  // 교정까지 마친 바탕을 떠 두고 검사를 마친 초안과 견준다 — 다듬기·정화·자르기가 글을 지우면 알린다(코덱스 22R)
  const fidelity = snapshotFidelity(merged);
  // 묶음마다 자기가 본 쪽의 문항 표식만(코덱스 15R)
  const gpt = collectMarks(input.batches.map((b) => scopeBatchMarks(b.extras.marks, merged, b.pages)));
  const answers = new Map<string, AnswerDecision>();
  for (const q of merged.problems) {
    if (q.number === null) continue;
    const slot = problemSlotKey(q.question_type, q.number, q.essay_section);
    if (answers.has(slot)) continue;
    answers.set(slot, answerFromMarks(q.question_type, gpt.marks.get(slot) ?? null, input.proof?.marks.get(slot) ?? null));
  }
  const draft = checkDraft(buildDraft({
    identity: input.identity, subject: input.subject, textbook: input.textbook, pages: input.pages, merged, answers,
  }));
  const extra = [
    ...sectionConflictWarnings(sectionConflicts(input.batches)), ...proofWarnings(input.proof, applied), ...readingWarnings,
    // 겹쳐 읽은 두 읽기가 다른 곳 — 교정이 풀어 준 곳은 빼고 둘 다 보여 준다
    ...readingDiffWarnings(diffs, draft),
    // 날 전사·파서 결과와 완성된 초안을 견준다 — 읽은 것이 빠졌으면 알린다(코덱스 15·16R)
    ...completenessWarnings(input.batches, merged.refIds ?? [], draft), ...draftFidelityWarnings(fidelity, draft),
  ];
  if (gpt.conflicts.length > 0) {
    extra.push(ingestWarning('marks_conflict', 'warn', `채점 표식이 엇갈리게 읽혀(겹쳐 읽은 쪽이 다르거나 한 문항에 표식이 둘) 정답을 비운 문항: ${gpt.conflicts.slice(0, 20).map((k) => `${k}번`).join(', ')}`));
  }
  if (input.schoolDiffers) extra.push(ingestWarning('header_school', 'warn', '시험지 머리글의 학교 이름이 분석과 달라 보여요. 맞는 시험지인지 봐 주세요.'));
  draft.warnings = finalizeWarnings(quietNotes(retargetWarnings([...draft.warnings, ...extra], draft)));
  return { draft, nameBoxes: collectNameBoxes(input.batches) };
}
