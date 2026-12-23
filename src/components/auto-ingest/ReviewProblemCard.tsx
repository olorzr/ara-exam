'use client';

import { memo } from 'react';
import ProblemBodyView from '@/components/problem-bank/ProblemBodyView';
import type { DraftEdit } from '@/lib/auto-ingest/draft-edits';
import { problemSlotLabel } from '@/lib/auto-ingest/problem-slot';
import { toProblemBody, warningsFor } from '@/lib/auto-ingest/review-render';
import type { AutoIngestWarning, DraftPassage, DraftProblem } from '@/lib/auto-ingest/types';
import BodyEditPanel from './BodyEditPanel';
import ItemWarnings from './ItemWarnings';
import ProblemEditFields from './ProblemEditFields';
import ProblemPlaceFields from './ProblemPlaceFields';

interface ReviewProblemCardProps {
  problem: DraftProblem;
  /** 딸린 지문 고르기에 쓰는 초안의 지문들 */
  passages: readonly DraftPassage[];
  warnings: readonly AutoIngestWarning[];
  figureUrls: Map<string, string>;
  onEdit: (edit: DraftEdit) => boolean;
  disabled: boolean;
}

/**
 * 문항 카드 — 문제 은행 읽기 전용 그리개 + 그 문항 경고 + 본문·선지 고치기 + 정답·배점·유형·번호·딸린 지문 칸.
 * @param props - 문항·경고·그림 주소·고치기
 * @returns 카드
 */
function ReviewProblemCard({ problem, passages, warnings, figureUrls, onEdit, disabled }: ReviewProblemCardProps) {
  const headingId = `problem-${problem.id}`;
  const label = problemSlotLabel(problem.type, problem.number, problem.essaySection);
  return (
    <article aria-labelledby={headingId} className="space-y-3 rounded-lg border border-gray-200 bg-white p-4">
      <header className="flex flex-wrap items-baseline gap-2">
        <h3 id={headingId} className="text-base font-bold">{label}</h3>
        <span className="text-xs text-gray-500">{problem.pageNo}쪽 · {problem.type}</span>
      </header>
      <ItemWarnings warnings={warningsFor(warnings, problem.id)} />
      <ProblemBodyView problem={toProblemBody(problem)} imageUrls={figureUrls} />
      <BodyEditPanel
        id={problem.id} label={label} html={problem.html} choices={problem.choices} disabled={disabled}
        onHtml={(html) => onEdit({ op: 'html', id: problem.id, html })}
        onChoices={(choices) => onEdit({ op: 'choices', problemId: problem.id, choices })}
      />
      <ProblemEditFields problem={problem} onEdit={onEdit} disabled={disabled} />
      <ProblemPlaceFields problem={problem} passages={passages} onEdit={onEdit} disabled={disabled} />
    </article>
  );
}

export default memo(ReviewProblemCard);
