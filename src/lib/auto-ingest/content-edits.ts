/**
 * 확인 화면에서 내용 고치기(순수 함수) — 본문·선지·번호·딸린 지문·빼기(원장님 결정 2026-12-23: 잠그지 않고 그 자리에서 고친다).
 * `draft-edits.ts` 가 정답·배점·유형·작품명과 함께 차례로 적용한다. 고친 글은 화면·서버에서 같은 정화기를 거친다.
 */
import { normalizeBoxAttributes } from '@/lib/box-labels';
import { sanitizeProblemHTML } from '@/lib/sanitize-problem';
import { editDistance } from './edit-distance';
import { cleanEditedBody, cleanEditedChoices, textOf } from './body-text';
import { CHOICE_ANSWER_RE } from './answers';
import { answerWithinChoices, passageOk, problemOk } from './draft-schema';
import { UUID_RE, isRecord, nullOr, numIn, strIn, strsIn } from './json-guards';
import { isUnreadBody, isUnreadChoice } from './unread';
import { DRAFT_LIMITS as L, type AutoIngestDraft, type DraftPassage, type DraftProblem } from './types';

/** 내용을 고친 것 하나 — html·remove 의 id 는 지문이나 문항 */
export type ContentEdit =
  | { op: 'html'; id: string; html: string }
  | { op: 'choices'; problemId: string; choices: string[] }
  | { op: 'number'; problemId: string; number: number }
  | { op: 'section'; problemId: string; essay: boolean }
  | { op: 'passage'; problemId: string; passageKey: string | null }
  | { op: 'label'; id: string; label: string }
  | { op: 'remove'; id: string };

const CONTENT_OPS: ReadonlySet<string> = new Set(['html', 'choices', 'number', 'section', 'passage', 'label', 'remove']);

/**
 * 내용 고치기인가.
 * @param edit - 고친 것
 * @returns 그렇다면 true
 */
export function isContentEdit(edit: { op: string }): edit is ContentEdit {
  return CONTENT_OPS.has(edit.op);
}

/**
 * 객관식 정답이 선지에 맞는가.
 * @param answer - 정답(null 은 비움)
 * @param choices - 선지 수
 * @returns 비었거나 맞으면 true
 */
export function answerFits(answer: string | null, choices: number): boolean {
  return answer === null || (CHOICE_ANSWER_RE.test(answer) && answerWithinChoices(answer, choices));
}

/** 오타를 고친 것이 아니라 다른 글이 온 것인가(글자가 절반 넘게 다르다) — 못 읽은 자리를 채운 것은 아니다 */
function replaced(was: string, now: string): boolean {
  if (isUnreadChoice(was)) return false;
  const [a, b] = [textOf(was), textOf(now)];
  return editDistance(a, b) > Math.max(1, Math.floor(a.length / 2));
}

/**
 * 선지를 고친 뒤에도 지금 정답을 둘 수 있는가 — 객관식이 아니던 문항의 답('3')은 선지 번호가 아니고, 답이 가리키던 선지가 다른 번호로
 * 옮겨 갔으면 그 번호는 이제 다른 글이다.
 * @param q - 고치기 전 문항
 * @param choices - 새 선지
 * @returns 둘 수 있으면 true
 */
export function keepsAnswer(q: Pick<DraftProblem, 'type' | 'answer' | 'choices'>, choices: readonly string[]): boolean {
  if (q.type !== '객관식' || !answerFits(q.answer, choices.length)) return false;
  const picked = (q.answer?.match(/\d/g) ?? []).map((n) => Number(n) - 1);
  // 정답 선지를 고쳤으면 **그것 하나만** 고친 때에만 둔다 — 다른 선지까지 함께 바뀌었으면 끼워 넣기·맞바꾸기와 오타 고치기를 글만 보고는 못 가른다
  // (닮은 정도로 가르던 판정이 코덱스 5~8R 에 네 번 뚫렸다). 정답을 다시 고르는 편이 틀린 정답이 들어가는 것보다 낫다
  const changed = q.choices.map((c, i) => (c !== choices[i] ? i : -1)).filter((i) => i >= 0);
  if (picked.some((i) => changed.includes(i)) && (choices.length !== q.choices.length || changed.length > 1)) return false;
  return !picked.some((i) => changed.includes(i) && replaced(q.choices[i] ?? '', choices[i] ?? ''));
}

/** 선지 고치기 — 객관식이 아니던 문항은 객관식이 된다. 맞지 않게 된 정답은 비운다 */
function withChoices(q: DraftProblem, raw: readonly string[]): DraftProblem | null {
  const choices = cleanEditedChoices(raw);
  if (choices === null) return null;
  const next = { ...q, type: '객관식' as const, choices };
  return keepsAnswer(q, choices) ? next : { ...next, answer: null, answerSource: '비움' };
}

/** 자리(번호·구역) 고치기 — 채점 표식에서 온 정답은 **잘못 읽은 번호의** 답이라 비운다. 선생님이 넣은 정답은 그대로 둔다 */
function withPlace(q: DraftProblem, next: DraftProblem): DraftProblem {
  return q.answer === null || q.answerSource === '선생님 입력' ? next : { ...next, answer: null, answerSource: '비움' };
}

/** 번호를 따로 세는 서답형 구역인지 고치기 — 잘못 붙으면 두 문항이 같은 자리가 되어 제 번호로 저장할 수 없었다 */
function withSection(q: DraftProblem, essay: boolean): DraftProblem {
  if (essay === (q.essaySection === true)) return q;
  const next = { ...q };
  if (essay) next.essaySection = true; else delete next.essaySection;
  return withPlace(q, next);
}

function withPassage(q: DraftProblem, key: string | null, passages: readonly DraftPassage[]): DraftProblem | null {
  if (key === q.passageKey) return q;
  if (key !== null && !passages.some((p) => p.key === key)) return null;
  // 묻는 작품은 옛 지문의 것이라 비운다(은행에선 '지문 전체' 로 읽힌다)
  return { ...q, passageKey: key, workTitles: [] };
}

function editProblem(q: DraftProblem, edit: Exclude<ContentEdit, { op: 'remove' | 'label' }>, passages: readonly DraftPassage[]): DraftProblem | null {
  if (edit.op === 'choices') return withChoices(q, edit.choices);
  if (edit.op === 'number') return edit.number === q.number ? q : withPlace(q, { ...q, number: edit.number });
  if (edit.op === 'section') return withSection(q, edit.essay);
  if (edit.op === 'passage') return withPassage(q, edit.passageKey, passages);
  const html = cleanEditedBody(edit.html, q.figures.length, isUnreadBody(q.html));
  return html === null ? null : { ...q, html };
}

/** 빼기 — 문항은 하나는 남아야 한다. 지문을 빼면 딸렸던 문항은 지문 없는 문항이 된다 */
function removeItem(draft: AutoIngestDraft, id: string): AutoIngestDraft | null {
  const passage = draft.passages.find((p) => p.id === id);
  if (passage) {
    return {
      ...draft, passages: draft.passages.filter((p) => p !== passage),
      problems: draft.problems.map((q) => (q.passageKey === passage.key ? { ...q, passageKey: null, workTitles: [] } : q)),
    };
  }
  const problems = draft.problems.filter((q) => q.id !== id);
  return problems.length === draft.problems.length || problems.length === 0 ? null : { ...draft, problems };
}

const tidyLabel = (raw: string): string => raw.replace(/\s+/g, ' ').trim();

/** 지문 머리글('1~3') 고치기 */
function withLabel(draft: AutoIngestDraft, id: string, raw: string): AutoIngestDraft | null {
  const label = tidyLabel(raw);
  const passage = draft.passages.find((p) => p.id === id);
  if (!passage || !strIn(label, 0, L.label)) return null;
  return { ...draft, passages: draft.passages.map((p) => (p === passage ? { ...p, label } : p)) };
}

/**
 * 보내기 전에 글을 정화해 둔다 — 붙여 넣은 날 HTML 은 길이 상한을 넘을 수 있어, 미리 보기는 되는데 저장이 거절됐다.
 * @param edit - 고친 것
 * @returns 정화한 글을 실은 고친 것(글이 없는 고침·비게 되는 글은 그대로 — 적용할 때 거절된다)
 */
export function tidyContentEdit<T extends { op: string }>(edit: T | ContentEdit): T | ContentEdit {
  if (!isContentEdit(edit)) return edit;
  if (edit.op === 'html') return { ...edit, html: sanitizeProblemHTML(normalizeBoxAttributes(edit.html)) || edit.html };
  // 길이도 다듬은 뒤로 센다 — 앞뒤 빈칸째 보내면 미리 보기는 되는데 저장이 통째로 거절됐다
  if (edit.op === 'label') return { ...edit, label: tidyLabel(edit.label) };
  if (edit.op === 'choices') return { ...edit, choices: cleanEditedChoices(edit.choices) ?? edit.choices };
  return edit;
}

/**
 * 내용 고치기 하나를 적용한다(원본은 그대로). 번호가 겹치는지는 여기서 보지 않는다 — 두 번호를 맞바꾸는 가운데 상태가 있어 끝에 본다.
 * @param draft - 지금 초안
 * @param edit - 고친 것
 * @returns 새 초안, 대상이 없거나 초안 규칙에 어긋나면 null
 */
export function applyContentEdit(draft: AutoIngestDraft, edit: ContentEdit): AutoIngestDraft | null {
  if (edit.op === 'remove') return removeItem(draft, edit.id);
  if (edit.op === 'label') return withLabel(draft, edit.id, edit.label);
  const pages = draft.pages.length;
  const id = edit.op === 'html' ? edit.id : edit.problemId;
  const passage = edit.op === 'html' ? draft.passages.find((p) => p.id === id) : undefined;
  if (passage && edit.op === 'html') {
    const html = cleanEditedBody(edit.html, passage.figures.length, isUnreadBody(passage.html));
    const next = html === null ? null : { ...passage, html };
    if (next === null || !passageOk(next, pages)) return null;
    return { ...draft, passages: draft.passages.map((p) => (p === passage ? next : p)) };
  }
  const q = draft.problems.find((x) => x.id === id);
  const next = q ? editProblem(q, edit, draft.passages) : null;
  if (next === null || !problemOk(next, pages)) return null;
  return next === q ? draft : { ...draft, problems: draft.problems.map((x) => (x === q ? next : x)) };
}

const isId = (v: unknown): v is string => strIn(v, 36, 36, UUID_RE);
const isKey = (v: unknown): v is string => strIn(v, 1, L.key);

/**
 * 요청의 내용 고치기 하나를 읽는다.
 * @param v - 고친 것
 * @returns 고친 것, 모양이 틀리면 null
 */
export function parseContentEdit(v: unknown): ContentEdit | null {
  if (!isRecord(v)) return null;
  if (v.op === 'html' && isId(v.id) && strIn(v.html, 1, L.html)) return { op: 'html', id: v.id, html: v.html };
  if (v.op === 'label' && isId(v.id) && strIn(v.label, 0, L.label)) return { op: 'label', id: v.id, label: v.label };
  if (v.op === 'remove' && isId(v.id)) return { op: 'remove', id: v.id };
  if (!isId(v.problemId)) return null;
  if (v.op === 'choices' && strsIn(v.choices, L.choices, 1, L.choiceText) && v.choices.length >= 2) {
    return { op: 'choices', problemId: v.problemId, choices: v.choices };
  }
  if (v.op === 'number' && numIn(v.number, 1, L.number, true)) return { op: 'number', problemId: v.problemId, number: v.number };
  if (v.op === 'section' && typeof v.essay === 'boolean') return { op: 'section', problemId: v.problemId, essay: v.essay };
  if (v.op === 'passage' && nullOr(v.passageKey, isKey)) return { op: 'passage', problemId: v.problemId, passageKey: v.passageKey };
  return null;
}
