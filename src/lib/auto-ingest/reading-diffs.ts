/**
 * 겹쳐 읽은 두 읽기가 다른 곳 — 막지 않고 **두 읽기를 함께 보여 준다**(순수 함수, 원장님 결정 2026-12-23).
 *
 * 주인 읽기(`owner-readings.ts`)를 고를 때 다른 읽기와 다른 곳을 모으고, 교정까지 마친 초안을 본 뒤 글을 짓는다 — 교정이 사진을 보고
 * 다른 읽기 쪽으로 고친 곳은 이미 풀렸다(알리지 않는다). 표기만 다른 것은 `loose-text.ts` 가 같게 본다.
 */
import type { PassageDraft, ProblemDraft } from '@/lib/problem-ocr/merge';
import { ingestWarning, passageTarget, problemTarget } from './draft-warnings';
import { looseDiff, placer, type FreeEnds } from './loose-diff';
import { excerpt, looseText, type LooseText } from './loose-text';
import type { AutoIngestDraft, AutoIngestWarning, WarningTarget } from './types';

/** 글이 다른 곳 하나 */
export interface TextDiff {
  /** 'body' 발문·지문, 숫자는 선지 차례(0부터) */
  part: 'body' | number;
  kind: 'text' | 'mark';
  /** 고치기 전 주인 글과 다른 토막의 자리(둘레까지) — 교정 뒤 **그 자리**의 글을 견준다 */
  owner: LooseText;
  from: number;
  to: number;
  /** 그 자리에 다른 읽기가 읽은 글(표시 포함) */
  otherKey: string;
  ownerShown: string;
  otherShown: string;
  /** 표시가 다를 때 — 초안 쪽 표시와 다른 읽기의 표시 */
  marks?: [number, number];
}

/** 자리 하나에서 다른 읽기 하나와 다른 것 */
export interface ReadingDiff { id: string; texts: TextDiff[]; notes: string[] }

/** 발췌 둘레·길이 · 한 경고에 보일 곳 수 */
const AROUND = 6;
const SHOWN_MAX = 34;
const SHOWN_PER_WARNING = 3;
const CIRCLED = '①②③④⑤';
/** 선지 앞의 번호 — 바로 뒤에 조사·쉼표가 붙으면 번호가 아니라 글('②와 ③'·'①에 쓰인'·'①에서만')이다. 낱말의 첫 글자일 수 있는 조사는 띄어쓰기까지 본다 */
const LEAD_NUMBER_RE = /^(\s*(?:<[^>]*>\s*)*)([①②③④⑤])(?!\s*[와과,，·、~～-]|에서|에게|에는|에만|에도|으로|처럼|보다|부터|까지|는|를|에(?!너지|세이|피소드|필로그|워|둘|코|스|이|어|밀|메랄드|티켓)|을(?!사(?:조약|늑약|년|사화|오적)|미(?:년|사변|개혁|의병)|유년|축년|해(?:년|박해)|지문덕)|(?:에|의|은|이|가|을|로|도|만)\s)\s*(?=\S)/;

/** 선지 **자신의** 번호를 뗀다 — 그 읽기가 선지 절반 넘게 번호를 달아 적었을 때만. 하나에만 있는 번호, 다른 번호는 다 띄어 적었는데 혼자 붙은 번호('①을바탕으로')는 자료를 가리키는 글이다 */
function withoutOwnNumbers(choices: readonly string[]): string[] {
  const own = choices.map((c, k) => { const m = LEAD_NUMBER_RE.exec(c); return m && m[2] === CIRCLED[k] ? m : null; });
  const led = own.filter((m) => m !== null);
  if (led.length * 2 <= choices.length) return [...choices];
  const spaced = led.filter((m) => /\s$/.test(m[0])).length * 2 > led.length;
  return choices.map((c, k) => { const m = own[k]; return m && (!spaced || /\s$/.test(m[0])) ? m[1] + c.slice(m[0].length) : c; });
}

/** 글 + 표시를 한 글자열로(표시는 뒤에 붙는 제어 글자) */
function keyOf(t: LooseText, from = 0, to = t.chars.length): string {
  return t.chars.slice(from, to).map((c, i) => (t.marks[from + i] ? c + String.fromCharCode(t.marks[from + i]) : c)).join('');
}

const TABLE_NOTE = '한 읽기는 표로, 다른 읽기는 표가 아닌 글로 읽었어요. 표가 맞게 들었는지 봐 주세요.';

/** 문항에만 — 지문은 제목·출전을 바깥 상자에 넣고 안 넣고가 읽을 때마다 달라 헛알림이 된다(시험 운전 행당중) */
const BOX_NOTE = '상자(〈보기〉·〈조건〉) 안에 든 글이 두 읽기에서 달라요. 어디까지 상자 안인지 봐 주세요.';

/** 한 읽기가 이 글을 통째로 못 읽었다 */
function missedWhole(part: TextDiff['part'], owner: LooseText, free: FreeEnds): TextDiff[] {
  if (owner.chars.length === 0 || free.freeStart || free.freeEnd) return [];
  const to = owner.chars.length;
  return [{ part, kind: 'text', owner, from: 0, to, otherKey: '', ownerShown: excerpt(owner, 0, to, 0, SHOWN_MAX), otherShown: '(못 읽음)' }];
}

interface PartDiff { texts: TextDiff[]; notes: string[] }

/** 글 하나의 두 읽기 — 글·표시가 다른 곳과 표 이야기 */
function partDiff(part: TextDiff['part'], ownerHtml: string, otherHtml: string, free: FreeEnds, question: boolean): PartDiff {
  const owner = looseText(ownerHtml);
  const other = looseText(otherHtml);
  if (other.chars.length === 0) return { texts: missedWhole(part, owner, free), notes: [] };
  const { runs, table, box } = looseDiff(owner, other, free, question);
  const texts = runs.map((r) => {
    const around = r.kind === 'mark' ? 0 : AROUND;
    // 둘레는 두 글이 같은 몫만 — 양쪽에서 같은 길이로 잡는다
    const left = Math.min(AROUND, r.a0, r.b0);
    const right = Math.min(AROUND, owner.chars.length - r.a1, other.chars.length - r.b1);
    return {
      part, kind: r.kind, owner, from: r.a0 - left, to: r.a1 + right, otherKey: keyOf(other, r.b0 - left, r.b1 + right),
      ownerShown: excerpt(owner, r.a0, r.a1, around, SHOWN_MAX), otherShown: excerpt(other, r.b0, r.b1, around, SHOWN_MAX),
      ...(r.kind === 'mark' ? { marks: [owner.marks[r.a0], other.marks[r.b0]] as [number, number] } : {}),
    };
  });
  // 표 안팎은 **같은 글자끼리** 견준다 — 수로만 보면 다른 쪽의 표에 가려졌다. 글이 없는 표는 수로만 알 수 있다
  const more = other.tables - owner.tables;
  const partial = free.freeStart || free.freeEnd;
  const differs = table || more > 0 || (more < 0 && !partial);
  return { texts, notes: [...(differs ? [TABLE_NOTE] : []), ...(box && question ? [BOX_NOTE] : [])] };
}

/** 한쪽에만 있는 선지의 글 */
function extraChoices(owner: readonly string[], other: readonly string[]): string {
  const from = Math.min(owner.length, other.length);
  const extra = (owner.length > other.length ? owner : other).slice(from)
    .map((c, i) => { const t = looseText(c); return `${CIRCLED[from + i] ?? ''} '${excerpt(t, 0, t.chars.length, 0, SHOWN_MAX)}'`; });
  return extra.join(' / ');
}

/**
 * 지문의 두 읽기.
 * @param owner - 주인 읽기
 * @param other - 다른 읽기
 * @param free - 다른 읽기가 못 본 끝
 * @returns 다른 것(id 는 부르는 쪽이 채운다)
 */
export function passageDiff(owner: PassageDraft, other: PassageDraft, free: FreeEnds): Omit<ReadingDiff, 'id'> {
  return partDiff('body', owner.html, other.html, free, false);
}

/**
 * 문항의 두 읽기 — 유형·발문·선지 수·선지마다 글.
 * @param owner - 주인 읽기
 * @param other - 다른 읽기
 * @param free - 다른 읽기가 못 본 끝
 * @returns 다른 것
 */
export function problemDiff(owner: ProblemDraft, other: ProblemDraft, free: FreeEnds): Omit<ReadingDiff, 'id'> {
  const partial = free.freeStart || free.freeEnd;
  const stem = partDiff('body', owner.stem_html, other.stem_html, free, true);
  const notes = [...stem.notes];
  if (owner.question_type !== other.question_type) notes.push(`유형을 '${owner.question_type}'과 '${other.question_type}'으로 다르게 읽었어요.`);
  if (other.choices.length > owner.choices.length || (!partial && other.choices.length < owner.choices.length)) {
    notes.push(`선지를 ${owner.choices.length}개와 ${other.choices.length}개로 다르게 읽었어요. 한 읽기에만 있는 선지 — ${extraChoices(owner.choices, other.choices)}`);
  }
  const whole: FreeEnds = { freeStart: false, freeEnd: false };
  const mine = withoutOwnNumbers(owner.choices);
  const theirs = withoutOwnNumbers(other.choices);
  const choices = mine.flatMap((c, k) => (k < theirs.length ? partDiff(k, c, theirs[k], whole, false).texts : []));
  return { texts: [...stem.texts, ...choices], notes };
}

/** 초안 항목의 견줄 글(부분마다)과 가리키는 곳 */
interface DraftItem { target: WarningTarget; body: LooseText; choices: LooseText[] }

function draftItems(draft: AutoIngestDraft): Map<string, DraftItem> {
  return new Map<string, DraftItem>([
    ...draft.passages.map((p) => [p.id, { target: passageTarget(p), body: looseText(p.html), choices: [] }] as [string, DraftItem]),
    ...draft.problems.map((q) => [q.id, { target: problemTarget(q), body: looseText(q.html), choices: withoutOwnNumbers(q.choices).map(looseText) }] as [string, DraftItem]),
  ]);
}

/** 아직 안 풀린 다른 곳 — 교정이 **그 자리를** 다른 읽기대로 고쳤으면 풀린 것이다 */
function openTexts(texts: readonly TextDiff[], item: DraftItem): TextDiff[] {
  const places = new Map<LooseText, ReturnType<typeof placer>>();
  return texts.filter((d) => {
    const now = d.part === 'body' ? item.body : item.choices[d.part];
    if (!now) return true;
    const place = places.get(d.owner) ?? placer(d.owner.chars, now.chars);
    places.set(d.owner, place);
    const at = place(d.from, d.to);
    return at === null || keyOf(now, at.from, at.to) !== d.otherKey;
  });
}

const MARK_NAMES: ReadonlyArray<[number, string]> = [[1, '밑줄'], [2, '위첨자'], [4, '아래첨자'], [8, '네모'], [16, '취소선']];
const markName = (bits: number): string => MARK_NAMES.filter(([b]) => (bits & b) !== 0).map(([, n]) => n).join('·') || '표시 없음';
const markPair = (d: TextDiff): string => (d.marks ? ` (${markName(d.marks[0])} ↔ ${markName(d.marks[1])})` : '');

const where = (d: TextDiff): string => (d.part === 'body' ? '' : `${CIRCLED[d.part] ?? ''} `);

function textMessages(texts: readonly TextDiff[]): string[] {
  const list = (kind: TextDiff['kind'], head: string, one: (d: TextDiff) => string): string[] => {
    const lines = [...new Set(texts.filter((d) => d.kind === kind).map(one))];
    if (lines.length === 0) return [];
    const more = lines.length > SHOWN_PER_WARNING ? ` 외 ${lines.length - SHOWN_PER_WARNING}곳` : '';
    return [`${head} ${lines.slice(0, SHOWN_PER_WARNING).join(' / ')}${more}`];
  };
  return [
    ...list('text', '두 번 읽은 글이 달라요. 맞는 쪽을 봐 주세요 —', (d) => `${where(d)}'${d.ownerShown}' ↔ '${d.otherShown}'`),
    ...list('mark', '밑줄·네모·취소선·첨자가 있는지 두 읽기가 달라요 —', (d) => `${where(d)}'${d.ownerShown}'${markPair(d)}`),
  ];
}

/**
 * 다른 읽기와 다른 곳마다 확인 경고 — 앞이 초안의 바탕이 된 읽기, 뒤가 다른 읽기다.
 * @param diffs - 자리마다 다른 것(같은 자리가 여럿이면 합친다)
 * @param draft - 교정·검사를 마친 초안
 * @returns 확인 경고(자리마다 많아야 글 하나·표시 하나 + 메모)
 */
export function readingDiffWarnings(diffs: readonly ReadingDiff[], draft: AutoIngestDraft): AutoIngestWarning[] {
  const items = draftItems(draft);
  return [...new Set(diffs.map((d) => d.id))].flatMap((id) => {
    const item = items.get(id);
    if (!item) return [];
    const mine = diffs.filter((d) => d.id === id);
    const texts = mine.flatMap((d) => openTexts(d.texts, item));
    const notes = [...new Set(mine.flatMap((d) => d.notes))];
    return [...textMessages(texts), ...notes].map((m) => ingestWarning('reading_conflict', 'warn', m, item.target));
  });
}
