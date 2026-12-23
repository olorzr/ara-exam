/**
 * 작업의 쪽 사진 읽기 — 서버 전용(service_role).
 *
 * 사진은 관리자센터가 받은 비공개 버킷 `exam-paper-uploads/{upload_id}/{n}.jpg`(mig665/669)에 있다. 작업에 적힌
 * upload_id 를 그대로 믿지 않고, `public.exam_paper_uploads` 행이 **이 작업의 분석에 묶여 있을 때만** 읽는다
 * (analysis_id 가 같아야 한다). 묶임이 아니거나 파일이 빠졌으면 read_failed.
 */
import type { ExamSchemaClient } from '@/lib/supabase';
import { MAX_PAGE_CHARS, fitDataUrl, orientPage, type OrientedPage } from './image-fit';
import type { AutoIngestJob } from './types';

/** 사진 버킷(관리자센터 EXAM_PAPER_BUCKET 과 같다) */
export const PHOTO_BUCKET = 'exam-paper-uploads';
/** 한 번에 내려받는 장 수 */
const DOWNLOAD_CONCURRENCY = 6;
/** 올리기 상한(관리자센터와 같다) */
const MAX_UPLOAD_PAGES = 30;

/** 올리기 행에서 쓰는 칸 — ingestJobId 는 mig669 bind 가 적는 작업 id, createdBy 는 올린 직원 */
export interface UploadRow { analysisId: string | null; pageCount: number; ingestJobId: string | null; createdBy: string | null }

/** 사진 저장소(테스트에서 바꿔 끼운다) */
export interface PhotoStore {
  readUpload(uploadId: string): Promise<UploadRow | null>;
  download(path: string): Promise<Buffer | null>;
}

/** 쪽 하나 — 원본(돌린 JPEG)과 전사용 data URL */
export interface JobPage extends OrientedPage {
  n: number;
  transcribeUrl: string;
}

/** 쪽 읽기 결과 */
export type LoadPagesResult = { ok: true; pages: JobPage[] } | { ok: false; reason: 'read_failed' };

/**
 * 쪽 사진 경로.
 * @param uploadId - 올리기 id
 * @param n - 쪽 번호(1부터)
 * @returns 버킷 안 경로
 */
export function uploadPagePath(uploadId: string, n: number): string {
  return `${uploadId}/${n}.jpg`;
}

/**
 * service_role 클라이언트로 만든 저장소.
 * @param admin - supabaseAdmin(exam 스키마) — 올리기 표는 public 스키마라 schema('public') 로 읽는다
 * @param bucket - 사진 버킷(기본 exam-paper-uploads)
 * @returns 저장소
 */
export function supabasePhotoStore(admin: ExamSchemaClient, bucket = PHOTO_BUCKET): PhotoStore {
  return {
    async readUpload(uploadId) {
      const { data, error } = await admin.schema('public').from('exam_paper_uploads')
        .select('analysis_id, page_count, ingest_job_id, created_by').eq('id', uploadId).maybeSingle();
      if (error || !data) return null;
      const row = data as { analysis_id: unknown; page_count: unknown; ingest_job_id: unknown; created_by: unknown };
      if (typeof row.page_count !== 'number') return null;
      const text = (v: unknown): string | null => (typeof v === 'string' ? v : null);
      return { analysisId: text(row.analysis_id), pageCount: row.page_count, ingestJobId: text(row.ingest_job_id), createdBy: text(row.created_by) };
    },
    async download(path) {
      const { data, error } = await admin.storage.from(bucket).download(path);
      if (error || !data) return null;
      return Buffer.from(await data.arrayBuffer());
    },
  };
}

/**
 * 바이트가 JPEG 인가(머리 FF D8 FF).
 * @param bytes - 파일 바이트
 * @returns JPEG 면 true
 */
export function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

/**
 * 여러 장을 동시에 몇 장씩 내려받는다.
 * @param paths - 경로 목록
 * @param download - 내려받기
 * @returns 차례대로의 바이트(하나라도 없으면 null)
 */
export async function downloadAll(paths: string[], download: (path: string) => Promise<Buffer | null>): Promise<Buffer[] | null> {
  const out: Array<Buffer | null> = new Array(paths.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < paths.length) {
      const i = next;
      next += 1;
      out[i] = await download(paths[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(DOWNLOAD_CONCURRENCY, paths.length) }, worker));
  return out.every((b): b is Buffer => b !== null) ? out : null;
}

/**
 * 내려받은 바이트들을 쪽으로 만든다(방향 바로잡기 + 전사용 축소).
 * @param buffers - 1쪽부터 차례대로
 * @returns 쪽 목록, JPEG 가 아니거나 줄일 수 없으면 null
 */
export async function pagesFromBuffers(buffers: Buffer[]): Promise<JobPage[] | null> {
  const pages: JobPage[] = [];
  for (const [i, bytes] of buffers.entries()) {
    if (!isJpeg(bytes)) return null;
    const oriented = await orientPage(bytes);
    const transcribeUrl = await fitDataUrl(oriented.jpeg, MAX_PAGE_CHARS);
    if (!transcribeUrl) return null;
    pages.push({ ...oriented, n: i + 1, transcribeUrl });
  }
  return pages;
}

/**
 * 올리기 행이 **이 작업에** 묶였는가 — 분석·작업 id(bind 가 적은 ingest_job_id)·올린 사람(= 작업 주인) 셋 다 같을 때만
 * (코덱스 22R: 남의 묶음 id 로 건너뜀이 된 작업이 분석만 맞춰 남의 사진을 내보낼 수 있었다).
 * @param upload - 올리기 행
 * @param job - 작업
 * @returns 묶였으면 true
 */
export function uploadBoundToJob(upload: UploadRow, job: Pick<AutoIngestJob, 'id' | 'analysisId' | 'ownerId'>): boolean {
  return job.analysisId !== null && upload.analysisId === job.analysisId
    && upload.ingestJobId === job.id && upload.createdBy === job.ownerId;
}

/**
 * 작업의 쪽 사진을 읽는다 — 올리기가 이 작업에 묶여 있을 때만(`uploadBoundToJob`).
 * @param job - 집은 작업
 * @param store - 사진 저장소
 * @returns 쪽 목록 또는 read_failed
 */
export async function loadJobPages(
  job: Pick<AutoIngestJob, 'id' | 'uploadId' | 'analysisId' | 'ownerId'>, store: PhotoStore,
): Promise<LoadPagesResult> {
  const fail = { ok: false, reason: 'read_failed' } as const;
  if (!job.uploadId || !job.analysisId) return fail;
  const upload = await store.readUpload(job.uploadId);
  if (!upload || !uploadBoundToJob(upload, job)) return fail;
  if (!Number.isInteger(upload.pageCount) || upload.pageCount < 1 || upload.pageCount > MAX_UPLOAD_PAGES) return fail;
  const paths = Array.from({ length: upload.pageCount }, (_, i) => uploadPagePath(job.uploadId as string, i + 1));
  const buffers = await downloadAll(paths, (path) => store.download(path));
  if (!buffers) return fail;
  const pages = await pagesFromBuffers(buffers);
  return pages ? { ok: true, pages } : fail;
}
