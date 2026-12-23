/**
 * 확인 화면에서 초안 고치기 — 화면(미리 보기)과 라우트(PATCH)가 같은 함수를 쓴다(브라우저에서 가져와도 된다: 순수 함수).
 *
 * 화면은 초안 전체를 보내지 않고 **고친 것 목록(DraftEdit)** 만 보낸다. 라우트가 지금 초안에 이 목록을 적용해
 * `auto_ingest_update_draft` 로 넘긴다 — 초안을 통째로 받으면 경고(block)를 지운 초안으로 잠금을 건너뛸 수 있다.
 * 여기는 정답·배점·유형·지문 작품명(제목·지은이), 본문·선지·번호·딸린 지문·빼기는 `content-edits.ts`. 결과 문항은 draft-schema 의 problemOk 로 다시 본다.
 * 작품명을 바꾸면 그 지문 문항들이 묻는 작품(workTitles)도 따라 바뀐다 — 연결은 작품 차례로 들고 제목으로 푼다(workLinks).
 */
import { DRAFT_LIMITS, DRAFT_QUESTION_TYPES, type AutoIngestDraft, type AutoIngestWarning, type DraftPassage,
  type DraftProblem, type DraftQuestionType } from './types';
import { applyContentEdit, isContentEdit, parseContentEdit, type ContentEdit } from './content-edits';
import { problemOk, passageOk } from './draft-schema';
import { retargetWarnings } from './draft-warnings';
import { problemSlotKey } from './problem-slot';
import { dropResolvedUnread, softenOldBlocks } from './unread';
import { UUID_RE, isRecord, numIn, pointsIn, strIn } from './json-guards';

/** 고친 것 하나 */
export type DraftEdit =
  | { op: 'answer'; problemId: string; answer: string | null }
  | { op: 'points'; problemId: string; points: number | null }
  | { op: 'type'; problemId: string; type: DraftQuestionType }
  | { op: 'work'; passageId: string; index: number; title: string; author: string }
  | ContentEdit;

/** 한 번에 보낼 수 있는 고친 것 수 */
export const MAX_DRAFT_EDITS = 500;
/** 배점 상한(초안 스키마와 같다) */
export const MAX_POINTS = 100;

const CIRCLED = '①②③④⑤';
const isQuestionType = (v: unknown): v is DraftQuestionType =>
  typeof v === 'string' && (DRAFT_QUESTION_TYPES as readonly string[]).includes(v);

/**
 * 객관식 답 입력을 저장 꼴로 — 동그라미 숫자 → 숫자, 띄어쓰기·전각 쉼표 정리('1, 3' → '1,3', '2 or 4' → '2or4').
 * @param input - 선생님이 친 글
 * @returns 정리한 글(꼴 검사는 하지 않는다)
 */
export function tidyChoiceInput(input: string): string {
  return [...input.trim()]
    .map((ch) => (CIRCLED.includes(ch) ? String(CIRCLED.indexOf(ch) + 1) : ch))
    .join('')
    .replace(/，/g, ',')
    .replace(/\s+/g, '')
    .toLowerCase();
}

/**
 * 유형을 바꿀 수 있는가 — 객관식으로는 선지가 있을 때만(다른 유형엔 선지가 없다).
 * @param problem - 문항
 * @param to - 바꿀 유형
 * @returns 바꿀 수 있으면 true
 */
export function canChangeType(problem: Pick<DraftProblem, 'type' | 'choices'>, to: DraftQuestionType): boolean {
  return to === problem.type || to !== '객관식' || problem.choices.length >= 2;
}

/** 정답 고치기 — 빈 글이면 비움, 같은 값이면 근거를 그대로 둔다 */
function withAnswer(q: DraftProblem, raw: string | null): DraftProblem {
  const text = raw === null ? '' : raw.trim();
  const answer = text === '' ? null : q.type === '객관식' ? tidyChoiceInput(text) : text;
  if (answer === q.answer) return q;
  return { ...q, answer, answerSource: answer === null ? '비움' : '선생님 입력' };
}

/**
 * 유형 고치기 — 정답은 비운다(유형마다 정답 꼴이 달라 옛 답이 새 유형에선 틀린 꼴일 수 있다 — 선생님이 다시 넣는다).
 * 객관식에서 다른 유형으로 가면 선지를 지운다(그 유형엔 선지가 없다).
 */
function withType(q: DraftProblem, type: DraftQuestionType): DraftProblem | null {
  if (type === q.type) return q;
  if (!canChangeType(q, type)) return null;
  return { ...q, type, choices: type === '객관식' ? q.choices : [], answer: null, answerSource: '비움' };
}

function applyToProblem(q: DraftProblem, edit: DraftEdit): DraftProblem | null {
  if (edit.op === 'answer') return withAnswer(q, edit.answer);
  if (edit.op === 'points') return edit.points === q.points ? q : { ...q, points: edit.points };
  if (edit.op === 'type') return withType(q, edit.type);
  return null;
}

function applyToPassage(p: DraftPassage, edit: Extract<DraftEdit, { op: 'work' }>): DraftPassage | null {
  const work = p.works[edit.index];
  if (!work) return null;
  const next = { ...work, title: edit.title.trim(), author: edit.author.trim() };
  if (next.title === work.title && next.author === work.author) return p;
  return { ...p, works: p.works.map((w, i) => (i === edit.index ? next : w)) };
}

/** 문항이 묻는 작품 하나 — 지문 작품 차례(index), 지문에 없는 이름이면 그 글자 그대로 */
export type WorkLink = number | string;

/**
 * 문항마다 묻는 작품을 지문 작품 차례로 바꿔 든다 — 편집을 적용하는 동안 연결은 차례로 들고 끝에 제목으로 푼다.
 * 제목으로 들면 작품 A 를 B 로, 원래 B 를 C 로 잇달아 바꿀 때 A·B 를 묻던 문항이 모두 C 로 옮겨 갔다(코덱스 2R).
 * @param draft - 편집 전 초안
 * @returns 문항 id → 연결
 */
export function workLinks(draft: Pick<AutoIngestDraft, 'passages' | 'problems'>): Map<string, WorkLink[]> {
  const byKey = new Map(draft.passages.map((p) => [p.key, p]));
  return new Map(draft.problems.map((q) => {
    const works = q.passageKey ? byKey.get(q.passageKey)?.works ?? [] : [];
    return [q.id, q.workTitles.map((t): WorkLink => {
      const i = works.findIndex((w) => w.title === t);
      return i >= 0 ? i : t;
    })];
  }));
}

/**
 * 연결을 지금 지문의 작품명으로 푼다(겹치면 하나로).
 * @param links - 문항의 연결
 * @param passage - 지금 지문
 * @returns 작품명 목록
 */
export function resolveWorkTitles(links: readonly WorkLink[], passage: Pick<DraftPassage, 'works'>): string[] {
  const titles = links.flatMap((l) => {
    if (typeof l === 'string') return [l];
    const work = passage.works[l];
    return work ? [work.title] : [];
  });
  return titles.filter((t, i) => titles.indexOf(t) === i);
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** 바뀐 지문의 문항들 — 연결을 새 작품명으로 다시 푼다(바뀐 것이 없으면 같은 배열) */
function relinkProblems(problems: DraftProblem[], passage: DraftPassage, links: ReadonlyMap<string, WorkLink[]>): DraftProblem[] {
  let changed = false;
  const next = problems.map((q) => {
    if (q.passageKey !== passage.key) return q;
    const titles = resolveWorkTitles(links.get(q.id) ?? q.workTitles, passage);
    if (sameList(titles, q.workTitles)) return q;
    changed = true;
    return { ...q, workTitles: titles };
  });
  return changed ? next : problems;
}

function applyWorkEdit(
  draft: AutoIngestDraft, edit: Extract<DraftEdit, { op: 'work' }>, links: ReadonlyMap<string, WorkLink[]>,
): AutoIngestDraft | null {
  const pages = draft.pages.length;
  const i = draft.passages.findIndex((p) => p.id === edit.passageId);
  if (i < 0) return null;
  const before = draft.passages[i];
  const next = applyToPassage(before, edit);
  if (next === null || !passageOk(next, pages)) return null;
  if (next === before) return draft;
  const problems = relinkProblems(draft.problems, next, links);
  if (problems !== draft.problems && !problems.every((q) => problemOk(q, pages))) return null;
  return { ...draft, passages: draft.passages.map((p, k) => (k === i ? next : p)), problems };
}

/**
 * 고친 것 하나를 적용한다(원본은 그대로, 새 초안).
 * @param draft - 지금 초안
 * @param edit - 고친 것
 * @param links - 문항-작품 연결(목록을 적용할 때는 편집 전 초안의 것을 끝까지 쓴다, 없으면 지금 초안에서)
 * @returns 새 초안, 대상이 없거나 결과가 초안 규칙에 어긋나면 null
 */
export function applyDraftEdit(
  draft: AutoIngestDraft, edit: DraftEdit, links: ReadonlyMap<string, WorkLink[]> = workLinks(draft),
): AutoIngestDraft | null {
  const pages = draft.pages.length;
  if (isContentEdit(edit)) return applyContentEdit(draft, edit);
  if (edit.op === 'work') return applyWorkEdit(draft, edit, links);
  const i = draft.problems.findIndex((q) => q.id === edit.problemId);
  if (i < 0) return null;
  const next = applyToProblem(draft.problems[i], edit);
  if (next === null || !problemOk(next, pages)) return null;
  return next === draft.problems[i] ? draft : { ...draft, problems: draft.problems.map((q, k) => (k === i ? next : q)) };
}

/** 적용 결과 — 실패면 몇 번째 고친 것이 어긋났는지 */
export type ApplyEditsResult = { ok: true; draft: AutoIngestDraft } | { ok: false; index: number };

/**
 * 고친 것 목록을 차례로 적용한다 — 문항-작품 연결은 편집 전 초안에서 작품 차례로 잡아 두고 작품명을 바꿀 때마다 그 차례로 푼다.
 * @param draft - 지금 초안
 * @param edits - 고친 것 목록
 * @returns 새 초안 또는 어긋난 자리
 */
export function applyDraftEdits(draft: AutoIngestDraft, edits: readonly DraftEdit[]): ApplyEditsResult {
  const links = workLinks(draft);
  let current = draft;
  for (const [index, edit] of edits.entries()) {
    const next = applyDraftEdit(current, edit, links);
    if (next === null) return { ok: false, index };
    // 지문을 옮긴 문항은 옛 지문의 작품 연결을 잊는다 — 남기면 뒤의 작품명 고치기가 새 지문의 엉뚱한 작품을 붙인다
    if (edit.op === 'passage' && next !== current) links.delete(edit.problemId);
    current = next;
  }
  return { ok: true, draft: current === draft ? draft : tidyWarnings(current) };
}

/** 고친 뒤의 경고 — 뺀 지문·문항의 것과 풀린 막힘을 빼고, 이름표를 지금 번호로 */
function tidyWarnings(draft: AutoIngestDraft): AutoIngestDraft {
  const ids = new Set([...draft.passages, ...draft.problems].map((x) => x.id));
  const warnings = softenOldBlocks(draft.warnings).filter((w) => w.target?.id === undefined || ids.has(w.target.id));
  return { ...draft, warnings: retargetWarnings(dropResolvedUnread({ ...draft, warnings }), draft) };
}

/**
 * 번호가 겹친 문항 — 구역(서술형·그 밖)마다 번호는 하나씩이다(SQL draft_error 의 numbers).
 * @param draft - 고친 초안
 * @returns 처음 겹친 문항 id, 없으면 null
 */
export function duplicateNumberProblem(draft: Pick<AutoIngestDraft, 'problems'>): string | null {
  const seen = new Set<string>();
  for (const q of draft.problems) {
    const slot = problemSlotKey(q.type, q.number, q.essaySection);
    if (seen.has(slot)) return q.id;
    seen.add(slot);
  }
  return null;
}

const isId = (v: unknown): v is string => strIn(v, 36, 36, UUID_RE);

function parseEdit(v: unknown): DraftEdit | null {
  if (!isRecord(v)) return null;
  if (typeof v.op === 'string' && isContentEdit({ op: v.op })) return parseContentEdit(v);
  if (v.op === 'answer' && isId(v.problemId) && (v.answer === null || strIn(v.answer, 0, DRAFT_LIMITS.answer))) {
    return { op: 'answer', problemId: v.problemId, answer: v.answer };
  }
  if (v.op === 'points' && isId(v.problemId) && (v.points === null || pointsIn(v.points, MAX_POINTS))) {
    return { op: 'points', problemId: v.problemId, points: v.points };
  }
  if (v.op === 'type' && isId(v.problemId) && isQuestionType(v.type)) {
    return { op: 'type', problemId: v.problemId, type: v.type };
  }
  if (v.op === 'work' && isId(v.passageId) && numIn(v.index, 0, DRAFT_LIMITS.works - 1, true)
    && strIn(v.title, 1, DRAFT_LIMITS.workTitle) && strIn(v.author, 0, DRAFT_LIMITS.workAuthor)) {
    return { op: 'work', passageId: v.passageId, index: v.index, title: v.title, author: v.author };
  }
  return null;
}

/**
 * 요청 본문의 고친 것 목록을 읽는다.
 * @param value - `edits` 칸
 * @returns 목록(1~MAX_DRAFT_EDITS), 하나라도 모양이 틀리면 null
 */
export function parseDraftEdits(value: unknown): DraftEdit[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_DRAFT_EDITS) return null;
  const edits = value.map(parseEdit);
  return edits.every((e): e is DraftEdit => e !== null) ? edits : null;
}

/**
 * 넣기를 막는 경고(level 'block') — 하나라도 있으면 [확인하고 문제은행에 넣기] 를 잠근다(commit 도 blocked 로 거절).
 * @param warnings - 작업의 경고
 * @returns 막는 경고들
 */
export function blockingWarnings(warnings: readonly AutoIngestWarning[]): AutoIngestWarning[] {
  return warnings.filter((w) => w.level === 'block');
}
