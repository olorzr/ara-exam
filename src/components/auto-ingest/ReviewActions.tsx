'use client';

import { Button } from '@/components/ui/button';
import type { AutoIngestReview } from '@/hooks/useAutoIngestReview';
import { MAX_DRAFT_EDITS } from '@/lib/auto-ingest/draft-edits';
import { EDITS_SAVE_HINT, reviewSpotCount } from '@/lib/auto-ingest/review-edits';
import { reviewErrorMessage } from '@/lib/auto-ingest/review-view';
import type { SimilarTitleSuspect } from '@/lib/auto-ingest/types';

interface ReviewActionsProps {
  review: AutoIngestReview;
  /** 넣기를 잠그는 까닭(비면 누를 수 있다) */
  blockReasons: readonly string[];
}

/** 다시 불러와야 풀리는 실패 */
const RELOAD_CODES = new Set([
  'stale_rev', 'not_ready', 'expired', 'analysis_gone', 'photo_changed', 'blocked', 'bad_draft', 'already_in_bank', 'commit_unknown', 'confirm_lost',
]);

function SuspectList({ suspects }: { suspects: readonly SimilarTitleSuspect[] }) {
  if (suspects.length === 0) return null;
  return (
    <ul className="mt-1 list-disc space-y-0.5 pl-5">
      {suspects.map((s, i) => (
        <li key={`${s.title}-${i}`}>
          &lsquo;{s.title}&rsquo; ↔ 이미 있는 &lsquo;{s.similar}&rsquo;{s.author && ` (${s.author})`} — {s.reason}
        </li>
      ))}
    </ul>
  );
}

function NoticeBox({ review }: { review: AutoIngestReview }) {
  const { notice } = review;
  return (
    <div role="status" aria-live="polite">
      {notice && (
        <div className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800">
          <p><strong>[안 됨]</strong> {reviewErrorMessage(notice.code)}</p>
          {notice.code === 'similar_title' && (
            <p className="mt-1">이미 있는 작품명과 닮았어요. 같은 작품이면 위 작품명 칸을 그 이름으로 고쳐 저장해 주세요.</p>
          )}
          <SuspectList suspects={notice.suspects} />
          {RELOAD_CODES.has(notice.code) && (
            <Button type="button" variant="outline" size="sm" className="mt-2" onClick={review.reload}>
              다시 불러오기
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * 오른쪽 아래 — 고친 것 저장 · 확인하고 넣기 · 버리기. 넣기가 잠긴 까닭은 글로 늘 보인다.
 * @param props - 확인 화면 상태·잠금 까닭
 * @returns 동작 구역
 */
export default function ReviewActions({ review, blockReasons }: ReviewActionsProps) {
  const { edits, busy } = review;
  const working = busy !== null;
  const spots = reviewSpotCount(review.draft);
  const describedBy = [spots > 0 && 'confirm-review-spots', blockReasons.length > 0 && 'confirm-block-reasons'].filter(Boolean).join(' ') || undefined;
  const canConfirm = blockReasons.length === 0 && !working && review.phase !== 'loading';
  const onDiscard = () => {
    if (window.confirm('이 초안을 버릴까요? 버리면 되돌릴 수 없어요(문제은행에는 아무것도 들어가지 않아요).')) {
      void review.discard();
    }
  };

  return (
    <section aria-labelledby="review-actions-heading" className="space-y-3 rounded-lg border-2 border-ink bg-white p-4">
      <h2 id="review-actions-heading" className="text-sm font-bold">확인 마치기</h2>
      <NoticeBox review={review} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" disabled={edits.length === 0 || working} onClick={() => void review.save()}>
          {busy === 'save' ? '저장하는 중…' : `고친 것 저장${edits.length > 0 ? ` (${edits.length})` : ''}`}
        </Button>
        {edits.length > 0 && (
          <Button type="button" variant="ghost" disabled={working} onClick={review.resetEdits}>고친 것 되돌리기</Button>
        )}
      </div>
      {edits.length >= EDITS_SAVE_HINT && (
        <p role="status" className="text-sm text-amber-800">
          고친 것이 {edits.length}개예요 — 한 번에 {MAX_DRAFT_EDITS}개까지 저장할 수 있어요. 먼저 [고친 것 저장] 을 눌러 두세요.
        </p>
      )}
      <div className="space-y-2">
        {spots > 0 && (
          <p id="confirm-review-spots" className="text-sm text-amber-900">
            확인할 곳 {spots}개 — 시험지와 견줘 봤으면 넣어 주세요.
          </p>
        )}
        <Button
          type="button" disabled={!canConfirm} onClick={() => void review.confirm()}
          aria-describedby={describedBy}
        >
          {busy === 'confirm' ? '넣는 중… (사진을 올리고 있어요)' : '확인하고 문제은행에 넣기'}
        </Button>
        {blockReasons.length > 0 && (
          <div id="confirm-block-reasons" className="text-sm text-gray-700">
            <p className="font-medium">지금은 넣을 수 없어요:</p>
            <ul className="list-disc pl-5">
              {blockReasons.map((r, i) => <li key={`${r}-${i}`}>{r}</li>)}
            </ul>
          </div>
        )}
      </div>
      <div className="border-t border-gray-200 pt-3">
        <Button type="button" variant="destructive" disabled={working} onClick={onDiscard}>
          {busy === 'discard' ? '버리는 중…' : '버리기'}
        </Button>
      </div>
    </section>
  );
}
