import { NextResponse, type NextRequest } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { MAX_DRAFT_EDITS, applyDraftEdits, duplicateNumberProblem, parseDraftEdits } from '@/lib/auto-ingest/draft-edits';
import { duplicateWorkPassage, splitWorkPassage } from '@/lib/auto-ingest/draft-schema';
import { updateDraft } from '@/lib/auto-ingest/jobs';
import {
  PRIVATE_NO_STORE, errorJson, failureJson, isOrphanedLiveJob, readJsonBody, requireJobAccess,
} from '@/lib/auto-ingest/route-access';
import { toJobView } from '@/lib/auto-ingest/review-view';

/**
 * 자동 적재 초안 하나(sql/145) — 올린 선생님 또는 원장만.
 * · GET: `{ ok, job, draft }` — 임대 토큰·묶음 결과(이름 칸)는 싣지 않는다. 초안은 확인대기일 때만 싣는다(닫힌 작업
 *   — 완료·취소·만료·버림·실패 — 은 null: 학생 답안 사진에서 읽은 글을 확인이 끝난 뒤에도 내주지 않게).
 * · PATCH `{ rev, edits }`: 고친 것 목록(draft-edits)을 **지금 초안에** 적용해 `auto_ingest_update_draft` 로 넘긴다
 *   (본 판 rev 와 같을 때만 — 아니면 409 stale_rev). 초안 통째는 받지 않는다(경고를 지워 잠금을 건너뛰지 못하게).
 *   성공이면 `{ ok, rev, draft }`.
 * · 둘 다 분석이 지워진 확인 전 작업이면 410 analysis_gone(코덱스 11R — 지운 분석의 초안을 열거나 고치지 않게).
 * · PATCH 는 사진 칸이 바뀌어 닫힌 작업이면 410 photo_changed(코덱스 27R — 열어 둔 화면이 not_ready 409 대신 까닭을 받게),
 *   분석을 지워 닫힌 작업이면 410 analysis_gone(29R).
 */

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ jobId: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { jobId } = await context.params;
  const access = await requireJobAccess(request, jobId);
  if (!access.ok) return access.response;
  const { job, user } = access.access;
  if (isOrphanedLiveJob(job)) return errorJson('analysis_gone');
  const draft = job.status === '확인대기' ? job.draft : null;
  return NextResponse.json({ ok: true, job: toJobView(job, user.id), draft }, { headers: PRIVATE_NO_STORE });
}

export async function PATCH(request: NextRequest, context: Context) {
  const { jobId } = await context.params;
  const access = await requireJobAccess(request, jobId);
  if (!access.ok) return access.response;
  const { job, actor } = access.access;
  if (isOrphanedLiveJob(job)) return errorJson('analysis_gone');

  const body = await readJsonBody(request);
  const rev = body?.rev;
  if (typeof rev !== 'number' || !Number.isInteger(rev)) return errorJson('bad_body');
  if (Array.isArray(body?.edits) && body.edits.length > MAX_DRAFT_EDITS) return errorJson('too_many_edits');
  const edits = parseDraftEdits(body?.edits);
  if (!edits) return errorJson('bad_edit');
  if (job.cancelReason !== null) return errorJson(job.cancelReason);
  if (job.status !== '확인대기' || !job.draft) return errorJson('not_ready');
  if (rev !== job.draftRev) return errorJson('stale_rev');

  const applied = applyDraftEdits(job.draft, edits);
  if (!applied.ok) return errorJson('bad_edit');
  // 한 지문에 같은 작품명이 둘이면 거절 — 여기는 띄어쓰기·NFC 만 보는 미리 검사, 정본은 SQL draft_error 의 work_dupes
  // (은행 대표 표기·열쇠로 견준다, 코덱스 4R). SQL 이 거절해도 같은 422 duplicate_work 로 돌려준다
  // 작품명 하나에 여러 작품(은행이 · 로 나눔)도 같은 식으로 422 split_work(정본은 SQL work_split, 코덱스 5R)
  if (splitWorkPassage(applied.draft) !== null) return errorJson('split_work');
  if (duplicateWorkPassage(applied.draft) !== null) return errorJson('duplicate_work');
  if (duplicateNumberProblem(applied.draft) !== null) return errorJson('duplicate_number');
  const saved = await updateDraft(supabaseAdmin, actor, rev, applied.draft);
  if (saved.ok) return NextResponse.json({ ok: true, rev: saved.value, draft: applied.draft }, { headers: PRIVATE_NO_STORE });
  if (saved.code === 'bad_draft' && saved.part === 'work_split') return errorJson('split_work');
  return saved.code === 'bad_draft' && saved.part === 'work_dupes' ? errorJson('duplicate_work') : failureJson(saved);
}
