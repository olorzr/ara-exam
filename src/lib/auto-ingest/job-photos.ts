/**
 * 확인 단계의 쪽 사진 읽기 — 서버 전용(sharp). 확인 화면의 쪽·그림 미리보기와 은행 올리기(bank-assets)가 쓴다.
 *
 * `photos.loadJobPages` 와 같은 묶임 검사(올리기 행이 **이 작업의 분석에 묶여 있을 때만**)를 한 번 하고(`openJobPhotos` —
 * 초안 만들기·확인 화면), 넣은 뒤 은행 올리기만 묶임 대신 작업의 upload_id 로 연다(`openCommittedPhotos` — 코덱스 4R),
 * 쪽은 필요한 것만 하나씩 내려받는다 — loadJobPages 는 30쪽을 다 받아 전사용 축소까지 만들어 쪽 하나 보기엔 무겁다.
 * 이름 칸은 파이프라인이 `job.batches.names = { boxes }`(쪽 비율 0~1)로 남긴다.
 */
import sharp from 'sharp';
import { orientPage, type OrientedPage } from './image-fit';
import { parseNameBox, type NameBox } from './photo-marks';
import { isJpeg, uploadBoundToJob, uploadPagePath, type PhotoStore } from './photos';
import { isRecord, numIn } from './json-guards';
import { DRAFT_LIMITS, type AutoIngestJob, type DraftFigure } from './types';
import { FIGURE_QUERY_KEYS as FIGURE_KEYS } from './review-view';

/** 올리기 상한(관리자센터와 같다) */
const MAX_UPLOAD_PAGES = 30;
/** 화면 미리보기 한 변 상한 */
export const VIEW_MAX_SIDE = 2000;
/** 은행에 올리는 쪽 사진 한 변 상한 */
export const BANK_PAGE_MAX_SIDE = 2400;
/** 줄인 사진 화질 */
const VIEW_QUALITY = 82;

/**
 * 작업에 남은 이름 칸(쪽 비율 0~1) — 모양이 틀린 칸은 버린다.
 * @param job - 작업(batches)
 * @returns 이름 칸 목록
 */
export function jobNameBoxes(job: Pick<AutoIngestJob, 'batches'>): NameBox[] {
  const names = job.batches.names;
  if (!isRecord(names) || !Array.isArray(names.boxes)) return [];
  const pages = Array.from({ length: MAX_UPLOAD_PAGES }, (_, i) => i + 1);
  return names.boxes.map((b) => parseNameBox(b, pages)).filter((b): b is NameBox => b !== null);
}

/** 열어 둔 사진 묶음 */
export interface JobPhotos {
  pageCount: number;
  /** 쪽 하나(방향을 바로잡은 원본 크기) — 없거나 JPEG 가 아니면 null */
  page(n: number): Promise<OrientedPage | null>;
}

/**
 * 작업의 사진 묶음을 연다 — 확인 화면이 사진을 보이는 '확인대기' 작업이고, 올리기가 이 작업에 묶여 있을 때만
 * (`uploadBoundToJob` — 분석·ingest_job_id·올린 사람). 건너뜀·닫힌 작업은 묶음 id 가 남아 있어도 열지 않는다(코덱스 22R).
 * @param job - 작업
 * @param store - 사진 저장소
 * @returns 묶음, 확인대기가 아니거나 묶이지 않았거나 쪽 수가 이상하면 null
 */
export async function openJobPhotos(
  job: Pick<AutoIngestJob, 'id' | 'uploadId' | 'analysisId' | 'ownerId' | 'status'>, store: PhotoStore,
): Promise<JobPhotos | null> {
  const { uploadId, analysisId } = job;
  if (job.status !== '확인대기' || !uploadId || !analysisId) return null;
  const upload = await store.readUpload(uploadId);
  if (!upload || !uploadBoundToJob(upload, job)) return null;
  return photosOf(uploadId, upload.pageCount, store);
}

/**
 * 넣은(assets_pending) 작업의 사진 묶음을 연다 — 분석 묶임이 아니라 작업의 upload_id 로(코덱스 4R).
 * 넣은 뒤엔 분석을 지우거나 다른 사진으로 다시 묶어도 이 사진은 남아 있다(commit 이 관리자센터 정리를 7일 미룬다 —
 * assets_done 이 되돌린다). 사진 행이 없으면 null — 올리기는 실패로 남고 다섯 번 뒤 'stuck' 으로 원장에게 보인다.
 * @param job - 넣은 작업
 * @param store - 사진 저장소
 * @returns 묶음, 사진 행이 없거나 쪽 수가 이상하면 null
 */
export async function openCommittedPhotos(job: Pick<AutoIngestJob, 'uploadId'>, store: PhotoStore): Promise<JobPhotos | null> {
  const { uploadId } = job;
  if (!uploadId) return null;
  const upload = await store.readUpload(uploadId);
  return upload ? photosOf(uploadId, upload.pageCount, store) : null;
}

/** 쪽 수를 확인하고 쪽을 하나씩 내려받는 묶음 */
function photosOf(uploadId: string, pageCount: number, store: PhotoStore): JobPhotos | null {
  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > MAX_UPLOAD_PAGES) return null;
  return {
    pageCount,
    async page(n) {
      if (!Number.isInteger(n) || n < 1 || n > pageCount) return null;
      const bytes = await store.download(uploadPagePath(uploadId, n));
      if (!bytes || !isJpeg(bytes)) return null;
      return orientPage(bytes);
    },
  };
}

/**
 * 한 변 상한에 맞춰 줄인 JPEG(작으면 그대로 다시 쓴다).
 * @param jpeg - JPEG
 * @param maxSide - 한 변 상한(px)
 * @returns 줄인 JPEG
 */
export async function fitJpeg(jpeg: Buffer, maxSide: number): Promise<Buffer> {
  return sharp(jpeg)
    .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: VIEW_QUALITY, mozjpeg: true })
    .toBuffer();
}


/**
 * 그림 미리보기 주소의 쿼리(page·x·y·w·h)를 읽는다 — 초안 그림 규칙(draft-schema figuresOk)과 같은 범위.
 * @param params - 주소 쿼리
 * @param pageCount - 쪽 수
 * @returns 그림 자리, 틀리면 null
 */
export function parseFigureQuery(params: URLSearchParams, pageCount: number): DraftFigure | null {
  const raw = FIGURE_KEYS.map((k) => params.get(k));
  if (raw.some((v) => v === null || v.trim() === '')) return null;
  const [page, x, y, w, h] = raw.map(Number);
  const min = DRAFT_LIMITS.figureMin;
  if (!numIn(page, 1, pageCount, true) || !numIn(x, 0, 1, false) || !numIn(y, 0, 1, false)
    || !numIn(w, min, 1, false) || !numIn(h, min, 1, false)) return null;
  return { page, x, y, w, h };
}
