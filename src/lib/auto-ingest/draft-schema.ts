/**
 * 초안(draft) 엄격 검사 — sql/145 auto_ingest_draft_error 의 거울. 둘은 같은 코드를 같은 차례로 낸다.
 * 모르는 열쇠는 거절하고, null 이 될 수 있는 칸도 열쇠는 반드시 있어야 한다.
 */
import {
  ANSWER_SOURCES, DRAFT_LIMITS, DRAFT_QUESTION_TYPES, WARNING_LEVELS, WARNING_TARGET_KINDS, WORK_CANDIDATES_MAX,
  type AutoIngestDraft, type DraftErrorPart, type DraftPassage, type DraftProblem, type JobIdentity,
} from './types';
import { splitWorkTitles, workTitleKey } from '@/lib/problem-bank/work-title';
import { UUID_RE, figuresOk, keysOk, nullOr, numIn, pointsIn, strIn, strsIn } from './json-guards';
import { problemSlotKey } from './problem-slot';

/** parseDraft 결과 */
export type DraftParseResult = { ok: true; draft: AutoIngestDraft } | { ok: false; part: DraftErrorPart };

const L = DRAFT_LIMITS;
const KEY_RE = /^[A-Za-z0-9_-]+$/;
/** 은행이 작품명을 가르는 글자(sql/33 split_work_titles 의 [·•・]) */
const WORK_SEPARATOR_RE = /[·•・]/;
const ANSWER_RE = /^([1-5](,[1-5])*|[1-5]or[1-5])$/;
const DRAFT_KEYS = ['version', 'source', 'pages', 'passages', 'problems', 'warnings'];
const SOURCE_KEYS = ['school', 'year', 'grade', 'semester', 'examType', 'subject', 'textbook', 'sourceId'];
const PASSAGE_KEYS = ['id', 'key', 'order', 'label', 'html', 'pageNo', 'areaPath', 'works', 'figures'];
const PROBLEM_KEYS = ['id', 'number', 'passageKey', 'type', 'html', 'choices', 'answer', 'answerSource',
  'points', 'areaPath', 'pageNo', 'figures', 'workTitles'];
/** 문항의 선택 칸 — 인쇄된 서술형 구역(코덱스 12R, 옛 초안엔 없다) */
const PROBLEM_OPTIONAL_KEYS = ['essaySection'];

const oneOf = <T extends string>(list: readonly T[]) => (v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);
const isKey = (v: unknown): v is string => strIn(v, 1, L.key, KEY_RE);

/** 출처 모양(+ 정체가 주어지면 같아야 한다 — 학교·학년도·학년·학기·시험) */
function sourceOk(s: unknown, identity?: JobIdentity): boolean {
  if (!keysOk(s, SOURCE_KEYS)) return false;
  const shape = strIn(s.school, 1, L.school) && strIn(s.grade, 2, 2) && strIn(s.examType, 2, 2)
    && numIn(s.year, 2000, 2100, true) && numIn(s.semester, 1, 2, true)
    && nullOr(s.subject, (v): v is string => strIn(v, 1, L.subject))
    && nullOr(s.textbook, (v): v is string => strIn(v, 1, L.textbook))
    && strIn(s.sourceId, 36, 36, UUID_RE);
  if (!shape || identity === undefined) return shape;
  return s.school === identity.schoolName && s.year === identity.year && s.grade === identity.grade
    && s.semester === identity.semester && s.examType === identity.examType;
}

function pagesOk(p: unknown): boolean {
  if (!Array.isArray(p) || p.length < 1 || p.length > L.pages) return false;
  return p.every((e, i) => keysOk(e, ['n', 'width', 'height']) && numIn(e.n, i + 1, i + 1, true)
    && numIn(e.width, 1, L.pageSide, true) && numIn(e.height, 1, L.pageSide, true));
}

function worksOk(w: unknown, max: number): boolean {
  if (!Array.isArray(w) || w.length > max) return false;
  return w.every((x) => keysOk(x, ['label', 'title', 'author']) && strIn(x.label, 0, L.workLabel)
    && strIn(x.title, 1, L.workTitle) && strIn(x.author, 0, L.workAuthor));
}

/** 지문 하나 — maxWorks 는 작품 수 상한(기본 은행 8편, 서버가 합치는 파이프라인 초안은 전사 후보 16편) */
export function passageOk(p: unknown, pages: number, maxWorks: number = L.works): p is DraftPassage {
  return keysOk(p, PASSAGE_KEYS) && strIn(p.id, 36, 36, UUID_RE) && isKey(p.key)
    && numIn(p.order, 0, L.order, true) && strIn(p.label, 0, L.label) && strIn(p.html, 1, L.html)
    && numIn(p.pageNo, 1, pages, true) && strsIn(p.areaPath, L.areaPath, 1, L.areaSegment)
    && figuresOk(p.figures, pages) && worksOk(p.works, maxWorks);
}

/**
 * 객관식 정답의 번호가 모두 선지 수 이하인가(sql/145 problem_ok 와 같은 규칙).
 * @param answer - 정답 글('2' · '1, 3')
 * @param choices - 선지 수
 * @returns 모두 이하면 true
 */
export function answerWithinChoices(answer: string, choices: number): boolean {
  return [...answer.matchAll(/[1-5]/g)].every((m) => Number(m[0]) <= choices);
}

/**
 * 문항 하나 — 객관식은 선지 2~5개·정답 꼴(번호마다 선지 수 이하), 그 밖은 선지 없음. 정답 null ⇔ 근거 '비움'.
 * maxWorkTitles 는 작품 제목 수 상한(기본 8, 서버가 합치는 파이프라인 초안은 16)
 */
export function problemOk(q: unknown, pages: number, maxWorkTitles: number = L.workTitles): q is DraftProblem {
  if (!keysOk(q, [...PROBLEM_KEYS, ...PROBLEM_OPTIONAL_KEYS], PROBLEM_KEYS)) return false;
  if (q.essaySection !== undefined && typeof q.essaySection !== 'boolean') return false;
  const shape = strIn(q.id, 36, 36, UUID_RE) && numIn(q.number, 1, L.number, true) && nullOr(q.passageKey, isKey)
    && oneOf(DRAFT_QUESTION_TYPES)(q.type) && strIn(q.html, 1, L.html)
    && strsIn(q.choices, L.choices, 1, L.choiceText)
    && nullOr(q.answer, (v): v is string => strIn(v, 1, L.answer))
    && oneOf(ANSWER_SOURCES)(q.answerSource)
    && nullOr(q.points, (v): v is number => pointsIn(v, 100))
    && strsIn(q.areaPath, L.areaPath, 1, L.areaSegment) && numIn(q.pageNo, 1, pages, true)
    && figuresOk(q.figures, pages) && strsIn(q.workTitles, maxWorkTitles, 1, L.workTitle);
  if (!shape) return false;
  const choices = q.choices as string[];
  if ((q.answer === null) !== (q.answerSource === '비움')) return false;
  if (q.type !== '객관식') return choices.length === 0;
  if (choices.length < 2) return false;
  if (q.answer === null) return true;
  return ANSWER_RE.test(q.answer as string) && answerWithinChoices(q.answer as string, choices.length);
}

/** 경고 하나 — {code, level, message, target?{kind, id?, page?, label}} */
export function warningOk(w: unknown, pages: number): boolean {
  if (!keysOk(w, ['code', 'level', 'message', 'target'], ['code', 'level', 'message'])) return false;
  if (!strIn(w.code, 1, L.warningCode, /^[a-z0-9_]+$/) || !oneOf(WARNING_LEVELS)(w.level)
    || !strIn(w.message, 1, L.warningMessage)) return false;
  if (!('target' in w)) return true;
  const t = w.target;
  if (!keysOk(t, ['kind', 'id', 'page', 'label'], ['kind', 'label'])) return false;
  if (!oneOf(WARNING_TARGET_KINDS)(t.kind) || !strIn(t.label, 1, L.targetLabel)) return false;
  if ('id' in t && !strIn(t.id, 36, 36, UUID_RE)) return false;
  return !('page' in t) || numIn(t.page, 1, pages, true);
}

function listOk(v: unknown, min: number, max: number, each: (x: unknown) => boolean): boolean {
  return Array.isArray(v) && v.length >= min && v.length <= max && v.every(each);
}

const hasDuplicates = (values: unknown[]): boolean => new Set(values).size !== values.length;

/**
 * 작품명이 겹친 지문 — 한 지문 안 작품명은 하나씩이어야 한다(문항은 작품을 제목으로 가리켜, 둘이면 어느 쪽인지 모른다 — 코덱스 3R).
 * 확인 화면의 저장(PATCH)도 이것으로 거절한다 — 두 작품명을 한 번에 바꾸는 저장은 끝 모습만 보므로 된다.
 * 견주기는 은행이 저장할 모습의 열쇠다 — 은행 나누기(`splitWorkTitles`, 앞뒤 공백 정리)를 거친 조각의 `workTitleKey`(띄어쓰기·NFC·
 * 한자 괄호·옛 글자, sql/50 work_title_key 의 거울 — 코덱스 4·6R). 구분자가 든 이름은 그 전에 work_split 으로 걸린다.
 * 이것은 **미리 검사**다 — 정본은 SQL draft_error 의 work_dupes(동의어 대장의 대표 표기까지 본다). 동의어로만 같은 두 이름은
 * 여기를 지나 SQL 이 거절한다(PATCH 는 그것도 422 duplicate_work 로 돌려준다).
 * @param draft - 초안의 지문들
 * @returns 처음 겹친 지문 id, 없으면 null
 */
export function duplicateWorkPassage(draft: Pick<AutoIngestDraft, 'passages'>): string | null {
  const hit = draft.passages.find((p) => hasDuplicates(p.works.map((w) => workTitleKey(splitWorkTitles(w.title)[0] ?? w.title))));
  return hit ? hit.id : null;
}

/**
 * 은행 구분자가 든 작품명이 있는 지문 — 작품명에는 은행의 이음 기호(·•・, sql/33 split_work_titles 가 가르는 글자)가 하나도
 * 없어야 하고, 은행 규칙(`splitWorkTitles`)으로 꼭 한 작품이어야 한다. 은행은 'A · B' 를 둘로 나누고 8편에서 잘라 원래 작품이
 * 소리 없이 빠졌고(코덱스 5R), '동백꽃 ·' 처럼 한쪽이 빈 이름은 한 작품으로 갈려 지나가 저장된 이름이 초안과 달라졌다(코덱스 6R).
 * 미리 검사 — 정본은 SQL draft_error 의 work_split.
 * @param draft - 초안의 지문들
 * @returns 처음 걸린 지문 id, 없으면 null
 */
export function splitWorkPassage(draft: Pick<AutoIngestDraft, 'passages'>): string | null {
  const hit = draft.passages.find((p) => p.works.some((w) => WORK_SEPARATOR_RE.test(w.title) || splitWorkTitles(w.title).length !== 1));
  return hit ? hit.id : null;
}

/** 문항의 작품이 자기 지문 works 의 title 중에 있고 겹치지 않는가(지문이 없으면 비어 있어야 한다) */
function workTitlesOk(passages: DraftPassage[], problems: DraftProblem[]): boolean {
  const titles = new Map(passages.map((p) => [p.key, new Set(p.works.map((w) => w.title))]));
  const inPassage = problems.every((q) => {
    const own = q.passageKey === null ? undefined : titles.get(q.passageKey);
    return q.workTitles.every((t) => own?.has(t) === true);
  });
  return inPassage && problems.every((q) => !hasDuplicates(q.workTitles));
}

/**
 * 겹침·참조 — 지문·문항 id 는 서로 안 겹치고, 지문 열쇠는 유일, 문항 번호는 구역(서술형·그 밖)마다 유일,
 * 문항이 가리키는 지문은 있고, 한 지문 안 작품명은 겹치지 않고, 문항의 작품은 그 지문의 것이다
 */
function crossPart(passages: DraftPassage[], problems: DraftProblem[], serverFixesWorks: boolean): DraftErrorPart | null {
  if (hasDuplicates([...passages.map((p) => p.id), ...problems.map((q) => q.id)])) return 'ids';
  if (hasDuplicates(passages.map((p) => p.key))) return 'passage_keys';
  if (hasDuplicates(problems.map((q) => problemSlotKey(q.type, q.number, q.essaySection)))) return 'numbers';
  const keys = new Set(passages.map((p) => p.key));
  if (problems.some((q) => q.passageKey !== null && !keys.has(q.passageKey))) return 'passage_ref';
  if (!serverFixesWorks && splitWorkPassage({ passages }) !== null) return 'work_split';
  if (!serverFixesWorks && duplicateWorkPassage({ passages }) !== null) return 'work_dupes';
  if (!workTitlesOk(passages, problems)) return 'work_titles';
  return null;
}

/** 검사 선택 */
export interface DraftCheckOptions {
  /**
   * 작품명 나누기·같은 열쇠 합치기는 서버가 맞춘다(finish_draft 의 auto_ingest_canon_works — 코덱스 5R) — 파이프라인 초안은
   * work_split·work_dupes 를 여기서 거르지 않고 보낸다(거르면 같은 전사가 세 번 read_failed 로 끝났다). 작품 수 상한도
   * 전사 후보(`WORK_CANDIDATES_MAX` 16편)까지 받는다 — 동의어를 합치기 전에 8편에서 자르면 뒤 작품이 빠졌다(코덱스 6R)
   */
  serverFixesWorks?: boolean;
}

/** 어긋난 부분 이름(맞으면 null) — SQL 과 같은 차례 */
export function draftErrorPart(value: unknown, identity?: JobIdentity, opts: DraftCheckOptions = {}): DraftErrorPart | null {
  if (!keysOk(value, DRAFT_KEYS)) return 'shape';
  if (value.version !== 1) return 'version';
  if (!sourceOk(value.source, identity)) return 'source';
  if (!pagesOk(value.pages)) return 'pages';
  const pages = (value.pages as unknown[]).length;
  // 서버가 작품을 맞추는 파이프라인 초안은 전사 후보(16편)까지 — 8편 상한은 SQL canon_works 가 합친 뒤에 건다(코덱스 6R)
  const works = opts.serverFixesWorks === true ? WORK_CANDIDATES_MAX : L.works;
  const titles = opts.serverFixesWorks === true ? WORK_CANDIDATES_MAX : L.workTitles;
  if (!listOk(value.passages, 0, L.passages, (p) => passageOk(p, pages, works))) return 'passages';
  if (!listOk(value.problems, 1, L.problems, (q) => problemOk(q, pages, titles))) return 'problems';
  if (!listOk(value.warnings, 0, L.warnings, (w) => warningOk(w, pages))) return 'warnings';
  return crossPart(value.passages as DraftPassage[], value.problems as DraftProblem[], opts.serverFixesWorks === true);
}

/**
 * 초안을 엄격하게 읽는다. identity 를 주면 출처가 작업의 시험 정체와 같은지도 본다
 * (출처 id·과목을 못 바꾸는 규칙은 서버만 안다 — finish·update RPC 가 다시 본다).
 */
export function parseDraft(value: unknown, identity?: JobIdentity, opts: DraftCheckOptions = {}): DraftParseResult {
  const part = draftErrorPart(value, identity, opts);
  if (part !== null) return { ok: false, part };
  return { ok: true, draft: value as AutoIngestDraft };
}
