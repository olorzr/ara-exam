'use client';

import { useMemo, useRef } from 'react';
import { useAuthedImages } from '@/hooks/useAuthedImages';
import type { DraftEdit } from '@/lib/auto-ingest/draft-edits';
import { figureRequests, passageNth, reviewSections } from '@/lib/auto-ingest/review-render';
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
  // 초안 판이 바뀌어도 그림 목록이 같으면 다시 받지 않는다(목록이 바뀌는 것은 문항·지문을 뺐을 때뿐이다)
  const requests = useMemo(() => figureRequests(jobId, draft), [jobId, draft]);
  const figures = useAuthedImages(requests);
  const sections = useMemo(() => reviewSections(draft), [draft]);
  const heading = useRef<HTMLHeadingElement>(null);
  // 뺀 카드와 함께 누른 단추가 사라지므로 초점을 제목으로 옮긴다(화면은 그 자리에 둔다)
  const edit = (e: DraftEdit) => {
    const ok = onEdit(e);
    if (ok && e.op === 'remove') heading.current?.focus({ preventScroll: true });
    return ok;
  };
  const general = draft.warnings.filter((w) => !w.target?.id);

  return (
    <section aria-labelledby="review-draft-heading" className="space-y-4">
      <h2 id="review-draft-heading" ref={heading} tabIndex={-1} className="outline-none text-sm font-bold">
        초안 — 지문 {draft.passages.length}개 · 문항 {draft.problems.length}개
      </h2>
      {draft.warnings.length > 0 && (
        <details className="rounded-md border border-gray-200 bg-white p-3" open={general.length > 0}>
          <summary className="cursor-pointer text-sm font-medium">알림 {draft.warnings.length}개 모두 보기(확인할 곳과 참고)</summary>
          <div className="mt-2"><ItemWarnings warnings={draft.warnings} showTarget /></div>
        </details>
      )}
      {figures.failed.size > 0 && (
        <p className="text-xs text-amber-800">[확인] 그림 {figures.failed.size}개를 불러오지 못했어요. 새로 고쳐 다시 봐 주세요.</p>
      )}
      {/* 카드는 모두 한 목록에 둔다 — 지문마다 묶으면 딸린 지문을 바꿀 때 카드가 새로 만들어져 고치던 본문이 사라진다 */}
      {sections.flatMap((s) => [
        ...(s.passage ? [(
          <ReviewPassageCard
            key={s.passage.id} passage={s.passage} nth={passageNth(draft.passages, s.passage)} unused={s.problems.length === 0} warnings={draft.warnings} figureUrls={figures.urls}
            onEdit={edit} disabled={disabled}
          />
        )] : []),
        ...s.problems.map((q) => (
          <div key={q.id} className={s.passage ? 'border-l-2 border-gray-200 pl-3' : undefined}>
            <ReviewProblemCard
              problem={q} passages={draft.passages} warnings={draft.warnings} figureUrls={figures.urls} onEdit={edit} disabled={disabled}
            />
          </div>
        )),
      ])}
    </section>
  );
}
