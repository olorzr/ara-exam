'use client';

import { memo } from 'react';
import PassageBodyView from '@/components/problem-bank/PassageBodyView';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useReviewField } from '@/hooks/useReviewField';
import type { DraftEdit } from '@/lib/auto-ingest/draft-edits';
import { toPassageBody, warningsFor } from '@/lib/auto-ingest/review-render';
import type { AutoIngestWarning, DraftPassage, DraftWork } from '@/lib/auto-ingest/types';
import ItemWarnings from './ItemWarnings';

interface WorkFieldsProps {
  passageId: string;
  index: number;
  work: DraftWork;
  onEdit: (edit: DraftEdit) => boolean;
  disabled: boolean;
}

function WorkFields({ passageId, index, work, onEdit, disabled }: WorkFieldsProps) {
  const base = `work-${passageId}-${index}`;
  const title = useReviewField(`${base}-title`, work.title, (v) => onEdit({ op: 'work', passageId, index, title: v, author: work.author }));
  const author = useReviewField(`${base}-author`, work.author, (v) => onEdit({ op: 'work', passageId, index, title: work.title, author: v }));
  const invalid = title.invalid || author.invalid;
  return (
    <div className="flex flex-wrap items-end gap-3">
      {work.label && <span className="pb-2 text-sm font-medium">{work.label}</span>}
      <div className="space-y-1">
        <Label htmlFor={`${base}-title`}>작품명</Label>
        <Input
          id={`${base}-title`} value={title.value} onChange={title.onChange} onBlur={title.onBlur}
          onKeyDown={title.onKeyDown} disabled={disabled} className="w-56" aria-invalid={title.invalid || undefined}
          aria-describedby={invalid ? `${base}-error` : undefined}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${base}-author`}>지은이</Label>
        <Input
          id={`${base}-author`} value={author.value} onChange={author.onChange} onBlur={author.onBlur}
          onKeyDown={author.onKeyDown} disabled={disabled} className="w-36" aria-invalid={author.invalid || undefined}
          aria-describedby={invalid ? `${base}-error` : undefined}
        />
      </div>
      {invalid && <p id={`${base}-error`} className="w-full text-xs text-red-700">작품명은 비울 수 없어요(너무 길어도 안 돼요).</p>}
    </div>
  );
}

interface ReviewPassageCardProps {
  passage: DraftPassage;
  warnings: readonly AutoIngestWarning[];
  figureUrls: Map<string, string>;
  onEdit: (edit: DraftEdit) => boolean;
  disabled: boolean;
}

/**
 * 지문 카드 — 읽기 전용 지문 + 그 지문 경고 + 작품명·지은이 칸.
 * @param props - 지문·경고·그림 주소·고치기
 * @returns 카드
 */
function ReviewPassageCard({ passage, warnings, figureUrls, onEdit, disabled }: ReviewPassageCardProps) {
  const headingId = `passage-${passage.id}`;
  return (
    <section aria-labelledby={headingId} className="space-y-3 rounded-lg border border-gray-300 bg-white p-4">
      <header className="flex flex-wrap items-baseline gap-2">
        <h3 id={headingId} className="text-base font-bold">지문 {passage.label}</h3>
        <span className="text-xs text-gray-500">{passage.pageNo}쪽{passage.areaPath.length > 0 && ` · ${passage.areaPath.join(' › ')}`}</span>
      </header>
      <ItemWarnings warnings={warningsFor(warnings, passage.id)} />
      <PassageBodyView passage={toPassageBody(passage)} figureUrls={figureUrls} />
      {passage.works.length > 0 && (
        <fieldset className="space-y-2 rounded-md border border-gray-200 bg-gray-50 p-3">
          <legend className="px-1 text-sm font-medium">작품</legend>
          {passage.works.map((work, i) => (
            <WorkFields
              key={i} passageId={passage.id} index={i} work={work}
              onEdit={onEdit} disabled={disabled}
            />
          ))}
        </fieldset>
      )}
    </section>
  );
}

export default memo(ReviewPassageCard);
