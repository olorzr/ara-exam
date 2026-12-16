import { isMiniMockSlot, type MiniMockSlot } from './editions';
import { MINI_MOCK_FIRST_YEAR, MINI_MOCK_LAST_YEAR, MINI_MOCK_MAX_ROUND } from './next-round';

/**
 * 미니 모의고사 라우트 본문 읽기 (순수, 2026-12-15) — 모양이 틀리면 null 이라 라우트가 400 으로 돌려보낸다.
 */

/** 화면이 보내는 동작 */
export type MiniMockAction =
  | { action: 'generate'; year: number; round: number }
  /** token — 보고 있던 미리보기의 내용 지문(없으면 null). 그 사이 원본·그림이 고쳐졌으면 RPC 가 changed 로 거절한다(코덱스 r41) */
  | { action: 'redraw'; setId: string; slot: MiniMockSlot | null; revision: number; token: string | null }
  /** token — 미리보기가 준 내용 지문(sql/138). 확인한 화면과 지금 원본이 다르면 RPC 가 거절한다 */
  | { action: 'confirm'; setId: string; revision: number; token: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 미리보기 지문 — md5 16진 32자 */
const TOKEN_RE = /^[0-9a-f]{32}$/;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

/**
 * UUID 글자인가.
 * @param value - 검사할 값
 * @returns UUID 면 true
 */
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

/** PostgreSQL INT 의 가장 큰 값 — 판 번호가 넘으면 RPC 가 500 으로 깨진다(코덱스 미니모의 25R) */
const PG_INT_MAX = 2147483647;

/**
 * 본문을 동작으로 읽는다.
 * @param body - JSON 본문
 * @returns 동작 또는 null
 */
export function parseMiniMockAction(body: unknown): MiniMockAction | null {
  if (!isRecord(body)) return null;
  if (body.action === 'generate') {
    const { year, round } = body;
    if (!isInt(year) || year < MINI_MOCK_FIRST_YEAR || year > MINI_MOCK_LAST_YEAR) return null;
    if (!isInt(round) || round < 1 || round > MINI_MOCK_MAX_ROUND) return null;
    return { action: 'generate', year, round };
  }
  if (!isUuid(body.setId) || !isInt(body.revision) || body.revision < 1 || body.revision > PG_INT_MAX) return null;
  if (body.action === 'confirm') {
    if (typeof body.token !== 'string' || !TOKEN_RE.test(body.token)) return null;
    return { action: 'confirm', setId: body.setId, revision: body.revision, token: body.token };
  }
  if (body.action === 'redraw') {
    if (body.slot !== null && !isMiniMockSlot(body.slot)) return null;
    // 지문이 없는 옛 화면(token 칸 없음)은 null — 있으면 모양이 맞아야 한다
    const token = body.token ?? null;
    if (token !== null && (typeof token !== 'string' || !TOKEN_RE.test(token))) return null;
    return { action: 'redraw', setId: body.setId, slot: body.slot, revision: body.revision, token };
  }
  return null;
}

/** 뽑기 결과 — sql/138 `mini_mock_generate` 가 돌려주는 `{id, created}` */
export type MiniMockGenerated = { id: string; created: boolean };

/**
 * 뽑기 응답을 읽는다 — created 는 같은 잠금 안에서 정한 '이번에 새로 뽑았는가'(코덱스 27R).
 * @param data - 라우트가 돌려준 data
 * @returns 결과(id 는 소문자) 또는 모양이 틀리면 null
 */
export function parseMiniMockGenerated(data: unknown): MiniMockGenerated | null {
  if (!isRecord(data) || !isUuid(data.id) || typeof data.created !== 'boolean') return null;
  return { id: data.id.toLowerCase(), created: data.created };
}

/**
 * 성공 응답의 data 가 그 동작의 모양인가 — 아니면 됐는지 믿을 수 없다(코덱스 r98).
 * 뽑기 `{id, created}` · 바꿔 뽑기 새 판 번호(요청 판 + 1) · 확정 `{already, revision}` —
 * 이번에 확정했으면 요청 판 + 1, 이미 확정돼 있었으면 그 확정 판(요청 판 이상)이다(sql/138 과 같게, 코덱스 r99).
 * @param action - 보낸 동작
 * @param data - 라우트가 돌려준 data
 * @returns 모양이 맞으면 true
 */
export function isMiniMockActionData(action: MiniMockAction, data: unknown): boolean {
  if (action.action === 'generate') return parseMiniMockGenerated(data) !== null;
  if (action.action === 'redraw') return action.revision < PG_INT_MAX && data === action.revision + 1;
  if (!isRecord(data) || !isInt(data.revision) || data.revision > PG_INT_MAX) return false;
  if (data.already === true) return data.revision >= action.revision;
  return data.already === false && data.revision === action.revision + 1;
}
