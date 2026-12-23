/**
 * 느슨한 글 둘의 다른 곳 찾기(순수 함수) — 편집 거리로 줄을 맞춰 다른 토막과, 글자는 같은데 표시(밑줄·첨자)가 다른 토막을 낸다.
 *
 * 다른 읽기가 걸친 쪽을 다 보지 못했으면(`freeStart`·`freeEnd`) 주인 글의 앞·뒤 남는 몫은 다른 것이 아니다 — 못 본 쪽의 글이다.
 */
import type { LooseText } from './loose-text';

/** 다른 토막 — 주인 [a0, a1) 과 다른 읽기 [b0, b1) */
export interface DiffRun { a0: number; a1: number; b0: number; b1: number; kind: 'text' | 'mark' }

/** 견줄 때 봐주는 끝 */
export interface FreeEnds { freeStart: boolean; freeEnd: boolean }

/** 줄 맞추기 칸 상한 — 넘으면 통째로 다르다고 본다(긴 지문 5천 자 둘까지) */
const MAX_CELLS = 25_000_000;
/** 이보다 가까운 토막은 하나로 */
const JOIN_GAP = 6;
/** 발문이 부정 낱말에 긋는 강조 밑줄('적절하지 않은') — 있고 없고가 뜻을 바꾸지 않는다 */
const EMPHASIS_RE = /^(?:[가-힣]{0,6}지)?(?:않은|않는|못한|못하는)(?:것)?[은을]?$|^(?:아닌|없는|틀린|잘못된|거리가먼|먼)(?:것)?[은을]?$/;

/** 강조 뒤에 물음이 곧 끝나는가('것은?'·'문장은?') — 본문의 '아무도 없는 곳이다.' 는 강조가 아니다 */
const QUESTION_TAIL_RE = /^[^.?!]{0,14}(?:\?|고르|쓰시오|찾으)/;

type Pair = [number, number];

/** 앞뒤로 같은 몫을 뺀 가운데를 편집 거리로 맞춘다 — 같은 글자의 짝(차례대로) */
function align(a: readonly string[], b: readonly string[], free: FreeEnds): Pair[] | null {
  const n = a.length;
  const m = b.length;
  if ((n + 1) * (m + 1) > MAX_CELLS) return null;
  const from = new Uint8Array((n + 1) * (m + 1));
  let prev = Uint32Array.from({ length: m + 1 }, (_, j) => j);
  let bestRow = 0;
  let best = prev[m];
  for (let i = 1; i <= n; i += 1) {
    const row = new Uint32Array(m + 1);
    row[0] = free.freeStart ? 0 : i;
    for (let j = 1; j <= m; j += 1) {
      const diag = prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      const up = prev[j] + 1;
      const left = row[j - 1] + 1;
      const min = Math.min(diag, up, left);
      row[j] = min;
      from[i * (m + 1) + j] = min === diag ? 0 : min === up ? 1 : 2;
    }
    prev = row;
    if (row[m] < best) { best = row[m]; bestRow = i; }
  }
  const pairs: Pair[] = [];
  let i = free.freeEnd ? bestRow : n;
  let j = m;
  while (i > 0 && j > 0) {
    const step = from[i * (m + 1) + j];
    if (step === 0) {
      if (a[i - 1] === b[j - 1]) pairs.push([i - 1, j - 1]);
      i -= 1; j -= 1;
    } else if (step === 1) i -= 1;
    else j -= 1;
  }
  return pairs.reverse();
}

/** 같은 글자의 짝 — 양 끝이 같으면 먼저 떼고 가운데만 맞춘다 */
function matchedPairs(a: readonly string[], b: readonly string[], free: FreeEnds): Pair[] | null {
  let head = 0;
  while (!free.freeStart && head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (!free.freeEnd && tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  const mid = align(a.slice(head, a.length - tail), b.slice(head, b.length - tail), free);
  if (mid === null) return null;
  return [
    ...Array.from({ length: head }, (_, i): Pair => [i, i]),
    ...mid.map(([i, j]): Pair => [i + head, j + head]),
    ...Array.from({ length: tail }, (_, k): Pair => [a.length - tail + k, b.length - tail + k]),
  ];
}

function textRuns(pairs: readonly Pair[], n: number, m: number, free: FreeEnds): DiffRun[] {
  const out: DiffRun[] = [];
  let a = 0;
  let b = 0;
  const edges: Pair[] = [...pairs, [n, m]];
  edges.forEach(([i, j], k) => {
    const ownerOnly = j === b;
    const skip = ownerOnly && ((k === 0 && free.freeStart) || (k === edges.length - 1 && free.freeEnd));
    if ((i > a || j > b) && !skip) {
      const prev = out.at(-1);
      if (prev && a - prev.a1 < JOIN_GAP && b - prev.b1 < JOIN_GAP) { prev.a1 = i; prev.b1 = j; } else out.push({ a0: a, a1: i, b0: b, b1: j, kind: 'text' });
    }
    a = i + 1;
    b = j + 1;
  });
  return out;
}

/** 발문의 부정 낱말에 그은 강조인가 — 발문이 '밑줄' 을 물으면 물음을 끝내는 '것은?' 앞의 부정 낱말만 */
function isEmphasis(t: LooseText, r: DiffRun): boolean {
  const run = t.chars.slice(r.a0, r.a1).join('');
  const rest = t.chars.slice(r.a1, r.a1 + 20).join('');
  if (!EMPHASIS_RE.test(run) || !QUESTION_TAIL_RE.test(rest)) return false;
  return !t.chars.join('').includes('밑줄') || /것[은을]?(?:\?|고르|쓰시오|찾으)/.test(run.slice(-2) + rest.slice(0, 5));
}

/** 문장 부호에만 걸린 표시 차이인데 옆 글자의 표시가 거기까지 뻗은 것뿐인가 — 부호에만 그은 밑줄은 무엇을 묻는지의 표시다 */
function isMarkTail(a: LooseText, b: LooseText, r: DiffRun): boolean {
  if (/[\p{L}\p{N}]/u.test(a.chars.slice(r.a0, r.a1).join(''))) return false;
  const beside = (i: number, j: number) => (a.marks[i] ?? 0) !== 0 && a.marks[i] === b.marks[j];
  return beside(r.a0 - 1, r.b0 - 1) || beside(r.a1, r.b1);
}

/** 밑줄만 다른가 — 네모·첨자는 강조로 쓰지 않는다('네모 친 말') */
const onlyUnderline = (a: LooseText, b: LooseText, r: DiffRun): boolean =>
  Array.from({ length: r.a1 - r.a0 }, (_, k) => a.marks[r.a0 + k] ^ b.marks[r.b0 + k]).every((d) => d === 1);

function markRuns(a: LooseText, b: LooseText, pairs: readonly Pair[], question: boolean): DiffRun[] {
  const out: DiffRun[] = [];
  for (const [i, j] of pairs) {
    if (a.marks[i] === b.marks[j]) continue;
    const prev = out.at(-1);
    // 표시가 바뀌는 자리에서 끊는다 — 이으면 첫 글자의 차이만 보였다('㉠ 밑줄 ↔ 네모, ㉡ 네모 ↔ 밑줄')
    const same = prev && a.marks[prev.a0] === a.marks[i] && b.marks[prev.b0] === b.marks[j];
    if (prev && same && prev.a1 === i && prev.b1 === j) { prev.a1 = i + 1; prev.b1 = j + 1; } else out.push({ a0: i, a1: i + 1, b0: j, b1: j + 1, kind: 'mark' });
  }
  return out.filter((r) => !isMarkTail(a, b, r) && !(question && onlyUnderline(a, b, r) && isEmphasis(a, r)));
}

/** 칸의 일부만 표 밖으로 풀렸을 때 — 이보다 짧으면 칸이 닫히는 자리의 표기 차이로 본다 */
const LOOSE_ROW_CHARS = 2;

/** 한쪽의 어느 표나 칸이 다른 쪽에서는 통째로 표 밖인가('상'·'×' 한 글자짜리 칸도) */
function tableLost(pairs: readonly Pair[], a: LooseText, b: LooseText): boolean {
  const lost = (mine: LooseText, theirs: LooseText, at: (p: Pair) => Pair): boolean => {
    const kept = new Map<string, boolean>();
    let outside = 0;
    for (const p of pairs) {
      const [i, j] = at(p);
      if (mine.tableAt[i] === 0) continue;
      const inside = theirs.tableAt[j] > 0;
      if (!inside) outside += 1;
      for (const key of [`표${mine.tableAt[i]}`, `칸${mine.cellAt[i]}`]) kept.set(key, (kept.get(key) ?? false) || inside);
    }
    return outside >= LOOSE_ROW_CHARS || [...kept.values()].includes(false);
  };
  return lost(a, b, (p) => p) || lost(b, a, ([i, j]) => [j, i]);
}

/** 상자 안팎이 이만큼 다르면 한 줄이 상자에서 빠진 것이다(말머리 '보기' 두어 글자는 적는 버릇) */
const BOX_MOVED_CHARS = 5;

/** 둘 다 상자로 읽었는데 담긴 글이 다른가 — 한쪽이 상자를 안 쓰고 〈보기〉 로만 적은 것은 표기 차이다 */
function boxMoved(pairs: readonly Pair[], a: LooseText, b: LooseText): boolean {
  if (!a.boxed.includes(true) || !b.boxed.includes(true)) return false;
  return pairs.filter(([i, j]) => a.boxed[i] !== b.boxed[j]).length >= BOX_MOVED_CHARS;
}

/** 앵커 사이의 자리 — 글 [from, to) 가 다른 글에서 놓이는 자리 */
export interface Placed { from: number; to: number }

/**
 * 주인 글의 토막이 고친 글의 어디인지 — 글이 같은 앞뒤에 붙들어 매 찾는다(나온 횟수로 보면 다른 문장의 같은 말과 헷갈린다).
 * @param a - 고치기 전 글자
 * @param b - 고친 글자
 * @returns 토막 → 자리(맞출 수 없이 길면 늘 null)
 */
export function placer(a: readonly string[], b: readonly string[]): (from: number, to: number) => Placed | null {
  const pairs = matchedPairs(a, b, { freeStart: false, freeEnd: false });
  return (from, to) => {
    if (pairs === null) return null;
    const left = from === 0 ? undefined : pairs.findLast(([i]) => i < from);
    const right = to >= a.length ? undefined : pairs.find(([i]) => i >= to);
    return { from: left ? left[1] + 1 : 0, to: right ? right[1] : b.length };
  };
}

/**
 * 다른 토막들(차례대로)과 한쪽만 표로 읽은 곳이 있는가.
 * @param owner - 주인 읽기
 * @param other - 다른 읽기
 * @param free - 다른 읽기가 못 본 끝
 * @param question - 문항의 발문인가(부정 낱말의 강조 밑줄을 봐준다)
 * @returns 다른 토막(같으면 빈 목록) · 표가 다른가 · 상자에 담긴 글이 다른가
 */
export function looseDiff(owner: LooseText, other: LooseText, free: FreeEnds, question = false): { runs: DiffRun[]; table: boolean; box: boolean } {
  const pairs = matchedPairs(owner.chars, other.chars, free);
  if (pairs === null) return { runs: [{ a0: 0, a1: owner.chars.length, b0: 0, b1: other.chars.length, kind: 'text' }], table: false, box: false };
  const runs = [...textRuns(pairs, owner.chars.length, other.chars.length, free), ...markRuns(owner, other, pairs, question)]
    .sort((x, y) => x.a0 - y.a0);
  return { runs, table: tableLost(pairs, owner, other), box: boxMoved(pairs, owner, other) };
}
