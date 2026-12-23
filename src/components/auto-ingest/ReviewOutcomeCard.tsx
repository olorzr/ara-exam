import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';
import type { ReviewOutcome } from '@/hooks/useAutoIngestReview';
import { assetsMessage } from '@/lib/auto-ingest/review-view';
import { sourceEditHref } from '@/lib/problem-bank/source-set-link';

/**
 * 넣기·버리기가 끝난 뒤의 안내.
 * @param props - 결과
 * @returns 안내 카드
 */
export default function ReviewOutcomeCard({ outcome }: { outcome: ReviewOutcome }) {
  return (
    <Card>
      <CardContent className="space-y-3 py-10 text-center text-sm" role="status">
        {outcome.kind === 'confirmed' ? (
          <>
            <p className="text-base font-bold">문제은행에 넣었어요.</p>
            <p className="text-gray-600">기출 시험지에서 원본과 나란히 보며 더 고칠 수 있어요.</p>
            {outcome.assetsPending && <p className="font-medium text-amber-800">{assetsMessage('pending')}</p>}
            <Link href={sourceEditHref(outcome.sourceId)} className="font-medium text-primary underline underline-offset-2">
              넣은 시험지 열기
            </Link>
          </>
        ) : (
          <p className="text-base font-bold">초안을 버렸어요. 문제은행에는 아무것도 들어가지 않았어요.</p>
        )}
        <p>
          <Link href="/problems/auto-ingest" className="underline underline-offset-2">사진 전사 확인 목록으로</Link>
        </p>
      </CardContent>
    </Card>
  );
}
