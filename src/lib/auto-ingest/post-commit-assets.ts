/**
 * 넣은 뒤 쪽 사진·그림 올리기 — 서버 전용(코덱스 3R · 먼저 커밋, 그다음 올리기).
 *
 * 넣기 라우트는 커밋이 성공한 **뒤** 같은 요청 안에서 `publishJobAssets` 를 부른다. 다 올리면 `assets_done` 이
 * assets_pending 을 끄고 올리기 묶음을 놓는다. 못 다 올렸으면 그대로 두고(넣기는 성공 — 화면이 '곧 채워져요' 를 알린다)
 * 크론이 `publishPendingAssets` 로 집어 다시 올린다. 올리기는 멱등이라(같은 열쇠·같은 바이트 덮어쓰기) 겹쳐 돌아도 된다.
 * 끝내기(assets_done)는 지금 올리기 권한 토큰을 쥔 쪽만 — 라우트는 확인 임대 토큰, 크론은 집을 때 받은 토큰(코덱스 4R).
 * 사진은 분석 묶임이 아니라 작업의 upload_id 로 읽는다(분석을 지웠거나 다시 묶었어도 — commit 이 정리를 7일 미룬다).
 * 받아들인 한계: 커밋 뒤 올리기가 끝나기 전 잠깐 은행 화면에서 그 시험의 쪽·그림이 비어 보일 수 있다(출처는 '검수중').
 */
import { uploadBankAssets, type BankAssetDeps } from './bank-assets';
import { assetsDone, claimAssets } from './confirm-lease';
import type { AutoIngestRpcClient } from './rpc';
import type { AutoIngestJob } from './types';

/** 크론이 한 번에 집는 올리기 작업 수(작업마다 사진을 받아 다시 자른다) */
export const ASSETS_BATCH = 2;

/** 의존(테스트에서 바꿔 끼운다) */
export interface PublishAssetsDeps { rpc: AutoIngestRpcClient; assets: BankAssetDeps }

/** 크론 한 번의 결과 */
export interface PendingAssetsSummary { published: number; failed: number; error: string | null }

/**
 * 커밋한 작업의 쪽 사진·그림을 올리고 끝났다고 적는다. 던지지 않는다.
 * @param job - 커밋한 작업(초안이 남아 있다)
 * @param token - 올리기 권한 토큰(라우트: 확인 임대 토큰 · 크론: job.assetsToken)
 * @param deps - RPC·저장소
 * @returns 다 올리고 assets_done 까지 됐으면 true(토큰을 잃었으면 false — 다른 쪽이 이어 한다)
 */
export async function publishJobAssets(job: AutoIngestJob, token: string | null, deps: PublishAssetsDeps): Promise<boolean> {
  if (!job.draft || !token) return false;
  const uploaded = await uploadBankAssets(job, job.draft, deps.assets).catch(() => null);
  if (!uploaded?.ok) return false;
  const done = await assetsDone(deps.rpc, job.id, token).catch(() => null);
  return done?.ok === true && done.value;
}

/**
 * 올리기가 남은 작업을 집어 다시 올린다(크론 단계).
 * @param deps - RPC·저장소
 * @param limit - 집을 개수
 * @returns 올린 수·실패 수·집기 오류
 */
export async function publishPendingAssets(deps: PublishAssetsDeps, limit = ASSETS_BATCH): Promise<PendingAssetsSummary> {
  const claimed = await claimAssets(deps.rpc, limit);
  if (!claimed.ok) return { published: 0, failed: 0, error: claimed.code };
  let published = 0;
  for (const job of claimed.value) {
    if (await publishJobAssets(job, job.assetsToken, deps)) published += 1;
  }
  return { published, failed: claimed.value.length - published, error: null };
}
