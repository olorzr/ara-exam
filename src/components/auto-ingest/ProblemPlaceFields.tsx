'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { OptionSelect } from '@/components/ui/option-select';
import { useReviewField } from '@/hooks/useReviewField';
import { textOf } from '@/lib/auto-ingest/body-text';
import type { DraftEdit } from '@/lib/auto-ingest/draft-edits';
import { passageNth } from '@/lib/auto-ingest/review-render';
import { problemSlotLabel } from '@/lib/auto-ingest/problem-slot';
import { parseNumberInput } from '@/lib/auto-ingest/review-edits';
import type { DraftPassage, DraftProblem } from '@/lib/auto-ingest/types';

interface ProblemPlaceFieldsProps {
  problem: DraftProblem;
  passages: readonly DraftPassage[];
  onEdit: (edit: DraftEdit) => boolean;
  disabled: boolean;
}

const nthNote = (passages: readonly DraftPassage[], p: DraftPassage): string => {
  const nth = passageNth(passages, p);
  return nth === null ? '' : ` · ${nth}번째 지문`;
};

/** '지문 없음' 의 선택 값 — 빈 글이면 Select 가 '안 고름' 으로 본다 */
const NO_PASSAGE = '__none__';

function NumberField({ problem, onEdit, disabled }: Omit<ProblemPlaceFieldsProps, 'passages'>) {
  const id = `number-${problem.id}`;
  const field = useReviewField(id, String(problem.number), (v) => {
    const number = parseNumberInput(v);
    return number !== null && onEdit({ op: 'number', problemId: problem.id, number });
  });
  const readAnswer = problem.answer !== null && problem.answerSource !== '선생님 입력';
  const notes = [field.invalid ? `${id}-error` : '', readAnswer ? `${id}-note` : ''].filter(Boolean).join(' ');
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>번호</Label>
      <Input
        id={id} inputMode="numeric" value={field.value} onChange={field.onChange} onBlur={field.onBlur}
        onKeyDown={field.onKeyDown} disabled={disabled} className="w-16"
        aria-invalid={field.invalid || undefined} aria-describedby={notes || undefined}
      />
      {field.invalid && <p id={`${id}-error`} className="text-xs text-red-700">1~999 사이 숫자로 적어 주세요.</p>}
      {readAnswer && <p id={`${id}-note`} className="text-xs text-gray-500">번호를 고치면 읽어 둔 정답은 비워져요.</p>}
    </div>
  );
}

/**
 * 문항의 자리 — 번호·딸린 지문 고치기와 문항 빼기.
 * @param props - 문항·지문 목록·고치기·잠금
 * @returns 칸 묶음
 */
export default function ProblemPlaceFields({ problem, passages, onEdit, disabled }: ProblemPlaceFieldsProps) {
  const label = problemSlotLabel(problem.type, problem.number, problem.essaySection);
  const passageId = `passage-of-${problem.id}`;
  const options = [
    { value: NO_PASSAGE, label: '지문 없음' },
    ...passages.map((p) => ({ value: p.key, label: `지문 ${p.label || `'${[...textOf(p.html)].slice(0, 12).join('')}…'`} (${p.pageNo}쪽${nthNote(passages, p)})` })),
  ];
  const [refused, setRefused] = useState(false);
  const remove = () => {
    if (window.confirm(`${label} 문항을 초안에서 뺄까요? 저장하기 전이면 [고친 것 되돌리기] 로 되살릴 수 있어요.`)) {
      setRefused(!onEdit({ op: 'remove', id: problem.id }));
    }
  };
  return (
    <fieldset className="flex flex-wrap items-end gap-4 rounded-md border border-gray-200 bg-gray-50 p-3">
      <legend className="sr-only">{label} 번호·딸린 지문</legend>
      <NumberField problem={problem} onEdit={onEdit} disabled={disabled} />
      <div className="space-y-1">
        <Label htmlFor={passageId}>딸린 지문</Label>
        <OptionSelect
          id={passageId} value={problem.passageKey ?? NO_PASSAGE} options={options} disabled={disabled} className="w-48"
          onChange={(v) => onEdit({ op: 'passage', problemId: problem.id, passageKey: v === NO_PASSAGE ? null : v })}
        />
      </div>
      {problem.type !== '서술형' && (
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input
            type="checkbox" checked={problem.essaySection === true} disabled={disabled}
            onChange={(e) => onEdit({ op: 'section', problemId: problem.id, essay: e.target.checked })}
          />
          서답형 구역(번호를 따로 세요)
        </label>
      )}
      <Button type="button" size="sm" variant="ghost" disabled={disabled} aria-label={`${label} 문항 빼기`} onClick={remove}>
        문항 빼기
      </Button>
      {refused && <p role="alert" className="w-full text-xs text-red-700">이 문항은 뺄 수 없어요. 초안에는 문항이 하나는 있어야 해요 — 모두 필요 없으면 [버리기] 를 눌러 주세요.</p>}
    </fieldset>
  );
}
