import { DEFAULT_SIMPLE_COVER, type PaperCover } from '@/lib/problem-paper/cover';
import type { PaperItemSnapshot, ProblemPaper } from '@/types/problem-bank';
import { isMiniMockGrade, type MiniMockGrade } from './editions';
import { isRenderableItem, miniMockPaperCreatedAt } from './preview';

/**
 * 미니 모의고사 오답 모음집 (순수, 2026-12-30, sql/152 `exam.mini_mock_wrong_book`).
 *
 * 4회마다 학생 한 명에 한 권 — 그동안 틀린 문항만 모아 다시 푼다(원장님 결정). 문제지로 저장하지 않고 성적에 적힌
 * 틀린 번호로 그때그때 만든다 — 번호를 나중에 고치면 다시 열 때 따라간다. 정답·해설은 학생 책에 싣지 않는다.
 */

/** 한 권에 담는 회차 수 — ⚠️ sql/152 의 `c_size` 와 같다(wrong-book.test 가 대조한다) */
export const WRONG_BOOK_ROUNDS = 4;

/** 한 번에 인쇄하는 권 수 — 권마다 쪽을 재서 그리므로 넘치면 화면이 멈춘 듯 느려진다 */
export const WRONG_BOOK_BATCH = 20;

/** 4회 묶음 하나 */
export interface WrongBookBlock {
  year: number;
  /** 첫 회차 */
  from: number;
  /** 확정한 회차 수 */
  rounds: number;
  /** 들어온 성적 수 */
  results: number;
}

/** 학생이 본 한 회차의 한 학년판 — 같은 회차를 두 판으로 봤으면 둘이다 */
export interface WrongBookRound {
  round: number;
  /** 본 학년판 — 다른 학년 반에 다니면 자기 학년과 다르다 */
  grade: MiniMockGrade;
  /** 틀린 번호. null 이면 번호 없이 점수만 적힌 성적 */
  wrong: number[] | null;
}

/** 학생 한 명 */
export interface WrongBookStudent {
  id: string;
  name: string;
  grade: MiniMockGrade;
  classNames: string[];
  rounds: WrongBookRound[];
}

/** 확정한 회차의 문제지 */
export interface WrongBookPaper {
  round: number;
  grade: MiniMockGrade;
  paperId: string;
  total: number;
}

/** 틀린 문항의 본문 */
export interface WrongBookQuestion {
  /** 원본 문항 — 두 학년판에 겹치는 문제를 알아본다. 원본이 지워졌으면 null */
  problemId: string | null;
  snapshot: PaperItemSnapshot;
}

/** 묶음 하나를 읽은 결과 */
export interface WrongBook {
  /** 확정한 회차가 하나도 없으면 null */
  year: number | null;
  from: number | null;
  blocks: WrongBookBlock[];
  papers: WrongBookPaper[];
  students: WrongBookStudent[];
  /** `itemKey` → 문항 */
  items: ReadonlyMap<string, WrongBookQuestion>;
}

/** 책에 실리는 문항 하나 */
export interface WrongBookItem {
  round: number;
  grade: MiniMockGrade;
  /** 그 회차 시험지의 번호 */
  no: number;
  /** `1회 3번` — 그 회차를 두 학년판으로 봤으면 `1회 중1 3번` */
  label: string;
  snapshot: PaperItemSnapshot;
}

/** 인쇄할 책 한 권 */
export interface WrongBookVolume {
  student: WrongBookStudent;
  paper: ProblemPaper;
  cover: PaperCover;
  entries: WrongBookItem[];
  items: PaperItemSnapshot[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isPositive = (v: unknown): v is number => isCount(v) && v > 0;

function itemKey(round: number, grade: MiniMockGrade, no: number): string {
  return `${round}|${grade}|${no}`;
}

/** 목록을 하나씩 읽는다 — 하나라도 틀리면 null(조용히 빠진 채 인쇄하지 않는다) */
function listOf<T>(raw: unknown, read: (v: unknown) => T | null): T[] | null {
  if (!Array.isArray(raw)) return null;
  const out: T[] = [];
  for (const value of raw) {
    const parsed = read(value);
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out;
}

function blockOf(raw: unknown): WrongBookBlock | null {
  if (!isRecord(raw) || !isPositive(raw.year) || !isPositive(raw.from) || !isCount(raw.rounds) || !isCount(raw.results)) return null;
  return { year: raw.year, from: raw.from, rounds: raw.rounds, results: raw.results };
}

function paperOf(raw: unknown): WrongBookPaper | null {
  if (!isRecord(raw) || !isPositive(raw.round) || !isMiniMockGrade(raw.grade)
    || typeof raw.paperId !== 'string' || !isPositive(raw.total)) return null;
  return { round: raw.round, grade: raw.grade, paperId: raw.paperId, total: raw.total };
}

function roundOf(raw: unknown): WrongBookRound | null {
  if (!isRecord(raw) || !isPositive(raw.round) || !isMiniMockGrade(raw.grade)) return null;
  if (raw.wrong === null) return { round: raw.round, grade: raw.grade, wrong: null };
  if (!Array.isArray(raw.wrong) || !raw.wrong.every(isPositive)) return null;
  return { round: raw.round, grade: raw.grade, wrong: raw.wrong };
}

function studentOf(raw: unknown): WrongBookStudent | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.name !== 'string' || !isMiniMockGrade(raw.grade)) return null;
  const rounds = listOf(raw.rounds, roundOf);
  const classNames = listOf(raw.classNames, (v) => (typeof v === 'string' ? v : null));
  return rounds && classNames ? { id: raw.id, name: raw.name, grade: raw.grade, classNames, rounds } : null;
}

/**
 * 응답을 읽는다. 모양이 틀리거나 **틀린 번호의 문항이 하나라도 없으면** null — 문항이 빠진 책을 조용히 인쇄하지 않는다.
 * @param raw - RPC 결과
 * @returns 묶음 또는 null
 */
export function parseWrongBook(raw: unknown): WrongBook | null {
  if (!isRecord(raw)) return null;
  const blocks = listOf(raw.blocks, blockOf);
  const papers = listOf(raw.papers, paperOf);
  const students = listOf(raw.students, studentOf);
  const entries = listOf(raw.items, (v): [string, WrongBookQuestion] | null => (
    isRecord(v) && isPositive(v.round) && isPositive(v.no) && isMiniMockGrade(v.grade) && isRenderableItem(v.snapshot)
      && (v.problemId === null || typeof v.problemId === 'string')
      ? [itemKey(v.round, v.grade, v.no), { problemId: v.problemId, snapshot: v.snapshot as unknown as PaperItemSnapshot }] : null));
  if (!blocks || !papers || !students || !entries) return null;
  const items = new Map(entries);
  const complete = students.every((s) => s.rounds.every((r) => (r.wrong ?? []).every((no) => items.has(itemKey(r.round, r.grade, no)))));
  if (!complete) return null;
  const year = isPositive(raw.year) ? raw.year : null;
  const from = isPositive(raw.from) ? raw.from : null;
  if ((year === null) !== (from === null)) return null;
  return { year, from, blocks, papers, students, items };
}

/**
 * 묶음 이름 — `27년 1~4회`
 * @param year - 학원연도
 * @param from - 첫 회차
 * @returns 이름
 */
export function wrongBookLabel(year: number, from: number): string {
  return `${String(year % 100).padStart(2, '0')}년 ${from}~${from + WRONG_BOOK_ROUNDS - 1}회`;
}

/**
 * 책에 실을 문항 — 회차 → 학년판 → 번호 차례. 같은 지문의 문항이 붙어 있어 지문은 한 번만 찍힌다.
 * 한 회차를 두 학년판으로 봐 같은 문제를 두 번 틀렸으면 한 번만 싣는다. 다른 회차에 다시 나온 문제는 둘 다 싣는다 —
 * 그 사이 본문이 고쳐졌을 수 있다(회차마다 따로 굳은 스냅샷이다).
 * @param book - 묶음
 * @param student - 학생
 * @returns 문항들
 */
export function wrongEntriesOf(book: Pick<WrongBook, 'items'>, student: WrongBookStudent): WrongBookItem[] {
  const seen = new Set<string>();   // `회차|원본 문항`
  const sorted = [...student.rounds].sort((a, b) => a.round - b.round || a.grade.localeCompare(b.grade, 'ko'));
  return sorted.flatMap(({ round, grade, wrong }) => {
    const twoEditions = student.rounds.some((r) => r.round === round && r.grade !== grade);
    return [...(wrong ?? [])].sort((a, b) => a - b).flatMap((no) => {
      const question = book.items.get(itemKey(round, grade, no));
      if (!question) return [];
      if (question.problemId !== null) {
        const key = `${round}|${question.problemId}`;
        if (seen.has(key)) return [];
        seen.add(key);
      }
      return [{ round, grade, no, label: `${round}회 ${twoEditions ? `${grade} ` : ''}${no}번`, snapshot: question.snapshot }];
    });
  });
}

/**
 * 책에 실리는 문항 수 — 번호 없는 성적은 세지 않는다
 * @param book - 묶음
 * @param student - 학생
 * @returns 문항 수
 */
export function wrongCountOf(book: Pick<WrongBook, 'items'>, student: WrongBookStudent): number {
  return wrongEntriesOf(book, student).length;
}

/**
 * 인쇄에 넘길 문항 — 지문 번호표에 회차를 붙인다. 인쇄는 이어진 문항의 지문 id 가 같으면 지문을 한 번만 찍는데, 다른 회차에
 * 다시 나온 지문은 그 사이 본문이 고쳐졌을 수 있어 그 회차의 지문을 따로 찍어야 한다.
 */
function printItemOf({ round, label, snapshot }: WrongBookItem): PaperItemSnapshot {
  const { passage } = snapshot;
  return { ...snapshot, origin_label: label, passage: passage && { ...passage, id: `${round}|${passage.id}` } };
}

/**
 * 학생 한 명의 책 — 저장된 문제지가 아니라 인쇄 화면에 넘길 값이다.
 *
 * 문항 위에 원래 학평 출처 대신 '1회 3번' 을 찍는다(`origin_label`) — 어느 시험에서 틀렸는지 학생이 안다.
 * @param book - 묶음(연도·첫 회차가 있어야 한다)
 * @param student - 학생
 * @returns 책. 틀린 문항이 없으면 null
 */
export function wrongBookVolume(book: WrongBook, student: WrongBookStudent): WrongBookVolume | null {
  if (book.year === null || book.from === null) return null;
  const entries = wrongEntriesOf(book, student);
  if (entries.length === 0) return null;
  const label = wrongBookLabel(book.year, book.from);
  // 학년도 머리글이 학원연도를 따르게 — 12월에 열어도 다음 해 책이다
  const created = miniMockPaperCreatedAt(book.year, new Date()).toISOString();
  return {
    student,
    entries,
    items: entries.map(printItemOf),
    paper: {
      id: `wrong-book-${book.year}-${book.from}-${student.id}`,
      title: `오답 모음집 ${label} · ${student.name}`,
      settings: { columns: 2, showScore: false, showSource: false, omr: false },
      source_labels: [], total_questions: entries.length, user_id: '', updated_by: null,
      created_at: created, updated_at: created,
    },
    cover: {
      ...DEFAULT_SIMPLE_COVER,
      layout: 'soft',
      title: `${student.name}\n오답 모음집`,
      subtitle: [`미니 모의고사 ${label}`, student.grade, ...student.classNames.slice(0, 1), `다시 풀기 ${entries.length}문항`].join('\n'),
      showNameBox: false,
    },
  };
}

/**
 * 목록을 인쇄 묶음으로 나눈다
 * @param list - 전체
 * @param size - 한 묶음의 크기
 * @returns 묶음들
 */
export function batchesOf<T>(list: readonly T[], size = WRONG_BOOK_BATCH): T[][] {
  return Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
}
