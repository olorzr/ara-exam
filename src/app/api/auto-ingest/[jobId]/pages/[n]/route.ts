import type { NextRequest } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { VIEW_MAX_SIDE, fitJpeg, jobNameBoxes, openJobPhotos } from '@/lib/auto-ingest/job-photos';
import { maskNameBoxes } from '@/lib/auto-ingest/figures';
import { supabasePhotoStore } from '@/lib/auto-ingest/photos';
import { errorJson, jpegResponse, requireJobAccess } from '@/lib/auto-ingest/route-access';

/**
 * 자동 적재 확인 화면의 쪽 사진 하나 — 학생 이름 칸을 가리고 한 변 2000px 로 줄인 JPEG(`Cache-Control: private, no-store`).
 * 올린 선생님 또는 원장만. 사진은 올리기가 이 작업의 분석에 묶여 있을 때만 읽는다(넣었거나 버린 뒤엔 410).
 */

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ jobId: string; n: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { jobId, n: rawN } = await context.params;
  const access = await requireJobAccess(request, jobId);
  if (!access.ok) return access.response;
  const n = /^[1-9]\d{0,1}$/.test(rawN) ? Number(rawN) : NaN;
  if (!Number.isInteger(n)) return errorJson('bad_page');

  const photos = await openJobPhotos(access.access.job, supabasePhotoStore(supabaseAdmin));
  if (!photos) return errorJson('photos_unavailable');
  if (n > photos.pageCount) return errorJson('bad_page');
  const page = await photos.page(n);
  if (!page) return errorJson('photos_unavailable');
  const masked = await maskNameBoxes(page.jpeg, n, page, jobNameBoxes(access.access.job));
  return jpegResponse(await fitJpeg(masked, VIEW_MAX_SIDE));
}
