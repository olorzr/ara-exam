import type { NextRequest } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { cropFigure } from '@/lib/auto-ingest/figures';
import { jobNameBoxes, openJobPhotos, parseFigureQuery } from '@/lib/auto-ingest/job-photos';
import { supabasePhotoStore } from '@/lib/auto-ingest/photos';
import { errorJson, jpegResponse, requireJobAccess } from '@/lib/auto-ingest/route-access';

/**
 * 자동 적재 확인 화면의 그림 미리보기 — 쿼리 `page·x·y·w·h`(쪽 비율 0~1)로 잘라 낸 JPEG. 은행에 넣을 때와 같은
 * `cropFigure`(이름 칸을 먼저 가리고 사방 2% 더 물림)라 화면에서 본 그림이 그대로 들어간다. 비공개·캐시 없음.
 */

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ jobId: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { jobId } = await context.params;
  const access = await requireJobAccess(request, jobId);
  if (!access.ok) return access.response;

  const photos = await openJobPhotos(access.access.job, supabasePhotoStore(supabaseAdmin));
  if (!photos) return errorJson('photos_unavailable');
  const fig = parseFigureQuery(new URL(request.url).searchParams, photos.pageCount);
  if (!fig) return errorJson('bad_page');
  const page = await photos.page(fig.page);
  if (!page) return errorJson('photos_unavailable');
  return jpegResponse(await cropFigure(page.jpeg, page, fig, jobNameBoxes(access.access.job)));
}
