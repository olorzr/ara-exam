'use client';

import { useMemo } from 'react';
import { useAuthedImages } from '@/hooks/useAuthedImages';
import type { DraftEdit } from '@/lib/auto-ingest/draft-edits';
import { figureRequests, reviewSections } from '@/lib/auto-ingest/review-render';
import type { AutoIngestDraft } from '@/lib/auto-ingest/types';
import ItemWarnings from './ItemWarnings';
import ReviewPassageCard from './ReviewPassageCard';
import ReviewProblemCard from './ReviewProblemCard';

interface ReviewDraftPanelProps {
  jobId: string;
  draft: AutoIngestDraft;
  onEdit: (edit: DraftEdit) => boolean;
  disabled: boolean;
}

/**
 * 오른쪽 — 확인할 곳 전체 목록 + 시험지 차례대로 지문·문항 카드.
 * 그림은 쪽 사진에서 잘라 받는다(저장 전이라 은행 저장소에는 아직 없다).
 * @param props - 작업 id·초안(미리 보기)·고치기·잠금
 * @returns 초안 구역
 */
export default function ReviewDraftPanel({ jobId, draft, onEdit, disabled }: ReviewDraftPanelProps) {
  // 그림 자리는 고치기로 바뀌지 않는다 — 초안 판이 바뀌어도 같은 목록이면 다시 받지 않는다
  const requests = useMemo(() => figureRequests(jobId, draft), [jobId, draft]);
  const figures = useAuthedImages(requests);
  const sections = useMemo(() => reviewSections(draft), [draft]);
  const general = draft.warnings.filter((w) => !w.target?.id);

  return (
    <section aria-labelledby="review-draft-heading" className="space-y-4">
      <h2 id="review-draft-heading" className="text-sm font-bold">
        초안 — 지문 {draft.passages.length}개 · 문항 {draft.problems.length}개
      </h2>
      {draft.warnings.length > 0 && (
        <details className="rounded-md border border-gray-200 bg-white p-3" open={general.length > 0}>
          <summary className="cursor-pointer text-sm font-medium">확인할 곳 {draft.warnings.length}개 모두 보기</summary>
          <div className="mt-2"><ItemWarnings warnings={draft.warnings} showTarget /></div>
        </details>
      )}
      {figures.failed.size > 0 && (
        <p className="text-xs text-amber-800">[확인] 그림 {figures.failed.size}개를 불러오지 못했어요. 새로 고쳐 다시 봐 주세요.</p>
      )}
      {sections.map((s, i) => (
        <div key={s.passage?.id ?? `loose-${i}`} className="space-y-3">
          {s.passage && (
            <ReviewPassageCard
              passage={s.passage} warnings={draft.warnings} figureUrls={figures.urls} onEdit={onEdit} disabled={disabled}
            />
          )}
          <div className={s.passage ? 'space-y-3 border-l-2 border-gray-200 pl-3' : 'space-y-3'}>
            {s.problems.map((q) => (
              <ReviewProblemCard
                key={q.id} problem={q} warnings={draft.warnings} figureUrls={figures.urls} onEdit={onEdit} disabled={disabled}
              />
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
