'use client';

import dynamic from 'next/dynamic';
import { useContext, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ReviewFieldContext } from '@/hooks/useReviewField';
import { cleanEditedChoices } from '@/lib/auto-ingest/body-text';
import { decodeChoiceText, encodeChoiceText } from '@/lib/auto-ingest/choice-text';
import { lostMarks } from '@/lib/auto-ingest/lost-marks';
import { trimChoiceInputs } from '@/lib/auto-ingest/review-edits';
import { DRAFT_LIMITS } from '@/lib/auto-ingest/types';
import { UNREAD_CHOICE, isUnreadBody } from '@/lib/auto-ingest/unread';

// 편집기(TipTap)는 무겁다 — 고치기를 누를 때만 받는다
const ProblemHtmlEditor = dynamic(() => import('@/components/problem-editor/ProblemHtmlEditor'), {
  ssr: false, loading: () => <p role="status" className="text-xs text-gray-500">편집기를 여는 중…</p>,
});

const CHOICE_MARKS = ['①', '②', '③', '④', '⑤'] as const;

interface BodyEditPanelProps {
  /** 지문·문항 id */
  id: string;
  /** 화면에서 부르는 이름(예: '지문 1~3', '5번') */
  label: string;
  html: string;
  /** 문항의 선지 — 지문이면 주지 않는다 */
  choices?: readonly string[];
  /** 본문을 넘긴다(받아들였으면 true) */
  onHtml: (html: string) => boolean;
  /** 선지를 넘긴다(받아들였으면 true) */
  onChoices?: (choices: string[]) => boolean;
  disabled: boolean;
}

function ChoiceInputs({ id, label, values, onChange, disabled }: {
  id: string; label: string; values: readonly string[]; onChange: (next: string[]) => void; disabled: boolean;
}) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-xs font-medium">선지 — 둘 이상 적으면 객관식이 돼요</legend>
      {CHOICE_MARKS.map((mark, i) => (
        <div key={mark} className="flex items-center gap-2">
          <span aria-hidden="true" className="w-5 text-sm">{mark}</span>
          <Input
            id={`choice-${id}-${i + 1}`} aria-label={`${label} ${i + 1}번 선지`} value={values[i] ?? ''} disabled={disabled}
            onFocus={(e) => { if (e.target.value === UNREAD_CHOICE) e.target.select(); }}
            onChange={(e) => onChange(CHOICE_MARKS.map((_, k) => (k === i ? e.target.value : values[k] ?? '')))}
          />
        </div>
      ))}
      <p className="text-xs text-gray-500">정답 선지와 다른 선지를 함께 고치면 정답 칸이 비워져요. 반영한 뒤 정답을 다시 봐 주세요.</p>
    </fieldset>
  );
}

/** 안 건드린 선지는 저장된 HTML 그대로, 고친 선지는 친 글을 HTML 로 */
function choicesToSend(saved: readonly string[], typed: readonly string[]): string[] {
  return trimChoiceInputs(typed).map((t, i) => (saved[i] !== undefined && decodeChoiceText(saved[i]) === t ? saved[i] : encodeChoiceText(t)));
}

const CHOICES_REFUSED = '선지를 반영하지 못했어요. ①부터 빈칸 없이 둘 이상 적어 주세요(다섯 개까지).';

/** 넘기기 전에 선지만 먼저 본다 — 초안 규칙과 같은 다듬기를 거쳐 */
const choicesOk = (list: readonly string[]): boolean => list.length >= 2 && (cleanEditedChoices(list)?.every((c) => c.length <= DRAFT_LIMITS.choiceText) ?? false);

/** 편집기가 담지 못해 사라진 표시가 있으면 그대로 반영할지 묻는다 */
function acceptsLoss(before: string, after: string): boolean {
  const lost = lostMarks(before, after);
  return lost.length === 0 || window.confirm(`고치기 전보다 ${lost.join('·')} 표시가 줄었어요. 일부러 지운 것이 아니면 [취소] 를 누르고 다시 봐 주세요. 이대로 반영할까요?`);
}

/** 끝 선지를 비웠으면 정말 없는 선지인지 묻는다 — 못 읽은 자리를 지우기만 해도 넣을 수 있게 되기 때문이다 */
function acceptsFewer(before: number, after: number): boolean {
  if (after >= before || after < 2) return true;
  return window.confirm(`선지가 ${before}개에서 ${after}개로 줄어요. 시험지에 ${CHOICE_MARKS[after]}번부터 정말 없나요? 있으면 [취소] 를 누르고 적어 주세요.`);
}

function OpenEditor({ id, label, html, choices, onHtml, onChoices, disabled, onClose }: BodyEditPanelProps & { onClose: () => void }) {
  const { report } = useContext(ReviewFieldContext);
  const [body, setBody] = useState(isUnreadBody(html) ? '' : html);
  const [picks, setPicks] = useState<string[]>(() => (choices ?? []).map(decodeChoiceText));
  const [touched, setTouched] = useState({ body: false, choices: false });
  const [error, setError] = useState<string | null>(null);
  const statusId = `body-${id}`;
  const pending = touched.body || touched.choices;
  const box = useRef<HTMLDivElement>(null);

  // 열려 있는 것만으로 넣기를 잠근다 — 안 고친 채 넣기를 누르면 답을 기다리는 사이 친 글이 사라졌다
  useEffect(() => {
    report(statusId, 'pending');
    return () => report(statusId, 'clean');
  }, [report, statusId]);
  // 누른 단추가 사라지므로 초점을 편집 자리로 옮긴다
  useEffect(() => { box.current?.focus(); }, []);

  const apply = () => {
    if (touched.body && !isUnreadBody(html) && !acceptsLoss(html, body)) return;
    if (touched.choices && !acceptsFewer((choices ?? []).length, trimChoiceInputs(picks).length)) return;
    // 둘 다 되거나 둘 다 안 되게 — 본문만 넘긴 뒤 선지가 거절되면 [취소] 해도 본문이 고친 것에 남았다
    const sent = touched.choices ? choicesToSend(choices ?? [], picks) : null;
    if (sent && !choicesOk(sent)) return setError(CHOICES_REFUSED);
    if (touched.body && !onHtml(body)) return setError('본문을 반영하지 못했어요. 비어 있거나 너무 길지 않은지 봐 주세요.');
    if (sent && onChoices?.(sent) !== true) {
      setTouched({ body: false, choices: true });
      return setError(touched.body ? `본문은 반영했어요. ${CHOICES_REFUSED}` : CHOICES_REFUSED);
    }
    onClose();
  };

  return (
    <div ref={box} tabIndex={-1} role="group" aria-label={`${label} 본문 고치기`} className="space-y-3 rounded-md border border-gray-300 bg-gray-50 p-3">
      <ProblemHtmlEditor
        value={body} ariaLabel={`${label} 본문`} serif={onChoices === undefined}
        onChange={(v) => { setBody(v); setTouched((t) => ({ ...t, body: true })); }}
      />
      {onChoices && (
        <ChoiceInputs
          id={id} label={label} values={picks} disabled={disabled}
          onChange={(v) => { setPicks(v); setTouched((t) => ({ ...t, choices: true })); }}
        />
      )}
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      <div className="flex gap-2">
        <Button type="button" size="sm" disabled={disabled || !pending} onClick={apply}>반영</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>취소</Button>
      </div>
    </div>
  );
}

/**
 * [본문 고치기] — 누르면 본문(문항은 선지까지)을 그 자리에서 고친다. [반영] 해야 고친 것에 들고, 고친 것 되돌리기·다시
 * 불러오기를 하면 닫힌다. 못 읽은 본문은 빈칸으로, 못 읽은 선지는 '(읽지 못함)' 그대로 연다 — 빈칸으로 열면 다른 선지만 고쳐도
 * 그 자리가 말없이 잘려 막힘이 풀렸다.
 * @param props - 지문·문항의 본문과 넘기기
 * @returns 단추 또는 편집기
 */
export default function BodyEditPanel(props: BodyEditPanelProps) {
  const { epoch } = useContext(ReviewFieldContext);
  // 연 때의 되돌림 차례를 든다 — 차례가 오르면 저절로 닫힌다
  const [openAt, setOpenAt] = useState<number | null>(null);
  const refocus = useRef(false);
  if (openAt === epoch) return <OpenEditor {...props} onClose={() => { refocus.current = true; setOpenAt(null); }} />;
  return (
    <Button
      type="button" size="sm" variant="outline" disabled={props.disabled} aria-label={`${props.label} 본문 고치기`}
      ref={(el: HTMLButtonElement | null) => { if (el && refocus.current) { refocus.current = false; el.focus(); } }}
      onClick={() => setOpenAt(epoch)}
    >
      본문 고치기
    </Button>
  );
}
