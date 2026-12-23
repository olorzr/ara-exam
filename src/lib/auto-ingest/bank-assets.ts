/**
 * 넣은 뒤 단계 — 은행 버킷(`exam-problem-bank`)에 쪽 사진·그림 올리기. 서버 전용(sharp).
 *
 * ⚠️ 코덱스 3R — **먼저 커밋, 그다음 올리기**(적재기 ingest-exam.js 의 커밋 → 스토리지 · STORAGE_PENDING 과 같은 생각).
 *    `auto_ingest_commit` 이 성공한 **뒤에만** 부른다 — 확인 전에는 버킷에 파일이 생기는 길이 없다(지울 것도 없다).
 *    커밋한 작업은 `assets_pending` 이 켜진 채 남고, 다 올리면 `auto_ingest_assets_done` 이 끄고 올리기 묶음을 놓는다.
 *    못 다 올리면 크론이 `auto_ingest_claim_assets` 로 집어 같은 일을 다시 한다(멱등 — 같은 열쇠에 같은 바이트를 덮어쓴다).
 * 열쇠는 sql/145 `auto_ingest_write_bank` 와 같다:
 * · 쪽: `storage-paths.sourcePagePath(sourceId, n)` = `sources/{sourceId}/pages/{n}.jpg`(n 은 1부터)
 * · 그림: `passages/{id}/figure-{n}.jpg` · `problems/{id}/figure-{n}.jpg`(n 은 figures 배열 차례 + 1)
 * 덮어쓰기(upsert)를 허용한다 — 그 열쇠는 이 작업이 커밋한 출처·지문·문항의 것이고, 다른 작업은 같은 시험을 다시 커밋할 수 없다.
 * 올리는 쪽 사진·그림은 학생 이름 칸을 먼저 가린다(`maskNameBoxes`·`cropFigure`).
 */
import type { ExamSchemaClient } from '@/lib/supabase';
import { PROBLEM_BANK_BUCKET, sourcePagePath } from '@/lib/problem-bank/storage-paths';
import { cropFigure, maskNameBoxes } from './figures';
import { BANK_PAGE_MAX_SIDE, fitJpeg, jobNameBoxes, openCommittedPhotos } from './job-photos';
import type { PhotoStore } from './photos';
import type { AutoIngestDraft, AutoIngestJob, DraftFigure } from './types';

/** 은행 저장소(테스트에서 바꿔 끼운다) */
export interface BankStore {
  /** 올린다(있으면 덮어쓴다) — 받았으면 true */
  put(path: string, bytes: Buffer): Promise<boolean>;
}

/** 올릴 파일 하나 — figure 가 null 이면 쪽 사진 */
export interface BankAsset { path: string; page: number; figure: DraftFigure | null }

/** 올리기 실패 코드 */
export type BankAssetFailure = 'photos_unavailable' | 'storage_failed';

/** 올리기 결과 */
export type UploadAssetsResult = { ok: true } | { ok: false; code: BankAssetFailure };

function figureKey(folder: 'passages' | 'problems', id: string, n: number): string {
  return `${folder}/${id}/figure-${n}.jpg`;
}

/**
 * 올릴 파일 목록(쪽 차례로 — 같은 쪽을 한 번만 읽게).
 * @param draft - 초안
 * @returns 쪽 사진 + 그림
 */
export function bankAssetPlan(draft: AutoIngestDraft): BankAsset[] {
  const out: BankAsset[] = draft.pages.map((p) => ({
    path: sourcePagePath(draft.source.sourceId, p.n), page: p.n, figure: null,
  }));
  for (const p of draft.passages) {
    p.figures.forEach((f, i) => out.push({ path: figureKey('passages', p.id, i + 1), page: f.page, figure: f }));
  }
  for (const q of draft.problems) {
    q.figures.forEach((f, i) => out.push({ path: figureKey('problems', q.id, i + 1), page: f.page, figure: f }));
  }
  return out.sort((a, b) => a.page - b.page);
}

/** 의존(테스트에서 바꿔 끼운다) */
export interface BankAssetDeps { photos: PhotoStore; bank: BankStore }

/**
 * 은행 버킷에 쪽 사진·그림을 올린다 — **커밋 뒤에만**. 몇 번을 다시 불러도 같은 결과다(같은 열쇠·같은 바이트).
 * @param job - 넣은 작업(사진 묶음 id·이름 칸) — 사진은 분석 묶임이 아니라 upload_id 로 읽는다(코덱스 4R)
 * @param draft - 커밋한 초안
 * @param deps - 사진·은행 저장소
 * @returns 다 올렸으면 ok, 아니면 실패 코드(올린 것은 그대로 둔다 — 다음 시도가 덮는다)
 */
export async function uploadBankAssets(
  job: Pick<AutoIngestJob, 'uploadId' | 'batches'>, draft: AutoIngestDraft, deps: BankAssetDeps,
): Promise<UploadAssetsResult> {
  const photos = await openCommittedPhotos(job, deps.photos);
  if (!photos || photos.pageCount !== draft.pages.length) return { ok: false, code: 'photos_unavailable' };
  const boxes = jobNameBoxes(job);
  let current: { n: number; page: Awaited<ReturnType<typeof photos.page>> } = { n: 0, page: null };
  for (const asset of bankAssetPlan(draft)) {
    if (current.n !== asset.page) current = { n: asset.page, page: await photos.page(asset.page) };
    const page = current.page;
    if (!page) return { ok: false, code: 'photos_unavailable' };
    const size = { width: page.width, height: page.height };
    const bytes = asset.figure
      ? await cropFigure(page.jpeg, size, asset.figure, boxes)
      : await fitJpeg(await maskNameBoxes(page.jpeg, asset.page, size, boxes), BANK_PAGE_MAX_SIDE);
    if (!(await deps.bank.put(asset.path, bytes))) return { ok: false, code: 'storage_failed' };
  }
  return { ok: true };
}

/**
 * service_role 클라이언트로 만든 은행 저장소.
 * @param admin - supabaseAdmin
 * @param bucket - 은행 버킷(기본 exam-problem-bank)
 * @returns 저장소
 */
export function supabaseBankStore(admin: ExamSchemaClient, bucket = PROBLEM_BANK_BUCKET): BankStore {
  const files = () => admin.storage.from(bucket);
  return {
    async put(path, bytes) {
      try {
        const { error } = await files().upload(path, bytes, { contentType: 'image/jpeg', upsert: true });
        return !error;
      } catch {
        return false;
      }
    },
  };
}
