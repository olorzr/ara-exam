'use client';

import { memo } from 'react';
import PassageBodyView from '@/components/problem-bank/PassageBodyView';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useReviewField } from '@/hooks/useReviewField';
import type { DraftEdit } from '@/lib/auto-ingest/draft-edits';
import { toPassageBody, warningsFor } from '@/lib/auto-ingest/review-render';
import { DRAFT_LIMITS, type AutoIngestWarning, type DraftPassage, type DraftWork } from '@/lib/auto-ingest/types';
import BodyEditPanel from './BodyEditPanel';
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

/** 지문 머리글 칸 — 두 읽기가 다르게 읽은 머리글을 바로잡는 자리 */
function LabelField({ passage, nth, onEdit, disabled }: Pick<ReviewPassageCardProps, 'passage' | 'nth' | 'onEdit' | 'disabled'>) {
  const id = `label-${passage.id}`;
  const field = useReviewField(id, passage.label, (v) => onEdit({ op: 'label', id: passage.id, label: v }));
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>지문 머리글{nth !== null && ` (${nth}번째)`}</Label>
      <Input
        id={id} value={field.value} onChange={field.onChange} onBlur={field.onBlur} onKeyDown={field.onKeyDown} disabled={disabled}
        className="w-full max-w-md" aria-invalid={field.invalid || undefined} aria-describedby={field.invalid ? `${id}-error` : undefined}
      />
      {field.invalid && <p id={`${id}-error`} className="text-xs text-red-700">{DRAFT_LIMITS.label}자까지 적을 수 있어요. 긴 조건은 본문에 적어 주세요.</p>}
    </div>
  );
}

interface ReviewPassageCardProps {
  passage: DraftPassage;
  /** 머리글이 없거나 겹칠 때의 순번 */
  nth: number | null;
  /** 딸린 문항이 없는가 — 그때만 지문을 뺄 수 있다 */
  unused: boolean;
  warnings: readonly AutoIngestWarning[];
  figureUrls: Map<string, string>;
  onEdit: (edit: DraftEdit) => boolean;
  disabled: boolean;
}

/**
 * 지문 카드 — 읽기 전용 지문 + 그 지문 경고 + 머리글·본문 고치기 + 작품명·지은이 칸.
 * @param props - 지문·경고·그림 주소·고치기
 * @returns 카드
 */
function ReviewPassageCard({ passage, nth, unused, warnings, figureUrls, onEdit, disabled }: ReviewPassageCardProps) {
  const headingId = `passage-${passage.id}`;
  // 이름이 겹치는 지문은 단추 이름·확인 글에도 순번을 붙인다
  const name = `지문 ${passage.label}${nth === null ? '' : ` (${nth}번째)`}`;
  const remove = () => {
    if (window.confirm(`${name} 을(를) 초안에서 뺄까요? 저장하기 전이면 [고친 것 되돌리기] 로 되살릴 수 있어요.`)) {
      onEdit({ op: 'remove', id: passage.id });
    }
  };
  return (
    <section aria-labelledby={headingId} className="space-y-3 rounded-lg border border-gray-300 bg-white p-4">
      <header className="flex flex-wrap items-baseline gap-2">
        <h3 id={headingId} className="text-base font-bold">{name}</h3>
        <span className="text-xs text-gray-500">{passage.pageNo}쪽{passage.areaPath.length > 0 && ` · ${passage.areaPath.join(' › ')}`}</span>
      </header>
      <ItemWarnings warnings={warningsFor(warnings, passage.id)} />
      <LabelField passage={passage} nth={nth} onEdit={onEdit} disabled={disabled} />
      <PassageBodyView passage={toPassageBody(passage)} figureUrls={figureUrls} />
      <div className="flex flex-wrap items-start gap-2">
        <BodyEditPanel
          id={passage.id} label={name} html={passage.html} disabled={disabled}
          onHtml={(html) => onEdit({ op: 'html', id: passage.id, html })}
        />
        {unused && (
          <Button type="button" size="sm" variant="ghost" disabled={disabled} aria-label={`${name} 빼기`} onClick={remove}>
            지문 빼기
          </Button>
        )}
      </div>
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
