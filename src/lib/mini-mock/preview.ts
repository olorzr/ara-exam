import type { PaperItemSnapshot, ProblemPaper } from '@/types/problem-bank';
import {
  MINI_MOCK_EDITION_SLOTS, isMiniMockGrade, isMiniMockSlot, miniMockPaperTitle,
  type MiniMockGrade, type MiniMockSlot,
} from './editions';

/**
 * 미니 모의고사 미리보기 읽기 (순수, 2026-12-15) — sql/138 `exam.mini_mock_preview` 의 JSON 을 화면 모양으로.
 *
 * 묶음 문항은 지금 원본으로 굳힌 스냅샷(sql/103 `paper_item_snapshot` 과 같은 식)이라 문제지 화면(`ProblemPaperView`)이
 * 그대로 그린다. 확정하면 같은 식으로 문제지에 굳는다.
 */

/** 벌 상태 */
export type MiniMockStatus = 'draft' | 'confirmed';

/** 목록 한 줄 */
export interface MiniMockSetSummary {
  id: string;
  year: number;
  round: number;
  status: MiniMockStatus;
  revision: number;
  confirmedBy: string | null;
  confirmedAt: string | null;
  autoConfirmed: boolean;
}

/** 자리 하나의 묶음 */
export interface MiniMockGroup {
  slot: MiniMockSlot;
  /** 지금도 후보인가 — false 면 뽑은 뒤 문항이 지워졌거나 고쳐졌다(확정 전에 바꿔 뽑아야 한다) */
  fresh: boolean;
  /** 이 벌에서 버린 묶음 수 */
  rejectedCount: number;
  /** 스냅샷 모양이 틀려 그릴 수 없다(선지에 글이 아닌 값 등) — items 는 비우고 fresh 는 false(바꿔 뽑기만 남긴다) */
  unreadable: boolean;
  items: PaperItemSnapshot[];
}

/** 확정한 학년판 문제지 */
export interface MiniMockPaperRef {
  grade: MiniMockGrade;
  paperId: string;
  subtypeId: string;
}

/** 미리보기 */
export interface MiniMockPreview extends MiniMockSetSummary {
  /** 내용 지문 — [확인 완료] 가 실어 보낸다. 확정한 회차는 null */
  token: string | null;
  groups: MiniMockGroup[];
  papers: MiniMockPaperRef[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null);

/**
 * 목록 행(표 `mini_mock_sets`, 칸 이름 그대로) → 목록 한 줄. 모양이 틀리면 null.
 * @param row - DB 행
 * @returns 목록 한 줄 또는 null
 */
export function parseMiniMockSetRow(row: unknown): MiniMockSetSummary | null {
  if (!isRecord(row)) return null;
  return summaryOf({
    id: row.id, year: row.year, round: row.round, status: row.status, revision: row.revision,
    confirmedBy: row.confirmed_by, confirmedAt: row.confirmed_at, autoConfirmed: row.auto_confirmed,
  });
}

/**
 * 목록 한 줄(API 가 돌려준 camelCase 모양)을 다시 읽는다. 모양이 틀리면 null.
 * @param raw - API 응답의 한 줄
 * @returns 목록 한 줄 또는 null
 */
export function parseMiniMockSummary(raw: unknown): MiniMockSetSummary | null {
  return isRecord(raw) ? summaryOf(raw) : null;
}

function summaryOf(raw: Record<string, unknown>): MiniMockSetSummary | null {
  const id = str(raw.id);
  const year = int(raw.year);
  const round = int(raw.round);
  const revision = int(raw.revision);
  const status = raw.status === 'draft' || raw.status === 'confirmed' ? raw.status : null;
  if (!id || year === null || round === null || revision === null || !status) return null;
  return {
    id, year, round, status, revision,
    confirmedBy: str(raw.confirmedBy), confirmedAt: str(raw.confirmedAt), autoConfirmed: raw.autoConfirmed === true,
  };
}

const isStringList = (v: unknown): boolean => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** 문제지 화면이 그대로 그릴 수 있는 스냅샷인가 — 원본이 고쳐져 선지에 null 이 들어가면 그리다 멈춘다 */
export function isRenderableItem(raw: unknown): boolean {
  if (!isRecord(raw) || typeof raw.stem_html !== 'string' || !isStringList(raw.choices)) return false;
  if (raw.figure_paths != null && !isStringList(raw.figure_paths)) return false;
  if (raw.source != null && !isRecord(raw.source)) return false;
  const passage = raw.passage;
  if (passage == null) return true;
  return isRecord(passage) && typeof passage.html === 'string'
    && (passage.figure_paths == null || isStringList(passage.figure_paths));
}

function groupOf(raw: unknown): MiniMockGroup | null {
  if (!isRecord(raw) || !isMiniMockSlot(raw.slot) || !Array.isArray(raw.items)) return null;
  const rejectedCount = int(raw.rejectedCount) ?? 0;
  // 그릴 수 없는 묶음도 자리는 남긴다 — 화면 전체가 깨지지 않고 그 자리만 바꿔 뽑게
  if (!raw.items.every(isRenderableItem)) return { slot: raw.slot, fresh: false, rejectedCount, unreadable: true, items: [] };
  return {
    slot: raw.slot,
    fresh: raw.fresh === true,
    rejectedCount,
    unreadable: false,
    // 스냅샷 모양은 문제지 항목과 같은 SQL 식이 만든다 — 문제지 화면이 읽는 그대로 넘긴다
    items: raw.items as unknown as PaperItemSnapshot[],
  };
}

function paperOf(raw: unknown): MiniMockPaperRef | null {
  if (!isRecord(raw) || !isMiniMockGrade(raw.grade)) return null;
  const paperId = str(raw.paperId);
  const subtypeId = str(raw.subtypeId);
  return paperId && subtypeId ? { grade: raw.grade, paperId, subtypeId } : null;
}

/**
 * 미리보기 JSON 을 읽는다. 모양이 틀리면 null(화면이 '불러오지 못했어요' 로 그린다).
 * @param raw - RPC 결과
 * @returns 미리보기 또는 null
 */
export function parseMiniMockPreview(raw: unknown): MiniMockPreview | null {
  if (!isRecord(raw) || !Array.isArray(raw.groups) || !Array.isArray(raw.papers)) return null;
  const summary = summaryOf(raw);
  if (!summary) return null;
  const groups = raw.groups.map(groupOf);
  const papers = raw.papers.map(paperOf);
  if (groups.some((g) => g === null) || papers.some((p) => p === null)) return null;
  return {
    ...summary, token: str(raw.token), groups: groups as MiniMockGroup[], papers: papers as MiniMockPaperRef[],
  };
}

/**
 * 학년판 문항 — 자리 차례대로 묶음 문항을 잇는다. 빈 자리는 건너뛴다.
 * @param groups - 자리별 묶음
 * @param grade - 학년판
 * @returns 문제지에 실릴 차례의 스냅샷
 */
export function editionItems(groups: readonly MiniMockGroup[], grade: MiniMockGrade): PaperItemSnapshot[] {
  return MINI_MOCK_EDITION_SLOTS[grade].flatMap((slot) => groups.find((g) => g.slot === slot)?.items ?? []);
}

/**
 * 묶음의 원래 출처 — 선생님 확인용(인쇄물에는 안 나온다). 예: `2026 6월 학평 24~27번`
 * @param group - 자리 묶음
 * @returns 출처 한 줄(문항이 없으면 빈 글자)
 */
export function groupSourceLabel(group: MiniMockGroup): string {
  const first = group.items[0];
  if (!first) return '';
  const numbers = group.items.map((i) => i.number).filter((n): n is number => typeof n === 'number');
  const range = numbers.length === 0 ? ''
    : numbers.length === 1 ? ` ${numbers[0]}번` : ` ${Math.min(...numbers)}~${Math.max(...numbers)}번`;
  const src = first.source;
  if (!src) return range.trim();
  return `${[src.year, src.exam_type].filter(Boolean).join(' ')}${range}`;
}

/**
 * 미리보기용 문제지 — 확정할 때 만드는 것과 같은 설정(2단·출처 숨김·OMR 끔)·제목.
 * @param preview - 미리보기
 * @param grade - 학년판
 * @param items - 그 학년판 문항(`editionItems`)
 * @returns 문제지 화면이 받는 문제지 값
 */
export function previewPaper(
  preview: MiniMockSetSummary, grade: MiniMockGrade, items: readonly PaperItemSnapshot[],
): ProblemPaper {
  const created = miniMockPaperCreatedAt(preview.year, new Date()).toISOString();
  return {
    id: `mini-mock-preview-${preview.id}-${grade}`,
    title: miniMockPaperTitle(preview.year, preview.round, grade),
    settings: { columns: 2, showScore: false, showSource: false, omr: false },
    source_labels: [],
    total_questions: items.length,
    user_id: '',
    updated_by: null,
    created_at: created,
    updated_at: created,
  };
}

/** 학원연도 안쪽 끝 — 1월 1일 12:00 UTC · 12월 31일 00:00 UTC 는 UTC−12 ~ UTC+14 어디서 읽어도 그해다 */
const YEAR_START_UTC_HOUR = 12;
const DECEMBER = 11;
const LAST_DAY = 31;

/**
 * 학년판 문제지의 만든 날짜 — 머리글 'N학년도' 가 브라우저 지역 시각으로 이 날짜의 연도라, 지금 시각을 그 학원연도
 * 안(1월 1일 12:00 UTC ~ 12월 31일 00:00 UTC)으로 조인다. 그해 안이면 지금 시각 그대로(문제지 목록 최근순이 맞게),
 * 12월에 다음 해를 확정하면 1월 1일, 해를 넘기면 12월 31일. ⚠️ sql/138 확정 함수의
 * `LEAST(GREATEST(now(), make_timestamptz(year, 1, 1, 12, …)), make_timestamptz(year, 12, 31, 0, …))` 와 같다.
 * @param year - 학원연도
 * @param now - 지금 시각
 * @returns 만든 날짜
 */
export function miniMockPaperCreatedAt(year: number, now: Date): Date {
  const start = Date.UTC(year, 0, 1, YEAR_START_UTC_HOUR);
  const end = Date.UTC(year, DECEMBER, LAST_DAY);
  return new Date(Math.min(Math.max(now.getTime(), start), end));
}
