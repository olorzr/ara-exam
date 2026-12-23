'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useParams } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { PageTitle } from '@/components/magazine';
import ReviewActions from '@/components/auto-ingest/ReviewActions';
import ReviewDraftPanel from '@/components/auto-ingest/ReviewDraftPanel';
import ReviewOutcomeCard from '@/components/auto-ingest/ReviewOutcomeCard';
import ReviewPagePhotos from '@/components/auto-ingest/ReviewPagePhotos';
import { useAutoIngestReview, type AutoIngestReview } from '@/hooks/useAutoIngestReview';
import { ReviewFieldContext } from '@/hooks/useReviewField';
import { useWorkInProgress } from '@/hooks/useWorkInProgress';
import { confirmBlockReasons } from '@/lib/auto-ingest/review-edits';
import { assetsMessage, examLabel, noDraftMessage, reviewErrorMessage, stateLabel } from '@/lib/auto-ingest/review-view';

const BACK = <Link href="/problems/auto-ingest" className="underline underline-offset-2">사진 전사 확인 목록으로</Link>;

function ReviewBody({ jobId, review }: { jobId: string; review: AutoIngestReview }) {
  const [now] = useState(() => Date.now());
  const { job, draft } = review;
  if (!job) return null;
  const blockReasons = confirmBlockReasons({ job, draft, dirty: review.edits.length > 0, now, fields: review.fieldIssues });
  const editable = job.status === '확인대기' && review.busy === null && review.phase !== 'loading';
  if (!draft) {
    return (
      <Card><CardContent className="space-y-2 py-10 text-center text-sm">
        <p role={job.status === '확인대기' ? 'alert' : 'status'}>{noDraftMessage(job.status)}</p>
        {job.status === '확인대기' && (
          <div className="mx-auto max-w-md"><ReviewActions review={review} blockReasons={blockReasons} /></div>
        )}
      </CardContent></Card>
    );
  }
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:self-start lg:overflow-y-auto">
        <ReviewPagePhotos jobId={jobId} pages={draft.pages} />
      </div>
      <div className="space-y-4">
        <ReviewFieldContext.Provider value={review.fieldScope}>
          <ReviewDraftPanel jobId={jobId} draft={draft} onEdit={review.addEdit} disabled={!editable} />
        </ReviewFieldContext.Provider>
        <ReviewActions review={review} blockReasons={blockReasons} />
      </div>
    </div>
  );
}

/**
 * 사진 전사 초안 확인 (`/problems/auto-ingest/[jobId]`, 2026-12-23).
 *
 * 왼쪽에 시험지 쪽 사진(이름 칸 가림), 오른쪽에 초안. 본문·선지·정답·배점·유형·번호·딸린 지문·작품명을
 * 그 자리에서 고치고 잘못 든 문항은 뺄 수 있다. 고친 것은 [고친 것 저장] 으로
 * 판 번호와 함께 보낸다(다른 곳에서 먼저 고쳤으면 다시 불러오라고 알린다). 못 읽어 빈 본문·선지가 있을 때만 넣기가 잠기고 까닭이
 * 글로 보인다 — 의심스러운 곳은 막지 않고 표시한다(원장님 결정 2026-12-23).
 */
export default function AutoIngestReviewPage() {
  const params = useParams<{ jobId: string }>();
  const jobId = typeof params?.jobId === 'string' ? params.jobId : '';
  const review = useAutoIngestReview(jobId);
  const { pending, invalid } = review.fieldIssues;
  useWorkInProgress(review.edits.length > 0 || review.busy !== null || pending + invalid > 0);
  const { job } = review;

  return (
    <div className="mx-auto max-w-[1400px] space-y-4">
      <div className="border-b-2 border-ink pb-3">
        <PageTitle eyebrow="PROBLEM BANK">사진 전사 확인</PageTitle>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-gray-600">
          {job && <span className="font-medium text-ink">{examLabel(job)}</span>}
          {job && <Badge variant={job.status === '확인대기' ? 'warn' : 'muted'}>{stateLabel(job.status)}</Badge>}
          {BACK}
        </p>
        {job && assetsMessage(job.assets) && (
          <p role="status" className={job.assets === 'stuck' ? 'mt-2 text-sm font-medium text-red-700' : 'mt-2 text-sm text-amber-800'}>
            {assetsMessage(job.assets)}
          </p>
        )}
      </div>
      {review.outcome ? (
        <ReviewOutcomeCard outcome={review.outcome} />
      ) : review.phase === 'loading' && !job ? (
        <div className="flex justify-center py-12" role="status" aria-label="불러오는 중">
          <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary" />
        </div>
      ) : review.phase === 'error' && !job ? (
        <Card><CardContent className="space-y-3 py-12 text-center text-sm">
          <p role="alert">{reviewErrorMessage(review.loadError)}</p>
          <Button type="button" variant="outline" size="sm" onClick={review.reload}>다시 읽기</Button>
        </CardContent></Card>
      ) : (
        <>
          {review.phase === 'error' && (
            <p role="alert" className="text-sm text-red-700">다시 불러오지 못했어요 — {reviewErrorMessage(review.loadError)}</p>
          )}
          {review.phase === 'loading' && <p role="status" className="text-sm text-gray-600">다시 불러오는 중이에요 — 잠깐 뒤에 고칠 수 있어요.</p>}
          <ReviewBody jobId={jobId} review={review} />
        </>
      )}
    </div>
  );
}
