/**
 * 사진 경로의 '한 주인 읽기' — 문항·지문마다 읽기 **하나**를 골라 그대로 쓰고, 다른 묶음의 읽기는 견주기만 한다(순수 함수, 코덱스 18R).
 *
 * 16·17R 은 겹쳐 읽은 읽기들을 칸마다 '가장 온전한 것' 으로 갈아 끼웠다 — 선지 칸·그림·표·지문 연결을 따로 고르다 보니
 * 서로 다른 읽기의 조각이 섞였고(같은 그림 두 번, 표가 문단으로, 다른 지문에 붙음) 교정이 본 글과 교정을 붙인 글이 갈렸다.
 * 이제 규칙은 셋뿐이다:
 *  - **주인 묶음**: 그 문항·지문이 걸친 쪽(시작~끝, 모든 읽기의 쪽·그림 쪽)을 **모두 함께 본** 가장 앞 묶음 가운데 그것을 읽은 묶음.
 *    그런 묶음이 없으면 알린다(`span_unseen`).
 *  - **그대로 쓴다**: 주인 읽기의 글·꾸밈·표·선지·그림 자리·지문 연결·잘림 표시. 다른 읽기에서 칸을 가져오지 않는다.
 *    (작품·영역·단원 같은 분류 칸만 공용 병합 그대로 — 글이 아니다.) 주인 읽기 안에 같은 자리 그림이 둘이면 알린다(`figure_duplicate`).
 *  - **견주기만 한다**: 다른 묶음의 읽기와 다른 곳을 모아(`reading-diffs.ts`) 교정까지 마친 초안을 본 뒤 **두 읽기를 함께** 보여 준다
 *    (`reading_conflict`). 표기만 다른 것(띄어쓰기·꺾쇠·빈칸 길이·굵게)은 같게 본다.
 *
 * ⚠️ **막지 않는다**(원장님 결정 2026-12-23 — "왜 잠그는거임"). 여기서 나는 경고는 모두 '확인' 이고, 선생님이 시험지와 견줘 화면에서 고친다.
 * 묶음마다 따로 합친 결과(한 묶음 안의 이어짐만 붙인다)가 그 묶음의 읽기다. 교정(proof-steps)과 초안(assemble)이 **같은 이 결과**를 쓴다.
 * 묶음 하나를 합칠 때 쪽 조각은 **견주지 않고 쪽 차례대로 그대로 이어 붙인다**(`concatContinuations`, 코덱스 20R — 겹침을 짐작해 버리면
 * 다음 쪽에서 되풀이되는 후렴이 사라졌다). 지문·문항마다의 나머지 검사는 `owner-checks.ts` 에 있다.
 */
import { mergeOcrDrafts, type FigureRegion, type MergeResult, type PassageDraft, type ProblemDraft } from '@/lib/problem-ocr/merge';
import { sameRegion } from './figure-need';
import { labelConflicts, looseHeads, lostParts, withSharedLabels } from './loose-heads';
import { notice, passageChecks, problemChecks, type OwnerBatch, type Slot } from './owner-checks';
import { labelPair, withoutJoinNotes } from './photo-labels';
import { passageDiff, problemDiff, type ReadingDiff } from './reading-diffs';
import { twinProblems } from './twin-problems';
import { WORK_CANDIDATES_MAX, type AutoIngestWarning } from './types';

export type { OwnerBatch } from './owner-checks';

/** 교정과 초안이 함께 쓰는 바탕 */
export interface PhotoBase {
  /** 공용 병합의 틀(id·차례·분류) 위에 주인 읽기를 그대로 얹은 결과 */
  merged: MergeResult;
  /** 확인 경고(span_unseen · figure_duplicate · 지문 이어짐 …) */
  warnings: AutoIngestWarning[];
  /** 다른 읽기와 다른 곳 — 교정까지 마친 초안을 본 뒤 글로 짓는다(readingDiffWarnings) */
  diffs: ReadingDiff[];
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
 * 끝을 한 쪽 넓힌 걸친 쪽 — 마지막 쪽에서 끝난 묶음이 '다음 쪽으로 이어진다' 고 읽었을 때만. 넓히지 않으면 앞부분만 본 묶음이
 * 주인이 되어 뒤 작품이 잘렸다(시험 운전 현대고 7~9번 지문, 2026-12-23).
 * @param id - 합친 id
 * @param span - 읽힌 쪽
 * @param batches - 묶음
 * @param refIds - 묶음마다 ref → 합친 id
 * @returns 넓힌 쪽(이어짐이 없으면 그대로)
 */
export function openEnd(id: string, span: [number, number], batches: readonly OwnerBatch[], refIds: readonly Map<string, string>[]): [number, number] {
  const open = batches.some((b, i) => b.pages.at(-1) === span[1]
    && b.draft.items.some((it) => refIds[i]?.get(it.ref) === id && it.continues && it.page === span[1]));
  return open ? [span[0], span[1] + 1] : span;
}

/** 걸친 쪽 후보를 차례로 대 보아 주인 묶음이 있는 첫 후보 — 없으면 마지막 후보와 -1 */
function findOwner(spans: Array<[number, number]> | null, batches: readonly OwnerBatch[], hasReading: (i: number) => boolean): { span: [number, number] | null; at: number } {
  for (const span of spans ?? []) {
    const at = ownerBatch(span, batches, hasReading);
    if (at >= 0) return { span, at };
  }
  return { span: spans?.at(-1) ?? null, at: -1 };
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

/** 다른 읽기 하나를 주인 읽기와 견준다 — 다른 읽기의 묶음이 못 본 쪽의 글은 다른 것이 아니다 */
function diffOf(slot: Slot, owner: ProblemDraft | PassageDraft, other: ProblemDraft | PassageDraft, span: [number, number], pages: readonly number[], links: { owner: string | null | undefined; other: string | null | undefined; sawOwner: boolean }): ReadingDiff {
  const free = { freeStart: !pages.includes(span[0]), freeEnd: !pages.includes(span[1]) };
  const diff = slot.kind === 'passage'
    ? passageDiff(owner as PassageDraft, other as PassageDraft, free)
    : problemDiff(owner as ProblemDraft, other as ProblemDraft, free);
  const notes = [...diff.notes];
  const [mine, theirs] = [figuresInOrder(bodyOf(owner), owner.figures), figuresInOrder(bodyOf(other), other.figures)];
  // 거꾸로도 본다 — 다른 읽기가 본 쪽인데 주인에게만 있는 그림은 옆 문항의 것일 수 있다
  if (!figuresCovered(mine, theirs) || !figuresCovered(theirs, mine.filter((f) => pages.includes(f.page)))) {
    notes.push('그림의 자리나 차례를 두 읽기가 다르게 읽었어요. 그림이 맞는지 봐 주세요.');
  }
  // 다른 읽기에 지문이 안 딸린 것은 그 묶음이 지문을 못 봤으면 다른 것이 아니다 — 그 지문을 읽고도 안 붙였으면 알린다
  if ((links.other || links.sawOwner) && links.other !== links.owner) notes.push('딸린 지문을 두 읽기가 다르게 읽었어요. 맞는 지문인지 봐 주세요.');
  return { id: slot.draft.id, texts: diff.texts, notes };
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

/** 자리 하나의 결과 */
interface Settled { warnings: AutoIngestWarning[]; diffs: ReadingDiff[] }

/** 주인 하나를 정하고 그대로 얹은 뒤 다른 읽기를 견준다 */
function settleSlot(slot: Slot, batches: readonly OwnerBatch[], readings: readonly BatchReading[], refIds: readonly Map<string, string>[]): Settled {
  const each = readings.map((r) => readingOf(r, slot));
  if (each.includes('ambiguous')) {
    return { warnings: [notice('reading_conflict', slot, '한 번은 하나로, 한 번은 둘로 나눠 읽었어요. 빠지거나 겹친 글이 없는지 봐 주세요.')], diffs: [] };
  }
  const seen = slotSpan(slot.draft.id, batches, refIds);
  // 다음 쪽으로 이어진다고 읽혔으면 그 쪽까지 함께 본 묶음을 먼저 찾는다 — 없으면 읽힌 쪽만으로
  const { span, at } = findOwner(seen && [openEnd(slot.draft.id, seen, batches, refIds), seen], batches, (i) => each[i] !== null);
  if (!span || at < 0) {
    const pages = span ? `${span[0]}~${span[1]}쪽` : '여러 쪽';
    return { warnings: [notice('span_unseen', slot, `${pages}에 걸쳐 있어 나눠 읽었어요. 이어지는 곳에 빠지거나 겹친 글이 없는지 봐 주세요.`)], diffs: [] };
  }
  const owner = each[at] as ProblemDraft | PassageDraft;
  const link = (i: number, q: ProblemDraft | PassageDraft) => ('passage_id' in q && q.passage_id ? fullOf(readings[i], q.passage_id) : null);
  const ownerLink = link(at, owner);
  const warnings: AutoIngestWarning[] = [];
  if (ownerLink === undefined) warnings.push(notice('reading_conflict', slot, '어느 지문에 딸렸는지 정하지 못했어요. 딸린 지문을 골라 주세요.'));
  if (hasDuplicateFigure(owner.figures)) warnings.push(notice('figure_duplicate', slot, '같은 자리를 그림 둘로 잘라 냈어요. 그림이 맞는지 봐 주세요.'));
  const diffs = each.flatMap((r, i) => (i === at || r === null || r === 'ambiguous' ? []
    : [diffOf(slot, owner, r, span, batches[i].pages, { owner: ownerLink, other: link(i, r), sawOwner: !!ownerLink && [...refIds[i].values()].includes(ownerLink) })]));
  if (slot.kind === 'passage') {
    warnings.push(...passageChecks(slot, owner as PassageDraft, at, batches, refIds));
    adoptPassage(slot.draft, owner as PassageDraft);
  } else {
    warnings.push(...problemChecks(slot, owner as ProblemDraft, at, batches, refIds));
    adoptProblem(slot.draft, owner as ProblemDraft, ownerLink ?? null);
  }
  return { warnings, diffs };
}

/**
 * 교정과 초안의 바탕 — 공용 병합으로 id·차례를 정하고, 주인마다 한 묶음의 읽기를 그대로 얹는다.
 * @param input - 묶음(입력 차례 = 쪽 차례)
 * @param newId - id 만들기(시험용)
 * @returns 바탕 · 확인 경고 · 다른 읽기와 다른 곳
 */
export function photoBase(input: readonly OwnerBatch[], newId?: () => string): PhotoBase {
  const batches = withSharedLabels(input);
  // 작품 후보는 16편까지 — 동의어 합치기·8편 자르기는 서버가 한다(코덱스 6R)
  const merged = mergeOcrDrafts(batches.map((b) => ({ draft: b.draft, pages: b.pages })),
    { newId, maxWorks: WORK_CANDIDATES_MAX, strictContainment: true, headOf: looseHeads(batches) });
  merged.warnings = withoutJoinNotes(merged.warnings);
  const refIds = merged.refIds ?? [];
  const readings = batches.map((b, i) => batchReading(b, refIds[i]));
  const slots: Slot[] = [
    ...merged.passages.map((draft) => ({ kind: 'passage' as const, draft })),
    ...merged.problems.map((draft) => ({ kind: 'problem' as const, draft })),
  ];
  const settled = slots.map((slot) => settleSlot(slot, batches, readings, refIds));
  const labels = labelConflicts(input, refIds);
  const labelNotes = slots.flatMap((slot) => {
    const both = labels.get(slot.draft.id);
    const pair = both && labelPair(...both);
    return pair ? [notice('reading_conflict', slot, `머리글을 두 번 읽은 글이 달라요. 맞는 쪽을 봐 주세요 — '${pair[0]}' ↔ '${pair[1]}'`)] : [];
  });
  const parts = lostParts(input, refIds, merged.passages);
  const partNotes = slots.flatMap((slot) => {
    const lost = parts.get(slot.draft.id);
    return lost ? [notice('part_missing', slot, `머리글이 가리키는 ${lost.join('·')} 가 본문에 안 보여요. 빠진 작품이 없는지 봐 주세요.`)] : [];
  });
  return { merged, warnings: [...settled.flatMap((s) => s.warnings), ...labelNotes, ...partNotes, ...twinProblems(merged.problems, refIds)], diffs: settled.flatMap((s) => s.diffs) };
}
