/**
 * 교정 고칠 곳 적용(순수 함수, 코덱스 19R).
 *
 * 규칙은 셋이다 — 애매하면 적용하지 않는다:
 *  - **원래 바탕에서 찾는다**: 고칠 곳마다 find 가 그 칸의 **처음 글**에 정확히 한 번 나와야 하고, 앞 고침이 만든 글을 다음 고침이
 *    찾지 않는다(차례대로 바꾸면 'B → C' 가 앞 고침이 새로 쓴 B 를 고쳤다). 자리가 겹치는 고침은 둘 다 건너뛴다. 자리 차례로 한 번에 바꾼다.
 *  - **띄어쓰기 고침은 교정이다**(코덱스 29R): 낱말 사이 띄어쓰기를 넣거나 빼는 고침은 지운 글자로 세지 않고 적용한다 — 바탕을 그 뒤에
 *    떠 두므로(`snapshotFidelity`) 글 지키기의 잃음이 아니라 교정으로 남는다. 읽기 견주기는 띄어쓰기를 글자로 본다.
 *  - **지우는 고침은 적용하지 않는다**: 바꾼 뒤 글자(띄어쓰기 뺌)가 `PROOF_DELETE_MAX` 넘게 줄거나, 꾸밈(밑줄·굵게·상자 …)이나
 *    표 칸이 하나라도 줄면 그 고침은 버리고 `removals` 로 센다 — 초안이 '시험지와 견줘 주세요' 경고를 낸다(assemble).
 *    교정이 조건절을 통째로 지우거나 선지의 밑줄을 걷었는데 아무 표시가 없었다. **한 칸의 고침을 다 합친 결과도 다시 본다** — 둘 이상의
 *    고침이 하나씩은 조금만 지워도 합치면 '갑과 을 모두의' 가 '을의' 가 됐다(코덱스 20R). 합친 결과가 지우면 그 칸의 고침은 하나도 적용하지 않는다.
 *  - **그림 자리는 건드리지 않는다**: `<figure data-figure>` 자리표시자를 더하거나 빼거나 번호·속성을 바꾸는 고침(합친 결과 포함)도
 *    `removals` 다 — 두 고침이 1·2번 그림 자리를 맞바꿔도 지나갔다(코덱스 20R). find·replace 에 `<figure`·`data-figure` 가 들기만 해도
 *    `removals` 다 — 자리표시자를 글 사이로 옮기는 고침을 막는다(코덱스 21R).
 *  - **고칠 곳은 가리킨 대상으로 묶는다**: 'P1' 과 'P01' 처럼 다르게 적었어도 같은 칸이면 한 묶음으로 위 검사를 함께 받는다(코덱스 21R —
 *    둘로 나뉘어 합친 삭제 검사를 비켜 갔다).
 *  - **지운 글자는 고친 자리마다 센다**(코덱스 22R): 고침 하나가 find 의 글자를 `PROOF_DELETE_MAX` 넘게 남기지 않으면(find 와
 *    replace 의 가장 긴 공통 부분열 밖 — 다른 글로 바꿔 써도 지운 것) 그 고침은 버린다. 그리고 한 칸의 고침마다 **줄어든 글자 수**
 *    (늘어난 고침은 0)를 더해 `PROOF_DELETE_MAX` 를 넘으면 그 칸의 고침은 하나도 적용하지 않는다 — 다른 고침이 글자를 늘려 전체 길이로는
 *    상쇄돼도('갑과 '·' 모두' 를 지우고 '고려하시오' 를 '차근차근 검토하시오' 로) 지운 것은 지운 것이다. 같은 길이로 바꾸는 오타 고침은 여럿이어도 된다.
 *  - **정화한 뒤도 본다**(코덱스 22R): 합친 칸을 은행이 저장할 때처럼 정화해(지문·발문 sanitizeProblemHTML, 선지 sanitizeInlineHTML)
 *    글자·꾸밈·그림 자리가 하나라도 달라지면 그 칸의 고침은 적용하지 않는다 — `<math>` 로 감싼 글이 정화에서 통째로 사라졌다.
 *  - 범위 밖(대상 없음·선지 번호 밖)·못 찾음·여러 번·겹침은 `skipped`.
 */
import { normalizeBoxAttributes } from '@/lib/box-labels';
import type { MergeResult } from '@/lib/problem-ocr/merge';
import { photoEquivalentTags } from '@/lib/problem-ocr/photo-markup';
import { sanitizeInlineHTML, sanitizeProblemHTML } from '@/lib/sanitize-problem';
import { countOccurrences, problemByTarget, type ProofEdit } from './proof';
import { identicalReading, toReading, type Reading } from '@/lib/problem-ocr/reading-marks';

/** 지우는 고침으로 볼 글자 수(띄어쓰기 뺌) — 이보다 많이 줄면 적용하지 않는다 */
export const PROOF_DELETE_MAX = 3;

/** 적용 결과 */
export interface ProofApplied {
  applied: number;
  /** 자리를 못 찾았거나(없음·여러 번) 다른 고침과 겹쳐 건너뛴 것 */
  skipped: ProofEdit[];
  /** 글·꾸밈·표 칸을 지우는 고침이라 적용하지 않은 것 */
  removals: ProofEdit[];
}

/** 고칠 칸 — `key` 는 **가리킨 대상**(지문 차례·문항 id)과 칸이라 적은 모양이 달라도 같은 칸이면 같다. `sanitize` 는 은행이 저장할 때의 정화 */
interface Field { key: string; get: () => string; set: (v: string) => void; sanitize: (v: string) => string }

const blockSanitize = (v: string): string => sanitizeProblemHTML(normalizeBoxAttributes(v));

function fieldOf(merged: Pick<MergeResult, 'passages' | 'problems'>, edit: ProofEdit): Field | null {
  if (edit.target.startsWith('P')) {
    const at = Number(edit.target.slice(1)) - 1;
    const p = edit.field === 'html' ? merged.passages[at] : undefined;
    return p ? { key: `passage:${at}`, get: () => p.html, set: (v) => { p.html = v; }, sanitize: blockSanitize } : null;
  }
  const q = problemByTarget(merged.problems, edit.target);
  if (!q) return null;
  const at = merged.problems.indexOf(q);
  if (edit.field === 'html') {
    return { key: `problem:${at}:html`, get: () => q.stem_html, set: (v) => { q.stem_html = v; }, sanitize: blockSanitize };
  }
  const k = (edit.choice ?? 0) - 1;
  return k >= 0 && k < q.choices.length
    ? { key: `problem:${at}:choice:${k}`, get: () => q.choices[k], set: (v) => { q.choices[k] = v; }, sanitize: sanitizeInlineHTML } : null;
}

/** find·replace 에 그림 자리표시자가 드는가 */
const touchesFigure = (edit: ProofEdit): boolean => /<\/?figure|data-figure/i.test(`${edit.find}\n${edit.replace}`);

/** 띄어쓰기를 뺀 글자 — 지운 글자 수는 띄어쓰기 없이 센다(띄어쓰기만 고치는 교정은 지우는 고침이 아니다, 코덱스 29R) */
const inkOf = (html: string): string => toReading(html).text.replaceAll(' ', '');

function kindCounts(r: Reading): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of r.marks) { const kind = m.slice(0, m.lastIndexOf('@')); out.set(kind, (out.get(kind) ?? 0) + 1); }
  for (const ch of r.text) if (ch < ' ') out.set(`cell:${ch.charCodeAt(0)}`, (out.get(`cell:${ch.charCodeAt(0)}`) ?? 0) + 1);
  return out;
}

/**
 * 고침이 글·꾸밈·표 칸을 지우는가.
 * @param before - 고치기 전 칸
 * @param after - 그 고침 하나만 적용한 칸
 * @returns 지우면 true
 */
export function removesContent(before: string, after: string): boolean {
  const a = toReading(before);
  const b = toReading(after);
  if (a.text.replaceAll(' ', '').length - b.text.replaceAll(' ', '').length > PROOF_DELETE_MAX) return true;
  const had = kindCounts(a);
  const has = kindCounts(b);
  return [...had].some(([kind, n]) => (has.get(kind) ?? 0) < n);
}

const figureTags = (html: string): string => (html.match(/<\/?figure\b[^>]*>/gi) ?? []).join('|');

/**
 * 고침이 그림 자리표시자(태그·번호·속성·차례)를 바꾸는가.
 * @param before - 고치기 전 칸
 * @param after - 고친 칸
 * @returns 바꾸면 true
 */
export function changesFigures(before: string, after: string): boolean {
  return figureTags(before) !== figureTags(after);
}

const unsafe = (before: string, after: string): boolean => removesContent(before, after) || changesFigures(before, after);

/** 두 글의 가장 긴 공통 부분열 길이(줄 둘만 든다) */
function lcsLength(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  let prev = new Array<number>(y.length + 1).fill(0);
  for (const ch of x) {
    const row = [0];
    for (let j = 1; j <= y.length; j++) row.push(ch === y[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], row[j - 1]));
    prev = row;
  }
  return prev[y.length];
}

/**
 * 고침 하나가 지우거나 바꿔 쓴 글자 수(띄어쓰기 뺌) — find 에 있던 글자 중 replace 에 차례대로 남지 않은 것.
 * @param find - 찾을 글
 * @param replace - 바꿀 글
 * @returns 남지 않은 글자 수
 */
export function rewrittenChars(find: string, replace: string): number {
  const before = inkOf(find);
  return [...before].length - lcsLength(before, inkOf(replace));
}

/**
 * 고침 하나가 줄인 글자 수(띄어쓰기 뺌, 늘었으면 0).
 * @param find - 찾을 글
 * @param replace - 바꿀 글
 * @returns 줄어든 글자 수
 */
export function shrunkChars(find: string, replace: string): number {
  return Math.max(0, [...inkOf(find)].length - [...inkOf(replace)].length);
}

/**
 * 정화가 칸을 바꾸는가 — 글자·꾸밈·그림 자리 중 하나라도 달라지면 true.
 * @param html - 고친 칸
 * @param sanitize - 은행이 저장할 때의 정화
 * @returns 정화에서 잃으면 true
 */
export function lostInSanitize(html: string, sanitize: (v: string) => string): boolean {
  const clean = sanitize(html);
  return !identicalReading(toReading(clean), toReading(html)) || changesFigures(html, clean);
}

interface Placed { edit: ProofEdit; at: number }

/** 한 칸의 고침들을 처음 글에 맞춰 적용한다 */
function applyField(field: Field, edits: readonly ProofEdit[], out: ProofApplied): void {
  const original = field.get();
  const placed: Placed[] = [];
  for (const edit of edits) {
    if (touchesFigure(edit)) { out.removals.push(edit); continue; }
    if (countOccurrences(original, edit.find) !== 1) { out.skipped.push(edit); continue; }
    placed.push({ edit, at: original.indexOf(edit.find) });
  }
  const overlaps = (x: Placed, y: Placed) => x !== y && x.at < y.at + y.edit.find.length && y.at < x.at + x.edit.find.length;
  const clear = placed.filter((x) => {
    if (placed.some((y) => overlaps(x, y))) { out.skipped.push(x.edit); return false; }
    const alone = original.slice(0, x.at) + x.edit.replace + original.slice(x.at + x.edit.find.length);
    if (unsafe(original, alone) || rewrittenChars(x.edit.find, x.edit.replace) > PROOF_DELETE_MAX) { out.removals.push(x.edit); return false; }
    return true;
  }).sort((x, y) => x.at - y.at);
  if (clear.length === 0) return;
  const deleted = clear.reduce((sum, x) => sum + shrunkChars(x.edit.find, x.edit.replace), 0);
  if (deleted > PROOF_DELETE_MAX) { out.removals.push(...clear.map((x) => x.edit)); return; }
  let text = '';
  let from = 0;
  // 같은 뜻의 허용 태그로 바꿔 둔다(b→strong …) — 정화가 b 를 지워 교정이 넣은 굵게가 사라지지 않게
  for (const x of clear) { text += original.slice(from, x.at) + photoEquivalentTags(x.edit.replace); from = x.at + x.edit.find.length; }
  const combined = text + original.slice(from);
  if (unsafe(original, combined) || lostInSanitize(combined, field.sanitize)) { out.removals.push(...clear.map((x) => x.edit)); return; }
  field.set(combined);
  out.applied += clear.length;
}

/**
 * 교정 목록을 바탕에 적용한다(제자리에서 고친다).
 * @param merged - 교정이 본 바탕(photoBase)
 * @param edits - 고칠 곳
 * @returns 적용·건너뜀·지우는 고침
 */
export function applyProofEdits(merged: Pick<MergeResult, 'passages' | 'problems'>, edits: readonly ProofEdit[]): ProofApplied {
  const out: ProofApplied = { applied: 0, skipped: [], removals: [] };
  const groups = new Map<string, { field: Field; edits: ProofEdit[] }>();
  for (const edit of edits) {
    const field = fieldOf(merged, edit);
    if (!field) { out.skipped.push(edit); continue; }
    const known = groups.get(field.key);
    if (known) known.edits.push(edit); else groups.set(field.key, { field, edits: [edit] });
  }
  for (const g of groups.values()) applyField(g.field, g.edits, out);
  return out;
}
