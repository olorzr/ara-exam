/**
 * 클로드 교정 단계 — 쪽 묶음(PROOF_CHUNK_PAGES 쪽)마다 한 번씩 부른다.
 *
 * 한 번에 30쪽을 보내면 교정이 클로드 SDK 의 응답 머리 대기(300초) 안에 못 끝날 수 있어, 묶음마다 시한
 * (PROOF_RUN.timeoutMs ≤ 280초) 안에 끝나는 크기로 나눈다. 묶음 결과는 진행 열쇠(`proof-1-1-8` …)에 따로 저장하고,
 * 다시 돌면 저장한 묶음은 건너뛴다. 묶음 하나를 못 하면(읽기 실패·모양 깨짐·사진 축소 실패) 그 묶음만 '못 함' 으로
 * 적고 넘어간다 — 그 쪽 문항의 정답은 비운다(answers.ts 가 클로드 표식 없음 = 비움으로 본다).
 * 받아들인 한계: 묶음 경계를 넘는 지문은 시작 쪽 묶음에서만 교정한다(그 뒤 쪽 사진은 그 묶음에 없다).
 * ⚠️ 교정이 보는 전사는 초안(assemble)과 **같은 바탕**(`photoBase` — 한 주인 읽기)이다. 저장한 묶음 결과에는 보낸 전사의
 * 지문(`base`)을 함께 두고, 다시 돌 때 지금 바탕의 지문과 다르면 버리고 다시 교정한다 — 다른 글에 맞춘 고칠 곳을 붙이지 않게(코덱스 18R).
 * 쪽 묶음 전의 한 번 교정(`proof` 열쇠)은 지문이 없어 쓰지 않는다.
 */
import type { MergeResult } from '@/lib/problem-ocr/merge';
import { fitDataUrl, PROOF_MAX_SIDE, proofPageBudget } from './image-fit';
import type { JobPage } from './photos';
import { photoBase } from './owner-readings';
import { guardedRun, saveStep, savedRaw, type StepContext, type StepResult } from './pipeline-steps';
import { parseProof, proofCall, proofPayload, type ProofPageRange, type ProofResult } from './proof';
import { combineMarks, scopeProof } from './proof-scope';
import { fitsBudget, PROOF_RUN } from './runs';
import type { ParsedBatch } from './transcribe';

/** 교정 한 번이 맡는 쪽 수 */
export const PROOF_CHUNK_PAGES = 8;

/** 묶음 하나의 결과 — proof 가 null 이면 그 쪽은 교정을 못 했다 */
export interface ProofChunkResult { range: ProofPageRange; proof: ProofResult | null }

/**
 * 쪽을 교정 묶음으로 나눈다(겹치지 않게, 차례대로).
 * @param pageCount - 쪽 수
 * @returns 묶음 범위
 */
export function planProofChunks(pageCount: number): ProofPageRange[] {
  const out: ProofPageRange[] = [];
  for (let first = 1; first <= pageCount; first += PROOF_CHUNK_PAGES) {
    out.push({ first, last: Math.min(pageCount, first + PROOF_CHUNK_PAGES - 1) });
  }
  return out;
}

/**
 * 묶음의 진행 저장 열쇠.
 * @param index - 묶음 차례(0부터)
 * @param range - 쪽 범위
 * @returns 'proof-1-1-8' 꼴
 */
export function proofChunkKey(index: number, range: ProofPageRange): string {
  return `proof-${index + 1}-${range.first}-${range.last}`;
}

/**
 * 묶음 결과를 합친다 — 고침·메모를 잇고, 표식은 같은 자리에 다른 값이 오면 비워 `markConflicts` 로 알리며(proof-scope),
 * 못 한 묶음의 쪽을 적는다. 묶음 결과는 미리 그 묶음이 덮는 쪽으로 걸러 둔다(scopeProof — runProof 가 한다).
 * @param chunks - 묶음 결과(차례대로)
 * @returns 합친 교정, 모든 묶음을 못 했으면 null
 */
export function combineProofs(chunks: readonly ProofChunkResult[]): ProofResult | null {
  const done = chunks.filter((c): c is { range: ProofPageRange; proof: ProofResult } => c.proof !== null);
  if (done.length === 0) return null;
  const { marks, conflicts } = combineMarks(done.map((c) => c.proof.marks));
  const missingPages = chunks.filter((c) => c.proof === null)
    .flatMap((c) => Array.from({ length: c.range.last - c.range.first + 1 }, (_, i) => c.range.first + i));
  return {
    edits: done.flatMap((c) => c.proof.edits),
    marks,
    notes: done.flatMap((c) => c.proof.notes).slice(0, 20),
    missingPages,
    ...(conflicts.length > 0 ? { markConflicts: conflicts } : {}),
  };
}

/**
 * 교정용 사진(장마다 예산 · 긴 변 상한) — 예산은 이번 호출에 실을 장 수로 나눈다.
 * @param pages - 이 묶음의 쪽
 * @returns data URL 목록, 하나라도 못 맞추면 null
 */
export async function proofImages(pages: readonly JobPage[]): Promise<string[] | null> {
  const budget = proofPageBudget(pages.length);
  const urls = await Promise.all(pages.map((p) => fitDataUrl(p.jpeg, budget, PROOF_MAX_SIDE)));
  return urls.every((u): u is string => u !== null) ? urls : null;
}

/**
 * 교정에 보내는 전사의 지문 — 묶음 범위의 실을 값(proofPayload)을 그대로 줄인 것(53비트, 보안용 아님).
 * @param merged - 바탕
 * @param range - 쪽 범위
 * @returns 지문 글자
 */
export function proofBaseKey(merged: Pick<MergeResult, 'passages' | 'problems'>, range: ProofPageRange): string {
  const text = JSON.stringify(proofPayload(merged, range));
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${text.length}-${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}`;
}

/** 저장한 묶음 결과 — 지금 바탕과 같은 전사에 대해 받은 것만 */
function savedChunk(ctx: StepContext, key: string, base: string): { raw: string | null } | null {
  const v = ctx.batches[key];
  if (typeof v !== 'object' || v === null || (v as Record<string, unknown>).base !== base) return null;
  return savedRaw(ctx.batches, key);
}

async function chunkFailed(ctx: StepContext, key: string, base: string): Promise<StepResult<ProofResult | null>> {
  const stored = await saveStep(ctx, key, { failed: true, base });
  return stored.ok ? { ok: true, value: null } : stored;
}

async function proofChunk(
  ctx: StepContext, merged: Pick<MergeResult, 'passages' | 'problems'>, range: ProofPageRange, key: string,
): Promise<StepResult<ProofResult | null>> {
  const base = proofBaseKey(merged, range);
  const saved = savedChunk(ctx, key, base);
  if (saved) return { ok: true, value: saved.raw === null ? null : scoped(parseProof(saved.raw), merged, range) };
  if (ctx.recordFailed || !fitsBudget(PROOF_RUN, ctx.deadlineMs - ctx.now())) return { ok: false, stop: 'yield' };
  const images = await proofImages(ctx.pages.slice(range.first - 1, range.last));
  if (!images) return chunkFailed(ctx, key, base);
  const res = await guardedRun(ctx, PROOF_RUN, proofCall(merged, images, range));
  if (!res.ok) return res.stop === 'read_failed' ? chunkFailed(ctx, key, base) : { ok: false, stop: res.stop };
  const proof = parseProof(res.text);
  if (!proof) return chunkFailed(ctx, key, base);
  const stored = await saveStep(ctx, key, { raw: res.text, base });
  return stored.ok ? { ok: true, value: scoped(proof, merged, range) } : stored;
}

/** 묶음 결과를 그 묶음이 덮는 쪽으로 거른다(저장은 날 응답 그대로 — 거르기 규칙이 바뀌어도 다시 거른다) */
function scoped(proof: ProofResult | null, merged: Pick<MergeResult, 'passages' | 'problems'>, range: ProofPageRange): ProofResult | null {
  return proof ? scopeProof(proof, merged, range) : null;
}

/**
 * 클로드 교정 — 묶음마다 차례로, 초안과 같은 바탕(photoBase)을 보낸다.
 * @param ctx - 단계 맥락
 * @param batches - 읽은 묶음
 * @returns 합친 교정(모두 못 했으면 null) 또는 멈춤
 */
export async function runProof(ctx: StepContext, batches: readonly ParsedBatch[]): Promise<StepResult<ProofResult | null>> {
  const { merged } = photoBase(batches);
  const chunks: ProofChunkResult[] = [];
  for (const [i, range] of planProofChunks(ctx.pages.length).entries()) {
    const res = await proofChunk(ctx, merged, range, proofChunkKey(i, range));
    if (!res.ok) return res;
    chunks.push({ range, proof: res.value });
  }
  return { ok: true, value: combineProofs(chunks) };
}
