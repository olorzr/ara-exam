/**
 * 사진 경로의 '한 주인 읽기' — 문항·지문마다 읽기 **하나**를 골라 그대로 쓰고, 다른 묶음의 읽기는 견주기만 한다(순수 함수, 코덱스 18R).
 *
 * 16·17R 은 겹쳐 읽은 읽기들을 칸마다 '가장 온전한 것' 으로 갈아 끼웠다 — 선지 칸·그림·표·지문 연결을 따로 고르다 보니
 * 서로 다른 읽기의 조각이 섞였고(같은 그림 두 번, 표가 문단으로, 다른 지문에 붙음) 교정이 본 글과 교정을 붙인 글이 갈렸다.
 * 이제 규칙은 셋뿐이다:
 *  - **주인 묶음**: 그 문항·지문이 걸친 쪽(시작~끝, 모든 읽기의 쪽·그림 쪽)을 **모두 함께 본** 가장 앞 묶음 가운데 그것을 읽은 묶음.
 *    그런 묶음이 없으면 막는다(`span_unseen`).
 *  - **그대로 쓴다**: 주인 읽기의 글·꾸밈·표·선지·그림 자리·지문 연결·잘림 표시. 다른 읽기에서 칸을 가져오지 않는다.
 *    (작품·영역·단원 같은 분류 칸만 공용 병합 그대로 — 글이 아니다.) 주인 읽기 안에 같은 자리 그림이 둘이면 막는다(`figure_duplicate`).
 *  - **견주기만 한다**: 다른 묶음의 읽기는 모두 주인 읽기에 **들어 있어야** 한다 — 글(꾸밈·표 칸·줄바꿈·문단 경계까지, `reading-marks.ts`),
 *    선지 수와 칸마다 글, 그림은 **자리표시자 차례대로** 같은 자리(`figuresCovered` — 두 그림의 순서가 바뀐 읽기는 같은 그림 둘이어도
 *    막는다, 코덱스 20R), 그림 자리표시자의 **글 속 자리와 어느 그림인지**(`toReading` 의 그림 글자, 코덱스 21R), 지문 연결.
 *    아니면 막는다(`reading_conflict`). 그림·항목이 묶음이 안 본 쪽을 가리키면 견주지 않고 늘 막는다(`item-flags.ts`, 코덱스 24R).
 * 묶음마다 따로 합친 결과(한 묶음 안의 이어짐만 붙인다)가 그 묶음의 읽기다. 교정(proof-steps)과 초안(assemble)이 **같은 이 결과**를 쓴다.
 * 묶음 하나를 합칠 때 쪽 조각은 **견주지 않고 쪽 차례대로 그대로 이어 붙인다**(`concatContinuations`, 코덱스 20R — 겹침을 짐작해 버리면
 * 다음 쪽에서 되풀이되는 후렴이 사라졌다). 지문은 셋을 더 본다:
 *  - `passage_fragment_lost`: 주인 지문이 주인 묶음 조각들을 **이은 것과 자리까지 똑같아야** 하고(있기만 하면 되는 검사는 앞에 한 번 나온
 *    같은 줄로 통과했다, 코덱스 20R), 다른 묶음의 조각 읽기는 꾸밈·표 모양까지 그대로 들어 있어야 한다(코덱스 19R).
 *  - `passage_boundary_repeat`: 다음 조각이 앞 조각의 마지막 줄·문장으로 시작한다(`passage-boundary.ts` — 되풀이된 인쇄인지 겹쳐 읽은 것인지
 *    못 가른다. 잘라 내지 않고 선생님이 본다).
 *  - `passage_open`: 다음 쪽으로 이어진다는데 이어지는 글이 없다.
 */
import { mergeOcrDrafts, type FigureRegion, type MergeResult, type PassageDraft, type ProblemDraft } from '@/lib/problem-ocr/merge';
import { sameRegion } from './figure-need';
import { block, passageChecks, problemChecks, type OwnerBatch, type Slot } from './owner-checks';
import { containsReading, toReading } from '@/lib/problem-ocr/reading-marks';
import { WORK_CANDIDATES_MAX, type AutoIngestWarning } from './types';

export type { OwnerBatch } from './owner-checks';

/** 교정과 초안이 함께 쓰는 바탕 */
export interface PhotoBase {
  /** 공용 병합의 틀(id·차례·분류) 위에 주인 읽기를 그대로 얹은 결과 */
  merged: MergeResult;
  /** 막는 경고(span_unseen · reading_conflict · figure_duplicate) */
  warnings: AutoIngestWarning[];
}

/** 묶음 하나의 읽기 — 그 묶음만 합친 결과와 합친 id ↔ 묶음 안 id */
interface BatchReading {
  local: MergeResult;
  /** 합친 id → 이 묶음 안 id들 */
  byFull: Map<string, Set<string>>;
  /** 이 묶음 안 id → 합친 id들 */
  toFull: Map<string, Set<string>>;
}

function add(map: Map<string, Set<string>>, key: string, value: string): void {
  map.set(key, (map.get(key) ?? new Set()).add(value));
}

function batchReading(batch: OwnerBatch, fullIds: ReadonlyMap<string, string> | undefined): BatchReading {
  let n = 0;
  const local = mergeOcrDrafts([{ draft: batch.draft, pages: batch.pages }],
    { newId: () => `own-${(n += 1)}`, maxWorks: WORK_CANDIDATES_MAX, strictContainment: true, concatContinuations: true });
  const byFull = new Map<string, Set<string>>();
  const toFull = new Map<string, Set<string>>();
  for (const item of batch.draft.items) {
    const lid = local.refIds?.[0]?.get(item.ref);
    const fid = fullIds?.get(item.ref);
    if (!lid || !fid) continue;
    add(byFull, fid, lid);
    add(toFull, lid, fid);
  }
  return { local, byFull, toFull };
}

/** 묶음 안 id 하나가 가리키는 합친 id — 하나로 정해지지 않으면 undefined */
function fullOf(r: BatchReading, lid: string): string | undefined {
  const ids = r.toFull.get(lid);
  return ids && ids.size === 1 ? [...ids][0] : undefined;
}

/** 이 묶음의 그 주인 읽기 — 없으면 null, 하나로 정해지지 않으면 'ambiguous' */
function readingOf(r: BatchReading, slot: Slot): ProblemDraft | PassageDraft | null | 'ambiguous' {
  const lids = r.byFull.get(slot.draft.id);
  if (!lids) return null;
  const [lid] = [...lids];
  if (lids.size !== 1 || fullOf(r, lid) !== slot.draft.id) return 'ambiguous';
  const list: Array<ProblemDraft | PassageDraft> = slot.kind === 'problem' ? r.local.problems : r.local.passages;
  return list.find((x) => x.id === lid) ?? 'ambiguous';
}

/**
 * 주인이 걸친 쪽 — 모든 묶음의 그 주인 항목의 쪽·그림 쪽·그림 자리 쪽.
 * @param id - 합친 id
 * @param batches - 묶음
 * @param refIds - 묶음마다 ref → 합친 id
 * @returns [시작, 끝] 또는 null
 */
export function slotSpan(id: string, batches: readonly OwnerBatch[], refIds: readonly Map<string, string>[]): [number, number] | null {
  const pages = batches.flatMap((b, i) => b.draft.items.filter((it) => refIds[i]?.get(it.ref) === id)
    .flatMap((it) => [it.page, ...it.figures.map((f) => f.page), ...(it.figure_need ?? [])]));
  return pages.length > 0 ? [Math.min(...pages), Math.max(...pages)] : null;
}

/**
 * 주인 묶음 — 걸친 쪽을 모두 함께 본 가장 앞 묶음 가운데 그것을 읽은 묶음.
 * @param span - 걸친 쪽
 * @param batches - 묶음
 * @param hasReading - 묶음 차례 → 그 묶음이 읽었는가
 * @returns 묶음 차례, 없으면 -1
 */
export function ownerBatch(span: [number, number], batches: readonly OwnerBatch[], hasReading: (i: number) => boolean): number {
  return batches.findIndex((b, i) => hasReading(i)
    && Array.from({ length: span[1] - span[0] + 1 }, (_, k) => span[0] + k).every((p) => b.pages.includes(p)));
}

/**
 * 그림을 본문 자리표시자 차례로 늘어놓는다 — `data-figure="n"` 이 나오는 차례대로 n번째 그림, 자리표시자가 없는 그림은 맨 뒤에 목록 차례로.
 * @param html - 본문(문항은 발문 + 선지)
 * @param figures - 그림 목록
 * @returns 자리 차례의 그림
 */
export function figuresInOrder(html: string, figures: readonly FigureRegion[]): FigureRegion[] {
  const used = new Set<number>();
  for (const m of html.matchAll(/data-figure\s*=\s*["']?(\d+)/gi)) {
    const k = Number(m[1]) - 1;
    if (k >= 0 && k < figures.length) used.add(k);
  }
  return [...used, ...figures.keys()].filter((k, i, all) => all.indexOf(k) === i).map((k) => figures[k]);
}

/**
 * 다른 읽기의 그림이 **자리 차례 그대로** 주인 그림에 들어 있는가 — 차례대로 같은 자리의 주인 그림이 뒤로만 이어져야 한다
 * (바로 앞과 같은 자리를 또 낸 것은 하나로 센다). 두 그림의 짝이 바뀐 읽기는 막힌다(코덱스 20R).
 * @param owner - 주인 읽기의 그림(자리 차례)
 * @param other - 다른 읽기의 그림(자리 차례)
 * @returns 모두 차례대로 짝이 있으면 true
 */
export function figuresCovered(owner: readonly FigureRegion[], other: readonly FigureRegion[]): boolean {
  const same = (a: FigureRegion, b: FigureRegion) => a.page === b.page && sameRegion(a.box, b.box);
  let at = -1;
  return other.every((f, i) => {
    if (i > 0 && same(f, other[i - 1]) && at >= 0) return true;
    at = owner.findIndex((o, k) => k > at && same(o, f));
    return at >= 0;
  });
}

/** 읽기의 본문 — 문항은 발문 + 선지 */
function bodyOf(r: ProblemDraft | PassageDraft): string {
  return 'html' in r ? r.html : [r.stem_html, ...r.choices].join('\n');
}

/**
 * 한 읽기 안에 같은 자리 그림이 둘 있는가.
 * @param figures - 그림
 * @returns 있으면 true
 */
export function hasDuplicateFigure(figures: readonly FigureRegion[]): boolean {
  return figures.some((f, i) => figures.slice(i + 1).some((g) => g.page === f.page && sameRegion(f.box, g.box)));
}

const sameFigure = (a: FigureRegion, b: FigureRegion) => a.page === b.page && sameRegion(a.box, b.box);
/** 그림 이름 글자 — 주인 그림 차례마다 하나, 모르는 그림은 주인·다른 읽기가 서로 다른 글자 */
const figureChar = (k: number, unknown: string) => (k >= 0 ? String.fromCharCode(0xe000 + k) : unknown);

/** 자리표시자 번호 → 그림 이름(주인 그림 차례). 다른 읽기는 같은 자리의 주인 그림 차례로(코덱스 21R) */
function figureIds(owner: readonly FigureRegion[], mine: readonly FigureRegion[], isOwner: boolean): (n: number) => string {
  return (n) => {
    const f = mine[n - 1];
    if (!f) return isOwner ? '\uf8fe' : '\uf8ff';
    return figureChar(isOwner ? n - 1 : owner.findIndex((o) => sameFigure(o, f)), '\uf8ff');
  };
}

/** 다른 읽기가 주인 읽기에 들어 있는가 — 그림은 글 속 자리·어느 그림인지까지(지문 연결은 합친 id 로) */
function contained(slot: Slot, owner: ProblemDraft | PassageDraft, other: ProblemDraft | PassageDraft, link: (o: ProblemDraft) => string | null | undefined, ownerLink: string | null | undefined): boolean {
  if (!figuresCovered(figuresInOrder(bodyOf(owner), owner.figures), figuresInOrder(bodyOf(other), other.figures))) return false;
  const mineId = figureIds(owner.figures, owner.figures, true);
  const theirId = figureIds(owner.figures, other.figures, false);
  const holds = (big: string, small: string) => containsReading(toReading(big, mineId), toReading(small, theirId));
  if (slot.kind === 'passage') return holds((owner as PassageDraft).html, (other as PassageDraft).html);
  const o = owner as ProblemDraft;
  const r = other as ProblemDraft;
  // 유형이 다르면 같은 문항이라도 막는다 — 채점·정답 채우기가 갈린다(코덱스 22R)
  if (r.question_type !== o.question_type) return false;
  if (!holds(o.stem_html, r.stem_html) || r.choices.length > o.choices.length) return false;
  if (!r.choices.every((c, k) => holds(o.choices[k], c))) return false;
  const theirs = link(r);
  return theirs === null || (theirs !== undefined && theirs === ownerLink);
}

function adoptProblem(q: ProblemDraft, o: ProblemDraft, passageId: string | null): void {
  Object.assign(q, {
    passage_id: passageId, question_type: o.question_type, stem_html: o.stem_html, choices: [...o.choices],
    page_no: o.page_no, box: o.box, has_figure: o.has_figure, figures: o.figures.map((f) => ({ ...f })),
  });
  if (o.essay_section) q.essay_section = true; else delete q.essay_section;
  if (o.truncated) q.truncated = true; else delete q.truncated;
}

function adoptPassage(p: PassageDraft, o: PassageDraft): void {
  Object.assign(p, {
    label: o.label, html: o.html, page_no: o.page_no, box: o.box, has_figure: o.has_figure, figures: o.figures.map((f) => ({ ...f })),
    lastPage: o.lastPage, open: o.open, pageSpan: o.pageSpan,
  });
  if (o.truncated) p.truncated = true; else delete p.truncated;
}

/** 주인 하나를 정하고 그대로 얹은 뒤 다른 읽기를 견준다 */
function settleSlot(slot: Slot, batches: readonly OwnerBatch[], readings: readonly BatchReading[], refIds: readonly Map<string, string>[]): AutoIngestWarning[] {
  const each = readings.map((r) => readingOf(r, slot));
  if (each.includes('ambiguous')) return [block('reading_conflict', slot, '을 한 묶음이 둘로 나눠 읽거나 둘을 하나로 읽어 어느 쪽이 맞는지 시험지를 봐야 해요.')];
  const span = slotSpan(slot.draft.id, batches, refIds);
  const at = span ? ownerBatch(span, batches, (i) => each[i] !== null) : -1;
  if (!span || at < 0) {
    const pages = span ? `${span[0]}~${span[1]}쪽` : '여러 쪽';
    return [block('span_unseen', slot, `이 ${pages}에 걸쳐 있는데 그 쪽을 모두 함께 본 읽기가 없어 온전한지 확인할 수 없어요.`)];
  }
  const owner = each[at] as ProblemDraft | PassageDraft;
  const link = (i: number) => (q: ProblemDraft) => (q.passage_id ? fullOf(readings[i], q.passage_id) : null);
  const ownerLink = slot.kind === 'problem' ? link(at)(owner as ProblemDraft) : null;
  const out: AutoIngestWarning[] = [];
  if (ownerLink === undefined) out.push(block('reading_conflict', slot, '이 어느 지문에 딸렸는지 하나로 정해지지 않아요.'));
  if (hasDuplicateFigure(owner.figures)) out.push(block('figure_duplicate', slot, '에서 같은 자리를 그림 둘로 잘라 냈어요(한 그림을 두 번 읽었거나 다른 그림을 놓쳤어요).'));
  const clash = each.some((r, i) => i !== at && r !== null && !contained(slot, owner, r as ProblemDraft | PassageDraft, link(i), ownerLink));
  if (clash) out.push(block('reading_conflict', slot, '을 겹쳐 읽은 두 읽기가 서로 달라 어느 쪽이 맞는지 시험지를 봐야 해요.'));
  if (slot.kind === 'passage') out.push(...passageChecks(slot, owner as PassageDraft, at, batches, refIds));
  else out.push(...problemChecks(slot, owner as ProblemDraft, at, batches, refIds));
  if (slot.kind === 'problem') adoptProblem(slot.draft, owner as ProblemDraft, ownerLink ?? null);
  else adoptPassage(slot.draft, owner as PassageDraft);
  return out;
}

/**
 * 교정과 초안의 바탕 — 공용 병합으로 id·차례를 정하고, 주인마다 한 묶음의 읽기를 그대로 얹는다.
 * @param batches - 묶음(입력 차례 = 쪽 차례)
 * @param newId - id 만들기(시험용)
 * @returns 바탕과 막는 경고
 */
export function photoBase(batches: readonly OwnerBatch[], newId?: () => string): PhotoBase {
  // 작품 후보는 16편까지 — 동의어 합치기·8편 자르기는 서버가 한다(코덱스 6R)
  const merged = mergeOcrDrafts(batches.map((b) => ({ draft: b.draft, pages: b.pages })),
    { newId, maxWorks: WORK_CANDIDATES_MAX, strictContainment: true });
  const refIds = merged.refIds ?? [];
  const readings = batches.map((b, i) => batchReading(b, refIds[i]));
  const slots: Slot[] = [
    ...merged.passages.map((draft) => ({ kind: 'passage' as const, draft })),
    ...merged.problems.map((draft) => ({ kind: 'problem' as const, draft })),
  ];
  return { merged, warnings: slots.flatMap((slot) => settleSlot(slot, batches, readings, refIds)) };
}
