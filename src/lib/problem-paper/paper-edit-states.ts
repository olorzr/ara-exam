import { supabase } from '@/lib/supabase';
import { isPaperEditBlock, type PaperEditState } from './paper-edit';
import { httpsOnly } from './omr-cards';

/**
 * 문제지 고치기 상태 RPC(`exam.problem_paper_edit_states`, 정식 정의 sql/142 — sql/122 ⑤ 에서 책 참조만 뺐다) 읽기 — `paper-edit.ts` 300줄 상한으로 뗐다.
 * `paper-edit.ts` 가 다시 내보낸다(가져오는 쪽은 그대로).
 */

/** 상태 RPC 가 한 번에 받는 문제지 수 — ⚠️ sql/142 problem_paper_edit_states 의 상한과 같아야 한다 */
export const PAPER_EDIT_STATES_MAX = 200;

/**
 * 상태 RPC 의 응답을 읽는다 — 모양이 어긋난 문제지는 **고칠 수 없음**으로 친다(화면이 단추를 내주지 않게).
 * @param raw - `{ "<id>": { reason, pending, frozen, card_unverified, card_file_url, revision, paper_revision, in_book, workbook } }`
 *   (`in_book` · `workbook` 은 서버가 옛 탭을 위해 늘 false 로 싣는다 — 읽지 않는다, sql/142)
 * @returns 문제지 id → 상태
 */
export function parsePaperEditStates(raw: unknown): Map<string, PaperEditState> {
  const out = new Map<string, PaperEditState>();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue;
    const v = value as Record<string, unknown>;
    const reason = v.reason === null ? null : isPaperEditBlock(v.reason) ? v.reason : 'grade_check_failed';
    out.set(id, {
      reason, pending: v.pending === true, frozen: v.frozen === true,
      cardUnverified: v.card_unverified === true,
      ...('card_file_url' in v ? { cardFileUrl: httpsOnly(v.card_file_url) } : {}),
      ...('revision' in v ? { cardRevision: typeof v.revision === 'string' ? v.revision : null } : {}),
      ...('paper_revision' in v ? { paperRevision: typeof v.paper_revision === 'string' ? v.paper_revision : null } : {}),
    });
  }
  return out;
}

/** 상태 RPC 응답의 겉모양이 어긋났다 — 실패로 친다(빈 지도로 읽으면 '지워짐' 이 된다, 코덱스 82R) */
export class PaperEditStatesShapeError extends Error {
  constructor() {
    super('문제지 상태 응답을 읽지 못했어요');
    this.name = 'PaperEditStatesShapeError';
  }
}

const isBool = (v: unknown) => typeof v === 'boolean';
const isTextOrNull = (v: unknown) => v === null || typeof v === 'string';
/** 옛 함수(sql/103)부터 늘 오는 칸 */
const REQUIRED_FIELDS: Record<string, (v: unknown) => boolean> = { reason: isTextOrNull, pending: isBool };
/**
 * 없어도 되지만 있으면 모양이 맞아야 하는 칸 — 새 함수(sql/122)가 더한 칸, 그리고 책 만들기와 함께 뜻을 잃은 `in_book` ·
 * `workbook`(sql/142 는 옛 탭을 위해 늘 false 로 싣는다. 언젠가 빼도 이 앱은 그대로 읽는다)
 */
const OPTIONAL_FIELDS: Record<string, (v: unknown) => boolean> = {
  frozen: isBool, card_unverified: isBool, card_file_url: isTextOrNull, revision: isTextOrNull, paper_revision: isTextOrNull,
  in_book: isBool, workbook: isBool,
};

function isStateRow(v: unknown): boolean {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const row = v as Record<string, unknown>;
  return Object.entries(REQUIRED_FIELDS).every(([k, ok]) => k in row && ok(row[k]))
    && Object.entries(OPTIONAL_FIELDS).every(([k, ok]) => !(k in row) || ok(row[k]));
}

/** id 를 견주는 글자 — PostgreSQL 은 uuid 를 소문자로 돌려준다(주소의 대문자 id 로 물어도, 코덱스 84R) */
const idKey = (id: string) => id.toLowerCase();

/**
 * 응답 겉모양 — 물어본 문제지 id 만 키로 갖는 객체이고, 줄마다 칸의 형식이 맞아야 한다. 빠진 id 는 '지워짐' 으로 읽히니
 * 이 모양을 지킨 응답만 그 뜻을 가진다(코덱스 82·83R — `{data: {p1: …}}` 처럼 한 겹 싼 응답은 p1 을 '지워짐' 으로,
 * `pending: "true"` 는 반영 대기 없음으로 읽혀 인쇄 잠금이 풀렸다). 옛 함수가 안 주는 칸은 없어도 된다. id 는 대소문자를 가리지 않는다.
 */
function isStatesEnvelope(data: unknown, asked: readonly string[]): boolean {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const ids = new Set(asked.map(idKey));
  return Object.entries(data as Record<string, unknown>).every(([id, row]) => ids.has(idKey(id)) && isStateRow(row));
}

/**
 * 문제지들을 지금 사람이 고칠 수 있는지 묻는다.
 * @param paperIds - 문제지 id 들
 * @param signal - 끊을 신호(보기 화면의 얼어붙음 확인이 기한을 넘기면 끊는다)
 * @returns 문제지 id → 상태(없는 문제지는 빠진다)
 * @throws 조회 실패 시 · 응답 겉모양이 어긋났을 때(`PaperEditStatesShapeError` — `data: null` 같은 응답을 빈 지도로 읽으면
 *   부르는 쪽이 문제지를 '지워짐' 으로 붙들어 다시 열 때까지 모든 인쇄를 막았다, 코덱스 82R. 물어보지 않은 id·칸 형식도 본다, 83R)
 */
export async function fetchPaperEditStates(
  paperIds: readonly string[],
  signal?: AbortSignal,
): Promise<Map<string, PaperEditState>> {
  const out = new Map<string, PaperEditState>();
  for (let i = 0; i < paperIds.length; i += PAPER_EDIT_STATES_MAX) {
    const chunk = paperIds.slice(i, i + PAPER_EDIT_STATES_MAX);
    // POST 로 부른다(supabase .rpc() 기본값) — 함수가 VOLATILE 이다(남은 반영 대기 표시를 거두기도 한다, sql/122)
    const call = supabase.rpc('problem_paper_edit_states', { p_paper_ids: chunk });
    const { data, error } = await (signal ? call.abortSignal(signal) : call);
    if (error) throw error;
    if (!isStatesEnvelope(data, chunk)) throw new PaperEditStatesShapeError();
    const byKey = parsePaperEditStates(data);
    const found = new Map([...byKey].map(([id, state]) => [idKey(id), state]));
    // 부르는 쪽은 물어본 글자 그대로 찾는다 — 응답의 소문자 키를 그 글자로 되돌린다(코덱스 84R)
    for (const id of chunk) {
      const state = found.get(idKey(id));
      if (state) out.set(id, state);
    }
  }
  return out;
}
