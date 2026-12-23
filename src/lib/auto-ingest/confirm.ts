/**
 * [확인하고 문제은행에 넣기] — 확인 임대를 잡고 `auto_ingest_commit` 한 **뒤에** 은행 버킷에 쪽 사진·그림을 올린다. 서버 전용.
 *
 * 코덱스 3R — **먼저 커밋, 그다음 올리기**(적재기 ingest-exam.js 의 커밋 → 스토리지 · STORAGE_PENDING 과 같은 생각).
 * 차례: 앞 검사(상태·판·기한·막는 경고) → 확인 임대(begin_confirm — 같은 작업·같은 시험의 다른 넣기가 돌면 busy)
 * → commit(토큰 — 아무것도 올리지 않은 채. 성공하면 작업은 '완료' + assets_pending, 올리기 묶음은 아직 쥔다)
 * → 쪽 사진·그림 올리기(post-commit-assets — 다 되면 assets_done 이 끄고 묶음을 놓는다).
 * 확인 전에는 버킷에 파일이 생기는 길이 없다 — 그래서 실패 때 지울 것도 없다.
 * commit 이 **확실히** 실패하면(거절 코드·닮은 작품명 RAISE·권한 등) 임대만 푼다(end_confirm).
 * 결과를 모르는 실패(db_error·bad_response — 연결이 끊겼을 수 있다)면 작업을 다시 읽어 '완료' 면 성공으로(올리기도 한다),
 * 아니면 commit_unknown — 임대는 6분 뒤 저절로 풀린다. 임대를 잃었으면(confirm_lost) 아무것도 하지 않는다.
 * 올리기를 못 다 했으면 넣기는 성공이고 `assetsPending: true` — 크론이 다시 올린다(화면은 '곧 채워져요').
 * 받아들인 한계: 이름 칸 가림은 모델이 찾은 칸만이라 완벽하지 않다(확인 화면이 가린 모습을 그대로 보여 준다).
 * 커밋 뒤 올리기가 끝나기 전 잠깐 은행 화면에서 그 시험의 쪽·그림이 비어 보일 수 있다(출처는 '검수중').
 */
import type { BankAssetDeps } from './bank-assets';
import { beginConfirm, endConfirm } from './confirm-lease';
import { blockingWarnings } from './draft-edits';
import { commitJob, type JobActor } from './jobs';
import { publishJobAssets } from './post-commit-assets';
import type { AutoIngestErrorCode, AutoIngestFailure, AutoIngestResult, AutoIngestRpcClient } from './rpc';
import type { ReviewErrorCode } from './review-view';
import type { AutoIngestJob, DraftErrorPart, SimilarTitleSuspect } from './types';

/** 넣기 결과 — assetsPending 이면 쪽 사진·그림이 아직 다 안 올라갔다(크론이 채운다) */
export type ConfirmOutcome =
  | { ok: true; sourceId: string; assetsPending: boolean }
  | { ok: false; code: ReviewErrorCode; part?: DraftErrorPart; suspects?: SimilarTitleSuspect[] };

/** 의존(테스트에서 바꿔 끼운다) */
export interface ConfirmDeps {
  rpc: AutoIngestRpcClient;
  assets: BankAssetDeps;
  /** 작업을 다시 읽기(결과를 모를 때) */
  reread(): Promise<AutoIngestResult<AutoIngestJob | null>>;
  now(): number;
}

/** 결과를 모르는 commit 실패 */
const UNCERTAIN: ReadonlySet<AutoIngestErrorCode> = new Set(['db_error', 'bad_response']);

/**
 * 넣기 전에 거를 것 — 닫힌 까닭(사진 photo_changed 27R · 분석 삭제 analysis_gone 29R)·상태·초안·판·기한·막는 경고.
 * @param job - 작업
 * @param rev - 화면이 본 판
 * @param now - 지금(ms)
 * @returns 거절 코드, 통과면 null
 */
export function confirmPrecheck(job: AutoIngestJob, rev: number, now: number): ReviewErrorCode | null {
  if (job.cancelReason !== null) return job.cancelReason;
  if (job.status !== '확인대기' || !job.draft) return 'not_ready';
  if (rev !== job.draftRev) return 'stale_rev';
  if (job.expiresAt !== null && Date.parse(job.expiresAt) <= now) return 'expired';
  if (blockingWarnings(job.warnings).length > 0) return 'blocked';
  return null;
}

/** RPC 실패 → 넣기 결과(part·suspects 를 옮긴다) */
function refused(f: AutoIngestFailure): ConfirmOutcome {
  const out: ConfirmOutcome = { ok: false, code: f.code };
  if (f.part) out.part = f.part;
  if (f.suspects) out.suspects = f.suspects;
  return out;
}

/** 커밋된 작업의 쪽 사진·그림을 올린다(commit 이 확인 임대 토큰을 올리기 토큰으로 옮겨 둔다) — 결과 모양으로 */
async function published(job: AutoIngestJob, sourceId: string, token: string, deps: ConfirmDeps): Promise<ConfirmOutcome> {
  const done = await publishJobAssets(job, token, { rpc: deps.rpc, assets: deps.assets });
  return { ok: true, sourceId, assetsPending: !done };
}

/** 결과를 모르는 commit — 다시 읽어 '완료' 면 성공(올리기가 남았으면 올린다) */
async function settleUncertain(job: AutoIngestJob, token: string, deps: ConfirmDeps): Promise<ConfirmOutcome> {
  const again = await deps.reread();
  if (!again.ok || again.value?.status !== '완료') return { ok: false, code: 'commit_unknown' };
  const done = again.value;
  const sourceId = done.sourceId ?? job.draft?.source.sourceId ?? '';
  return done.assetsPending ? published(done, sourceId, token, deps) : { ok: true, sourceId, assetsPending: false };
}

/**
 * 확인하고 문제은행에 넣는다.
 * @param job - 작업(주인·원장 확인은 라우트가 했다)
 * @param actor - 누른 사람
 * @param rev - 화면이 본 판
 * @param deps - RPC·저장소·다시 읽기
 * @returns 넣은 출처 id(+ 올리기가 남았는지) 또는 거절
 */
export async function confirmJob(job: AutoIngestJob, actor: JobActor, rev: number, deps: ConfirmDeps): Promise<ConfirmOutcome> {
  const pre = confirmPrecheck(job, rev, deps.now());
  if (pre !== null || !job.draft) return { ok: false, code: pre ?? 'not_ready' };
  const lease = await beginConfirm(deps.rpc, actor, rev);
  if (!lease.ok) return refused(lease);
  const committed = await commitJob(deps.rpc, actor, rev, lease.value.token);
  const token = lease.value.token;
  if (committed.ok) return published(job, committed.value, token, deps);
  if (UNCERTAIN.has(committed.code)) return settleUncertain(job, token, deps);
  if (committed.code === 'confirm_lost') return refused(committed);
  await endConfirm(deps.rpc, actor.jobId, token);
  return refused(committed);
}
