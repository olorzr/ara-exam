/**
 * 사진 전용 칸 — 채점 표식(marks)과 이름 칸(name_boxes)의 스키마·읽기.
 *
 * 기출 OCR 스키마(`problem-ocr/schema.ts`)에 두 칸을 덧붙인다. 그 파서(parseOcrDraft)는 모르는 칸을 무시하므로
 * 같은 응답을 두 번 읽는다 — 문항·지문은 그쪽, 표식·이름 칸은 여기. 이름 글자 자체는 어디에도 받지 않는다(개인정보).
 */
import { CORRECTED_ANSWER_MAX, type ProblemMark, type MarkKind } from './answers';
import { slotKeyOf } from './problem-slot';

/** 이름 칸 하나 — 쪽 크기 대비 0~1 */
export interface NameBox { page: number; x: number; y: number; w: number; h: number }

/** 한 응답의 사진 칸 — 표식은 문항 자리 열쇠('3' · '서술형 3', problem-slot)로 */
export interface PhotoExtras { marks: Map<string, ProblemMark>; nameBoxes: NameBox[] }

const MARK_KINDS: readonly MarkKind[] = ['correct', 'wrong', 'none'];
const MAX_MARKS = 60;
const MAX_NAME_BOXES = 6;
const unit = { type: 'number', minimum: 0, maximum: 1 } as const;

/** 채점 표식 칸(전사·교정 두 스키마가 같이 쓴다) */
export const MARKS_SCHEMA = {
  type: 'array',
  maxItems: MAX_MARKS,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['number', 'essay', 'marked_choice', 'mark', 'corrected_answer'],
    properties: {
      number: { type: 'integer', minimum: 1 },
      // 서술형(서답형) 구역의 문항이면 true — 그 구역은 번호를 1부터 다시 센다
      essay: { type: 'boolean' },
      marked_choice: { type: ['integer', 'null'], minimum: 1, maximum: 5 },
      mark: { type: 'string', enum: MARK_KINDS },
      corrected_answer: { type: ['string', 'null'], maxLength: CORRECTED_ANSWER_MAX },
    },
  },
} as const;

/** 이름 칸 자리 */
export const NAME_BOXES_SCHEMA = {
  type: 'array',
  maxItems: MAX_NAME_BOXES,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['page', 'x', 'y', 'w', 'h'],
    properties: { page: { type: 'integer', minimum: 1 }, x: unit, y: unit, w: unit, h: unit },
  },
} as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * 표식 하나를 읽는다(essay 칸이 없던 옛 응답은 서술형이 아닌 것으로 본다).
 * @param v - 응답의 원소
 * @returns 문항 자리 열쇠와 표식, 모양이 틀리면 null
 */
export function parseMark(v: unknown): { slot: string; mark: ProblemMark } | null {
  if (!isRecord(v) || !Number.isInteger(v.number) || (v.number as number) < 1) return null;
  const choice = Number.isInteger(v.marked_choice) && (v.marked_choice as number) >= 1 && (v.marked_choice as number) <= 5
    ? v.marked_choice as number : null;
  const kind = MARK_KINDS.find((k) => k === v.mark) ?? null;
  // 자르지 않는다 — 두 읽기를 전체로 견주고, 너무 긴 읽기는 answers 가 비우고 알린다(코덱스 12R)
  const corrected = typeof v.corrected_answer === 'string' && v.corrected_answer.trim() ? v.corrected_answer.trim() : null;
  const slot = slotKeyOf(v.essay === true, v.number as number);
  return { slot, mark: { markedChoice: choice, mark: kind, correctedAnswer: corrected } };
}

/**
 * 이름 칸 하나를 읽는다(보낸 쪽 안, 0~1, 넓이 있음).
 * @param v - 응답의 원소
 * @param pages - 이 응답이 본 쪽들
 * @returns 이름 칸, 아니면 null
 */
export function parseNameBox(v: unknown, pages: readonly number[]): NameBox | null {
  if (!isRecord(v) || !Number.isInteger(v.page) || !pages.includes(v.page as number)) return null;
  const nums = [v.x, v.y, v.w, v.h];
  if (!nums.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1)) return null;
  const [x, y, w, h] = nums as number[];
  if (w <= 0 || h <= 0) return null;
  return { page: v.page as number, x, y, w: Math.min(w, 1 - x), h: Math.min(h, 1 - y) };
}

/** 한 읽기 안에서 같은 자리에 다른 표식이 둘 이상 온 자리 — 어느 것도 믿지 않는다 */
export const CONFLICT_MARK: ProblemMark = { markedChoice: null, mark: null, correctedAnswer: null, conflict: true };

/**
 * 표식 목록을 읽는다 — 같은 자리에 같은 표식이 또 오거나 빈 표식이면 하나로, **다른 표식**이 오면 그 자리는 `CONFLICT_MARK`
 * (예전엔 처음 것만 남겨 2번에 2·4 를 낸 읽기가 다른 회사의 2 와 '합의' 로 보였다, 코덱스 13R).
 * @param list - 응답의 marks 칸
 * @returns 자리 열쇠 → 표식
 */
export function readMarks(list: unknown): Map<string, ProblemMark> {
  const marks = new Map<string, ProblemMark>();
  for (const m of Array.isArray(list) ? list.map(parseMark) : []) {
    if (!m) continue;
    const prev = marks.get(m.slot);
    if (!prev || isEmptyMark(prev)) marks.set(m.slot, m.mark);
    else if (!isEmptyMark(m.mark) && !sameReading(prev, m.mark)) marks.set(m.slot, CONFLICT_MARK);
  }
  return marks;
}

/**
 * 두 표식이 같은 읽기인가(엇갈림 표시가 붙은 것은 늘 다르다).
 * @param a - 하나
 * @param b - 다른 하나
 * @returns 세 칸이 모두 같고 엇갈림이 아니면 true
 */
export function sameReading(a: ProblemMark, b: ProblemMark): boolean {
  return !a.conflict && !b.conflict && a.markedChoice === b.markedChoice && a.mark === b.mark && a.correctedAnswer === b.correctedAnswer;
}

/**
 * 응답 원문에서 사진 칸을 읽는다.
 * @param raw - 모델 응답(JSON 글)
 * @param pages - 이 응답이 본 쪽들
 * @returns 사진 칸, JSON 이 아니면 null
 */
export function parsePhotoExtras(raw: string, pages: readonly number[]): PhotoExtras | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const marks = readMarks(parsed.marks);
  const boxes = Array.isArray(parsed.name_boxes) ? parsed.name_boxes.map((b) => parseNameBox(b, pages)) : [];
  return { marks, nameBoxes: boxes.filter((b): b is NameBox => b !== null) };
}

/**
 * 아무것도 못 읽은 표식인가(겹쳐 읽은 쪽에서 잘려 보인 문항).
 * @param m - 표식
 * @returns 비었으면 true
 */
export function isEmptyMark(m: ProblemMark): boolean {
  return !m.conflict && m.markedChoice === null && (m.mark === null || m.mark === 'none') && m.correctedAnswer === null;
}

/**
 * 묶음들의 표식을 합친다 — 겹친 쪽에서 둘이 다르게 읽었거나 한 묶음이 엇갈린 표식을 냈으면 그 문항은 null(충돌).
 * @param all - 묶음 차례대로의 표식
 * @returns 문항 자리별 표식(충돌은 null)과 충돌 자리(나온 차례)
 */
export function collectMarks(all: ReadonlyArray<Map<string, ProblemMark>>): { marks: Map<string, ProblemMark | null>; conflicts: string[] } {
  const marks = new Map<string, ProblemMark | null>();
  const conflicts = new Set<string>();
  for (const batch of all) {
    for (const [n, m] of batch) {
      if (m.conflict) { marks.set(n, null); conflicts.add(n); continue; }
      const prev = marks.get(n);
      if (prev === undefined || (prev !== null && isEmptyMark(prev))) { marks.set(n, m); continue; }
      if (prev === null || isEmptyMark(m)) continue;
      if (!sameReading(prev, m)) { marks.set(n, null); conflicts.add(n); }
    }
  }
  return { marks, conflicts: [...conflicts] };
}
