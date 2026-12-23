'use client';

import { useMemo } from 'react';
import { useAuthedImages } from '@/hooks/useAuthedImages';
import { pagePreviewUrl } from '@/lib/auto-ingest/review-view';
import type { DraftPage } from '@/lib/auto-ingest/types';

interface ReviewPagePhotosProps {
  jobId: string;
  pages: readonly DraftPage[];
}

/**
 * 왼쪽 — 시험지 쪽 사진(학생 이름 칸은 서버가 가려서 준다). 쪽마다 차례대로, 세 장씩 받는다.
 * @param props - 작업 id·쪽 목록
 * @returns 사진 목록
 */
export default function ReviewPagePhotos({ jobId, pages }: ReviewPagePhotosProps) {
  const requests = useMemo(
    () => pages.map((p) => ({ key: String(p.n), url: pagePreviewUrl(jobId, p.n) })),
    [jobId, pages],
  );
  const images = useAuthedImages(requests);

  return (
    <section aria-labelledby="review-pages-heading" className="space-y-3">
      <h2 id="review-pages-heading" className="text-sm font-bold">시험지 사진 ({pages.length}쪽)</h2>
      <p className="text-xs text-gray-500">학생 이름 칸은 가려서 보여요.</p>
      <ol className="space-y-4">
        {pages.map((p) => {
          const url = images.urls.get(String(p.n));
          const failed = images.failed.has(String(p.n));
          return (
            <li key={p.n}>
              <figure className="space-y-1">
                {url ? (
                  // blob 주소라 next/image 로 다룰 수 없다
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={url} alt={`시험지 ${p.n}쪽 사진`} className="w-full rounded border border-gray-200" />
                ) : (
                  <div
                    className="flex items-center justify-center rounded border border-dashed border-gray-300 bg-gray-50 text-xs text-gray-500"
                    style={{ aspectRatio: `${p.width} / ${p.height}` }}
                  >
                    {failed ? '사진을 불러오지 못했어요' : '사진을 불러오는 중…'}
                  </div>
                )}
                <figcaption className="text-xs text-gray-500">{p.n}쪽</figcaption>
              </figure>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
