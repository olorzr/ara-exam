/**
 * 확인 화면의 고친 것 묶음·넣기 잠금 까닭 — 순수 함수(브라우저에서 가져온다).
 *
 * 화면은 저장 전까지 고친 것을 목록으로 들고, 같은 칸을 다시 고치면 앞 것을 바꿔 끼운다(목록이 한없이 길어지지 않게).
 * 넣기 단추를 잠그는 까닭은 한 곳에서 글로 만든다 — 색만으로 잠금을 알리지 않는다.
 */
import { answerFits, keepsAnswer } from './content-edits';
import { MAX_DRAFT_EDITS, applyDraftEdit, blockingWarnings, tidyChoiceInput, type DraftEdit } from './draft-edits';
import type { AutoIngestJobView } from './review-view';
import { DRAFT_LIMITS, type AutoIngestDraft } from './types';

/** 고친 것이 이만큼 쌓이면 먼저 저장하라고 알린다(저장 한 번 상한 MAX_DRAFT_EDITS 앞에서, 코덱스 13R) */
export const EDITS_SAVE_HINT = MAX_DRAFT_EDITS - 50;

/**
 * 고친 것 목록이 저장 한 번 상한을 넘는가 — 넘으면 화면이 더 받지 않고 먼저 저장하게 한다(서버는 통째로 거절한다).
 * @param edits - 더한 뒤의 목록
 * @returns 넘으면 true
 */
export function editsOverLimit(edits: readonly DraftEdit[]): boolean {
  return edits.length > MAX_DRAFT_EDITS;
}

/**
 * 고친 것이 가리키는 칸 열쇠 — 같은 열쇠면 뒤 것이 앞 것을 대신한다.
 * @param edit - 고친 것
 * @returns 열쇠
 */
export function editKey(edit: DraftEdit): string {
  if (edit.op === 'work') return `work:${edit.passageId}:${edit.index}`;
  if ('id' in edit) return `${edit.op}:${edit.id}`;
  return `${edit.op}:${edit.problemId}`;
}

/**
 * 고친 것 목록에 하나를 더한다 — 같은 칸이면 바꿔 끼운다. 단 유형을 바꾸면 정답 꼴이 달라지므로
 * 같은 문항의 **앞서 고친 정답은 버리고 '정답 비우기' 를 유형 뒤에 명시적으로 싣는다**(그 뒤 입력한 정답이 그 자리를 대신한다).
 * ⚠️ 뒤로 옮기면 객관식 '2' 를 고친 뒤 서술형으로 바꿨을 때 비운 정답이 '2' 로 되살아났다(코덱스 2R).
 * ⚠️ 비우기를 싣지 않으면 주관식 → 서술형 → 주관식 처럼 저장값의 유형으로 돌아왔을 때 유형 고침이 아무 일도 안 해
 *    저장된 정답이 되살아났다(코덱스 3R).
 * 선지를 고쳐 지금 정답이 안 맞게 될 때도 비우기를 싣는다 — 싣지 않으면 선지를 도로 늘렸을 때 저장된 정답이 되살아났다.
 * @param edits - 지금 목록
 * @param edit - 더할 것
 * @param preview - 지금 보이는 초안(저장본 + 지금 목록)
 * @returns 새 목록
 */
export function mergeEdit(edits: readonly DraftEdit[], edit: DraftEdit, preview?: Pick<AutoIngestDraft, 'problems'>): DraftEdit[] {
  const key = editKey(edit);
  if (edit.op === 'remove') return [...edits.filter((e) => editedId(e) !== edit.id), edit];
  const rest = edits.filter((e) => editKey(e) !== key);
  if (edit.op === 'choices') return withChoicesEdit(rest, edit, preview);
  // 번호·구역은 정답 고침보다 앞에 — 번호를 고치면 읽어 둔 정답이 비므로, 뒤에 두면 저장값과 같게 다시 적은 정답까지 사라진다
  if (edit.op === 'number' || edit.op === 'section') return beforeAnswer(shownEmpty(edit.problemId, preview) ? withoutAnswer(rest, edit.problemId) : rest, edit);
  if (edit.op !== 'type') return [...rest, edit];
  const answerKey = `answer:${edit.problemId}`;
  const cleared: DraftEdit = { op: 'answer', problemId: edit.problemId, answer: null };
  return [...rest.filter((e) => editKey(e) !== answerKey), edit, cleared];
}

/**
 * 지금 화면에 정답이 비어 보이는가 — 비어 보이면 다음 고침에 비우기를 함께 싣는다. 싣지 않으면 앞 고침을 원래대로 되돌렸을 때
 * 저장본에서 다시 계산해 비웠던 정답이 되살아났다(23R).
 */
function shownEmpty(problemId: string, preview?: Pick<AutoIngestDraft, 'problems'>): boolean {
  return preview?.problems.some((q) => q.id === problemId && q.answer === null) ?? false;
}

/** 그 문항의 정답 고침을 비우기로 바꾼 목록(없으면 더한다) */
function withoutAnswer(edits: readonly DraftEdit[], problemId: string): DraftEdit[] {
  return [...edits.filter((e) => e.op !== 'answer' || e.problemId !== problemId), { op: 'answer', problemId, answer: null }];
}

/** 고친 것이 가리키는 지문·문항 id */
function editedId(edit: DraftEdit): string {
  if (edit.op === 'work') return edit.passageId;
  return 'id' in edit ? edit.id : edit.problemId;
}

/** 같은 문항의 정답 고침이 있으면 그 앞에, 없으면 끝에 */
function beforeAnswer(rest: readonly DraftEdit[], edit: Extract<DraftEdit, { op: 'number' | 'section' }>): DraftEdit[] {
  const at = rest.findIndex((e) => e.op === 'answer' && e.problemId === edit.problemId);
  return at < 0 ? [...rest, edit] : [...rest.slice(0, at), edit, ...rest.slice(at)];
}

/** 선지 고침은 고쳐 둔 정답 **앞에** 놓는다 — 뒤에 놓으면 옛 선지 수로 정답을 봐 거절한다. 새 선지에 안 맞는 정답은 비우기로 바꾼다 */
function withChoicesEdit(rest: readonly DraftEdit[], edit: Extract<DraftEdit, { op: 'choices' }>, preview?: Pick<AutoIngestDraft, 'problems'>): DraftEdit[] {
  const isAnswer = (e: DraftEdit) => e.op === 'answer' && e.problemId === edit.problemId;
  const others = rest.filter((e) => !isAnswer(e));
  const answer = rest.find(isAnswer);
  const cleared: DraftEdit = { op: 'answer', problemId: edit.problemId, answer: null };
  // 지금 보이는 정답이 새 선지에 안 맞으면(수·차례·유형) 저장된 것이든 고쳐 둔 것이든 비운다
  if (shownEmpty(edit.problemId, preview)) return [...others, edit, cleared];
  const shown = preview?.problems.find((q) => q.id === edit.problemId);
  if (shown && shown.answer !== null && !keepsAnswer(shown, edit.choices)) return [...others, edit, cleared];
  if (answer?.op !== 'answer') return [...others, edit];
  const fits = answer.answer === null || answerFits(tidyChoiceInput(answer.answer) || null, edit.choices.length);
  return [...others, edit, fits ? answer : cleared];
}

/**
 * 고친 것을 더해 볼 수 있는가(결과가 초안 규칙에 맞는가).
 * @param preview - 지금 보이는 초안(저장본 + 고친 것)
 * @param edit - 더할 것
 * @returns 맞으면 true
 */
export function canApplyEdit(preview: AutoIngestDraft, edit: DraftEdit): boolean {
  return applyDraftEdit(preview, edit) !== null;
}

/** 넣기 잠금 판단에 쓰는 것 */
export interface ConfirmGateInput {
  job: Pick<AutoIngestJobView, 'status' | 'draftInvalid' | 'expiresAt'>;
  draft: AutoIngestDraft | null;
  /** 저장 안 한 고친 것이 있는가 */
  dirty: boolean;
  now: number;
  /** 치는 중(아직 안 넘김)·틀린 값 칸 수 */
  fields?: { pending: number; invalid: number };
}

/**
 * [확인하고 문제은행에 넣기] 를 잠그는 까닭들(비면 누를 수 있다).
 * @param input - 작업·초안·고친 것 여부·지금 시각(ms)
 * @returns 화면에 보일 까닭 글
 */
export function confirmBlockReasons({ job, draft, dirty, now, fields }: ConfirmGateInput): string[] {
  if (job.status !== '확인대기') return ['지금은 확인할 차례가 아니에요.'];
  if (job.draftInvalid || draft === null) return ['초안 모양이 어긋나 넣을 수 없어요. 버리고 다시 올려 주세요.'];
  const reasons: string[] = [];
  const expires = job.expiresAt === null ? Number.NaN : Date.parse(job.expiresAt);
  if (Number.isFinite(expires) && expires <= now) reasons.push('확인 기한이 지났어요.');
  for (const w of blockingWarnings(draft.warnings)) reasons.push(w.target ? `${w.target.label} — ${w.message}` : w.message);
  if (fields && fields.invalid > 0) {
    reasons.push(`맞지 않는 값이 든 칸이 ${fields.invalid}개 있어요 — 고치거나 Esc 로 되돌려 주세요(그 값은 들어가지 않아요).`);
  }
  if (fields && fields.pending > 0) {
    reasons.push(`고치는 중인 칸이 ${fields.pending}개 있어요 — Enter 를 누르거나 칸을 벗어나 반영해 주세요(본문은 [반영] 이나 [취소]).`);
  }
  if (dirty) reasons.push('고친 것을 먼저 저장해 주세요.');
  return reasons;
}

/**
 * 배점 칸의 글 → 배점(빈 칸은 배점 없음). 범위는 초안 규칙(applyDraftEdit)이 다시 본다.
 * 소수는 둘째 자리까지만 받는다 — 은행 칸이 NUMERIC(5,2) 라 더 적으면 저장 때 반올림된다(코덱스 24R).
 * @param text - 친 글('4.5'·'4,5' 모두 받는다)
 * @returns 배점, 빈 칸이면 null, 숫자가 아니거나 소수 셋째 자리가 있으면 undefined
 */
export function parsePointsInput(text: string): number | null | undefined {
  const t = text.trim().replace(',', '.');
  if (t === '') return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return undefined;
  return Number(t);
}

/**
 * 넣기 단추 옆에 보일 '확인할 곳' 수 — 막지 않는 확인 경고만(참고는 세지 않는다).
 * @param draft - 초안
 * @returns 수
 */
export function reviewSpotCount(draft: Pick<AutoIngestDraft, 'warnings'> | null): number {
  return draft?.warnings.filter((w) => w.level === 'warn').length ?? 0;
}

/**
 * 번호 칸의 글 → 문항 번호.
 * @param text - 친 글
 * @returns 1~999 의 번호, 아니면 null
 */
export function parseNumberInput(text: string): number | null {
  const t = text.trim().replace(/번$/, '').trim();
  const n = /^\d{1,3}$/.test(t) ? Number(t) : 0;
  return n >= 1 && n <= DRAFT_LIMITS.number ? n : null;
}

/**
 * 선지 칸들 → 선지 목록. 뒤쪽 빈칸만 걷는다 — 가운데 빈칸을 걷으면 뒤 선지의 번호가 당겨진다(빈 채 넘기면 거절된다).
 * @param values - 칸 글(차례대로)
 * @returns 선지
 */
export function trimChoiceInputs(values: readonly string[]): string[] {
  const last = values.findLastIndex((v) => v.trim() !== '');
  return values.slice(0, last + 1);
}
