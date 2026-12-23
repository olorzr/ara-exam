/**
 * 합친 전사 + 정답 결정 → 초안(agent A 의 draft 모양, `draft-schema` 가 정본).
 *
 * 모양만 맞춘다 — 글 다듬기·검사는 checks.ts 가 한다. 문항 자리는 (구역, 번호)다 — 서술형 구역은 번호를 다시 셀 수
 * 있어 객관식 1번과 서술형 1번이 함께 남는다(problem-slot). 번호를 못 읽었거나 같은 자리가 두 번 읽힌 문항은 **빼지 않고** 빈 번호를
 * 붙여 알린다(`problem-numbers.ts` — 선생님이 번호를 고치거나 뺀다). 지문 열쇠는 `p1`, `p2`… 차례.
 */
import type { MergeResult, PassageDraft } from '@/lib/problem-ocr/merge';
import { workTitleKey } from '@/lib/problem-bank/work-title';
import type { PassageWork } from '@/types/problem-bank';
import type { AnswerDecision } from './answers';
import { fromOcrWarning, ingestWarning, passageTarget, problemTarget } from './draft-warnings';
import { regionToFigure } from './figures';
import { numberProblems, renumberedWarning, type NumberedProblem } from './problem-numbers';
import { problemSlotKey } from './problem-slot';
import { examSourceId } from './source-id';
import {
  DRAFT_LIMITS as L, WORK_CANDIDATES_MAX, type AutoIngestDraft, type AutoIngestWarning, type DraftPage, type DraftPassage, type DraftProblem,
  type DraftWork, type JobIdentity,
} from './types';

/** 초안을 만들 재료 */
export interface DraftInput {
  identity: JobIdentity;
  subject: string | null;
  textbook: string | null;
  pages: DraftPage[];
  merged: Pick<MergeResult, 'passages' | 'problems' | 'warnings'>;
  /** 문항 자리 열쇠(problemSlotKey) → 정답 결정 */
  answers: ReadonlyMap<string, AnswerDecision>;
}

/** 정답 경고 글 */
const ANSWER_WARNING_TEXT: Record<NonNullable<AnswerDecision['warning']>, string> = {
  answer_marks_differ: '채점 표식을 두 번 읽은 결과가 달라 정답을 비웠어요. 시험지를 보고 넣어 주세요.',
  answer_marks_unchecked: '채점 표식을 한 번만 읽어 정답을 비웠어요. 시험지를 보고 넣어 주세요.',
  answer_correction_unclear: '고쳐 적은 답을 그대로 믿기 어려워(선지 번호가 애매하거나(예: 12) 답이 여럿(또는·빗금·쉼표)이거나 너무 길어) 정답을 비웠어요. 시험지를 보고 넣어 주세요.',
};

const cut = (s: string, max: number): string => [...s].slice(0, max).join('');

/**
 * 작품 목록을 초안 모양으로(제목 없는 것·앞서 나온 제목은 뺀다 — 한 지문에 같은 작품명 둘은 초안 규칙 위반, 코덱스 3R).
 * @param works - 전사의 작품
 * @returns 초안 작품(후보 16편까지 — 서버가 동의어를 합친 뒤 8편으로 자른다, 코덱스 6R)
 */
export function toDraftWorks(works: readonly PassageWork[]): DraftWork[] {
  const out: DraftWork[] = [];
  for (const w of works) {
    const title = cut(w.title.trim(), L.workTitle);
    // 은행 열쇠로 같은 이름(띄어쓰기만 다름 등)은 하나만 — 둘이면 초안 검사(work_dupes)가 거절한다
    if (!title || out.length >= WORK_CANDIDATES_MAX || out.some((o) => workTitleKey(o.title) === workTitleKey(title))) continue;
    out.push({ label: cut(w.label.trim(), L.workLabel), title, author: cut(w.author.trim(), L.workAuthor) });
  }
  return out;
}

/**
 * 영역 경로를 상한에 맞춘다.
 * @param path - 경로
 * @returns 4마디 · 마디 60자 이하, 빈 마디는 뺀다
 */
export function clampAreaPath(path: readonly string[]): string[] {
  return path.map((s) => cut(s.trim(), L.areaSegment)).filter(Boolean).slice(0, L.areaPath);
}

/** 합친 뒤에도 OCR 상한에서 잘린 본문이 남았을 때 */
const BODY_CUT_TEXT = '본문이 너무 길어 뒷부분을 읽지 못했어요. [본문 고치기] 로 빠진 글을 채워 주세요.';

/** 머리글이 은행 칸보다 길어 잘렸으면 알린다 — 끝에 풀이 조건이 붙는 일이 있다 */
function labelCutWarning(p: PassageDraft, built: DraftPassage): AutoIngestWarning[] {
  const rest = [...p.label.trim()].slice(L.label).join('');
  if (rest === '') return [];
  return [ingestWarning('label_cut', 'warn', `머리글이 길어 뒷부분이 빠졌어요. 풀이 조건이면 본문에 적어 주세요 — '${rest}'`, passageTarget(built))];
}

function pageOf(n: number, pageCount: number): number {
  return Math.min(Math.max(1, n), pageCount);
}

function toPassage(p: PassageDraft, order: number, pageCount: number): DraftPassage {
  return {
    id: p.id, key: `p${order + 1}`, order, label: cut(p.label.trim(), L.label), html: p.html, pageNo: pageOf(p.page_no, pageCount),
    areaPath: clampAreaPath(p.area_path), works: toDraftWorks(p.works),
    figures: p.figures.filter((f) => f.page <= pageCount).slice(0, L.figures).map(regionToFigure),
  };
}

/**
 * 문항이 묻는 작품 — 전사의 작품명 중 그 문항 지문의 작품에 있는 것만(다듬고 겹침 없이 후보 16편까지 — 서버가 합친 뒤 8편, 코덱스 6R).
 * 은행 열쇠로 견주어 지문 쪽 표기로 적는다(띄어쓰기만 다르게 읽어도 그 작품을 가리킨다).
 * @param titles - 전사가 읽은 작품명
 * @param passage - 문항의 지문(없으면 빈 목록)
 * @returns 초안의 workTitles
 */
export function problemWorkTitles(titles: readonly string[], passage: DraftPassage | undefined): string[] {
  if (!passage) return [];
  const known = new Map(passage.works.map((w) => [workTitleKey(w.title), w.title]));
  const out: string[] = [];
  for (const t of titles) {
    const title = known.get(workTitleKey(cut(t.trim(), L.workTitle)));
    if (title !== undefined && !out.includes(title)) out.push(title);
  }
  return out.slice(0, WORK_CANDIDATES_MAX);
}

function toProblem(q: NumberedProblem, passage: DraftPassage | undefined, decision: AnswerDecision | undefined, pageCount: number): DraftProblem {
  const objective = q.question_type === '객관식';
  return {
    id: q.id, number: q.number, passageKey: passage?.key ?? null, type: q.question_type, html: q.stem_html,
    choices: objective ? q.choices.slice(0, L.choices) : [],
    answer: decision?.answer ?? null, answerSource: decision?.answer ? decision.source : '비움',
    workTitles: problemWorkTitles(q.work_titles, passage), points: null, areaPath: clampAreaPath(q.area_path), pageNo: pageOf(q.page_no, pageCount),
    figures: q.figures.filter((f) => f.page <= pageCount).slice(0, L.figures).map(regionToFigure),
    // 인쇄된 서답형 구역(유형과 따로) — 참일 때만 싣는다(구역이 하나뿐인 시험의 초안 모양은 예전 그대로, 코덱스 12R)
    ...(q.essay_section ? { essaySection: true } : {}),
  };
}

/**
 * 초안 상한(지문 80·문항 200 — sql/145 draft_error 와 같다)을 넘었으면 경고를 단다. 상한에서 잘라 낸 채
 * 말없이 넘기면 81번째 지문·201번째 문항이 빠진 초안이 검사를 통과했다(코덱스 11R). 자르기는 그대로 한다(초안 모양을 지킨다).
 * @param what - '지문' · '문항'
 * @param count - 읽은 수
 * @param max - 상한
 * @returns 경고(넘지 않으면 빈 목록)
 */
export function overflowWarnings(what: '지문' | '문항', count: number, max: number): AutoIngestWarning[] {
  if (count <= max) return [];
  const code = what === '지문' ? 'passage_overflow' : 'problem_overflow';
  return [ingestWarning(code, 'warn',
    `${what}을 ${count}개 읽었는데 한 시험에 ${max}개까지라 뒤의 ${count - max}개가 빠졌어요. 원장님께 알려 주세요.`)];
}

/** 두 문항이 같은 번호로 읽힌 자리들 — 뒤의 것은 빈 번호를 새로 받았다 */
function slotsReadTwice(problems: readonly NumberedProblem[]): ReadonlySet<string> {
  return new Set(problems.flatMap((q) => (q.renumbered?.read ? [problemSlotKey(q.question_type, q.renumbered.read, q.essay_section)] : [])));
}

/**
 * 채점 표식이 엇갈려 비운 정답 — 문항마다 확인거리로 세지 않고 하나로 모은다(시험 운전에서 한 시험에 24번 되풀이됐다. 정답 칸은 비어 있어 보인다).
 * @param problems - 초안 문항
 * @param warnings - 지금까지의 경고
 * @returns 모은 확인 경고(없으면 빈 목록)
 */
export function marksDifferSummary(problems: readonly DraftProblem[], warnings: readonly AutoIngestWarning[]): AutoIngestWarning[] {
  const ids = new Set(warnings.filter((w) => w.code === 'answer_marks_differ').map((w) => w.target?.id));
  const names = problems.filter((q) => ids.has(q.id)).map((q) => problemTarget(q).label);
  if (names.length === 0) return [];
  return [ingestWarning('answers_differ', 'warn', `채점 표식을 두 번 읽은 결과가 달라 정답 ${names.length}개를 비웠어요. 시험지를 보고 넣어 주세요 — ${names.join(', ')}`)];
}

/**
 * 초안을 만든다.
 * @param input - 재료
 * @returns 초안(검사 전)
 */
export function buildDraft(input: DraftInput): AutoIngestDraft {
  const pageCount = input.pages.length;
  const warnings: AutoIngestWarning[] = [...overflowWarnings('지문', input.merged.passages.length, L.passages)];
  const kept = input.merged.passages.slice(0, L.passages);
  const passages = kept.map((p, i) => toPassage(p, i, pageCount));
  kept.forEach((p, i) => { if (p.truncated) warnings.push(ingestWarning('body_cut', 'warn', BODY_CUT_TEXT, passageTarget(passages[i]))); });
  kept.forEach((p, i) => warnings.push(...labelCutWarning(p, passages[i])));
  const byId = new Map(passages.map((p) => [p.id, p]));
  const picked = numberProblems(input.merged.problems);
  const twice = slotsReadTwice(picked);
  warnings.push(...overflowWarnings('문항', picked.length, L.problems));
  const problems = picked.slice(0, L.problems).map((q) => {
    // 번호를 새로 붙인 문항은 그 번호의 채점 표식이 제 것이 아니다
    const read = q.renumbered ? undefined : input.answers.get(problemSlotKey(q.question_type, q.number, q.essay_section));
    // 같은 번호로 두 번 읽혔으면 앞의 것도 — 표식이 뒤 문항('12' 를 '2' 로)의 것일 수 있다(24R)
    const unsure = Boolean(read?.answer) && twice.has(problemSlotKey(q.question_type, q.number, q.essay_section));
    const decision = unsure ? undefined : read;
    const built = toProblem(q, q.passage_id ? byId.get(q.passage_id) : undefined, decision, pageCount);
    if (q.renumbered) warnings.push(renumberedWarning(q, problemTarget(built)));
    if (unsure) warnings.push(ingestWarning('answer_slot_twice', 'warn', '이 번호가 두 번 읽혀 채점 표식이 어느 문항 것인지 몰라 정답을 비웠어요. 시험지를 보고 넣어 주세요.', problemTarget(built)));
    if (q.truncated) warnings.push(ingestWarning('body_cut', 'warn', BODY_CUT_TEXT, problemTarget(built)));
    if (decision?.warning) warnings.push(ingestWarning(decision.warning, decision.warning === 'answer_marks_differ' ? 'info' : 'warn', ANSWER_WARNING_TEXT[decision.warning], problemTarget(built)));
    return built;
  });
  const ids = new Set([...passages.map((p) => p.id), ...problems.map((q) => q.id)]);
  const ocr = input.merged.warnings.map((w) => fromOcrWarning(w, ids, pageCount));
  return {
    version: 1,
    source: {
      school: input.identity.schoolName, year: input.identity.year, grade: input.identity.grade,
      semester: input.identity.semester, examType: input.identity.examType,
      subject: input.subject ? cut(input.subject, L.subject) : null, textbook: input.textbook,
      sourceId: examSourceId(input.identity, input.subject),
    },
    pages: input.pages,
    passages,
    problems,
    warnings: [...ocr, ...warnings, ...marksDifferSummary(problems, warnings)],
  };
}
