'use client';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { OptionSelect } from '@/components/ui/option-select';
import { useReviewField } from '@/hooks/useReviewField';
import { canChangeType, type DraftEdit } from '@/lib/auto-ingest/draft-edits';
import { problemSlotLabel } from '@/lib/auto-ingest/problem-slot';
import { parsePointsInput } from '@/lib/auto-ingest/review-edits';
import { DRAFT_QUESTION_TYPES, type DraftProblem, type DraftQuestionType } from '@/lib/auto-ingest/types';
import AnswerSourceBadge from './AnswerSourceBadge';

interface ProblemEditFieldsProps {
  problem: DraftProblem;
  onEdit: (edit: DraftEdit) => boolean;
  disabled: boolean;
}

const isType = (v: string): v is DraftQuestionType => (DRAFT_QUESTION_TYPES as readonly string[]).includes(v);

function AnswerField({ problem, onEdit, disabled }: ProblemEditFieldsProps) {
  const id = `answer-${problem.id}`;
  const field = useReviewField(id, problem.answer ?? '', (v) => onEdit({ op: 'answer', problemId: problem.id, answer: v }));
  const hint = problem.type === '객관식' ? '번호(① 또는 1). 둘 이상이면 1,3' : '정답 글';
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor={id}>정답</Label>
        <AnswerSourceBadge source={problem.answerSource} hintId={`${id}-source`} />
      </div>
      <Input
        id={id} value={field.value} onChange={field.onChange} onBlur={field.onBlur} onKeyDown={field.onKeyDown}
        disabled={disabled} placeholder={hint} aria-invalid={field.invalid || undefined}
        aria-describedby={`${id}-source${field.invalid ? ` ${id}-error` : ''}`} className="w-48"
      />
      {field.invalid && <p id={`${id}-error`} className="text-xs text-red-700">정답 꼴이 맞지 않아요.</p>}
    </div>
  );
}

function PointsField({ problem, onEdit, disabled }: ProblemEditFieldsProps) {
  const id = `points-${problem.id}`;
  const field = useReviewField(id, problem.points === null ? '' : String(problem.points), (v) => {
    const points = parsePointsInput(v);
    return points !== undefined && onEdit({ op: 'points', problemId: problem.id, points });
  });
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>배점</Label>
      <Input
        id={id} inputMode="decimal" value={field.value} onChange={field.onChange} onBlur={field.onBlur}
        onKeyDown={field.onKeyDown} disabled={disabled} placeholder="없음" className="w-20"
        aria-invalid={field.invalid || undefined} aria-describedby={field.invalid ? `${id}-error` : undefined}
      />
      {field.invalid && <p id={`${id}-error`} className="text-xs text-red-700">0~100 사이 숫자로, 소수는 둘째 자리까지 적어 주세요.</p>}
    </div>
  );
}

function TypeField({ problem, onEdit, disabled }: ProblemEditFieldsProps) {
  const id = `type-${problem.id}`;
  const options = DRAFT_QUESTION_TYPES.filter((t) => canChangeType(problem, t));
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>유형</Label>
      <OptionSelect
        id={id} value={problem.type} options={options} disabled={disabled} className="w-28"
        onChange={(v) => {
          if (!isType(v) || v === problem.type) return;
          // 유형을 바꾸면 정답이 비워지고, 객관식에서 바꾸면 선지도 지워진다(되돌리기는 '고친 것 되돌리기'·다시 불러오기로)
          const what = problem.type === '객관식' ? '선지와 정답이 지워져요' : '정답이 비워져요';
          if (!window.confirm(`유형을 바꾸면 ${what}. 바꿀까요?`)) return;
          onEdit({ op: 'type', problemId: problem.id, type: v });
        }}
      />
    </div>
  );
}

/**
 * 문항 하나의 정답·배점·유형 칸. 정답 옆에는 근거 꼬리표.
 * 칸은 값으로 key 를 주지 않는다 — Enter 로 넘겨 값이 다듬어져도 초점이 남게(칸이 처음 값을 스스로 따라간다, useCommitField).
 * @param props - 문항·고치기·잠금
 * @returns 칸 묶음
 */
export default function ProblemEditFields(props: ProblemEditFieldsProps) {
  const { problem } = props;
  return (
    <fieldset className="flex flex-wrap items-start gap-4 rounded-md border border-gray-200 bg-gray-50 p-3">
      <legend className="sr-only">{problemSlotLabel(problem.type, problem.number, problem.essaySection)} 정답·배점·유형</legend>
      <AnswerField {...props} />
      <PointsField {...props} />
      <TypeField {...props} />
      {problem.type !== '객관식' && problem.choices.length === 0 && (
        <p className="w-full text-xs text-gray-500">객관식으로 바꾸려면 [본문 고치기] 에서 선지를 둘 이상 적어 주세요.</p>
      )}
    </fieldset>
  );
}
