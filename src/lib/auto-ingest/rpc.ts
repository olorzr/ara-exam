/**
 * 자동 적재 RPC 호출과 오류 코드 — 서버 전용(service_role 클라이언트를 주입받는다).
 * 오류는 코드로만 돌려준다: DB·제공사 원문 글을 화면·로그로 넘기지 않는다.
 */
import { DRAFT_ERROR_PARTS, type DraftErrorPart, type SimilarTitleSuspect } from './types';
import { isRecord } from './json-guards';
import { parseSuspects } from './job-row';

/** RPC 응답의 오류 모양(PostgrestError 의 쓰는 칸만) */
export interface RpcErrorLike { code?: string; message?: string; details?: string | null }

/** rpc 만 쓰는 최소 클라이언트 — supabaseAdmin(ExamSchemaClient, db 스키마 exam)이 그대로 맞는다 */
export interface AutoIngestRpcClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: RpcErrorLike | null }>;
}

/** 함수가 jsonb 로 돌려주는 거절 코드(sql/145) */
export const AUTO_INGEST_ACTION_CODES = [
  'lease_lost', 'bad_draft', 'not_found', 'forbidden', 'not_ready', 'analysis_gone', 'expired', 'stale_rev',
  'blocked', 'busy', 'already_in_bank', 'analysis_changed', 'confirm_lost', 'assets_publishing',
  'photo_changed',
] as const;
export type AutoIngestActionCode = (typeof AUTO_INGEST_ACTION_CODES)[number];

/** 호출 자체의 실패 코드 */
export type AutoIngestCallCode =
  | 'missing_function' // 함수 없음(sql/145 전) — 자동 적재 꺼짐으로 본다
  | 'similar_title' // 닮은 작품명이 있어 넣지 않았다
  | 'denied' // 권한 없음(42501)
  | 'invalid_argument' // 인자 거절(22023)
  | 'missing_row' // 대상이 없다(P0002)
  | 'bad_response' // 응답 모양이 틀렸다
  | 'db_error'; // 그 밖의 DB 오류

export type AutoIngestErrorCode = AutoIngestActionCode | AutoIngestCallCode;

/** 실패 */
export interface AutoIngestFailure {
  ok: false;
  code: AutoIngestErrorCode;
  /** bad_draft 일 때 어긋난 부분 */
  part?: DraftErrorPart;
  /** similar_title 일 때 닮은 작품명 */
  suspects?: SimilarTitleSuspect[];
}

/** 판별 유니온 결과 */
export type AutoIngestResult<T> = { ok: true; value: T } | AutoIngestFailure;

const SIMILAR_TITLE_MESSAGE = 'auto_ingest_similar_title';
const MISSING_FUNCTION_CODES = new Set(['PGRST202', '42883']);
/** 교착(40P01)·직렬화 실패(40001) — 적재기와 겹쳤다, 다시 누르면 된다 */
const RETRYABLE_CODES = new Set(['40P01', '40001']);

/** 오류 → 코드 */
export function rpcErrorFailure(error: RpcErrorLike): AutoIngestFailure {
  if (error.code !== undefined && MISSING_FUNCTION_CODES.has(error.code)) return { ok: false, code: 'missing_function' };
  if (error.message === SIMILAR_TITLE_MESSAGE) {
    return { ok: false, code: 'similar_title', suspects: parseSuspects(error.details) };
  }
  if (error.code !== undefined && RETRYABLE_CODES.has(error.code)) return { ok: false, code: 'busy' };
  if (error.code === '42501') return { ok: false, code: 'denied' };
  if (error.code === '22023') return { ok: false, code: 'invalid_argument' };
  if (error.code === 'P0002') return { ok: false, code: 'missing_row' };
  return { ok: false, code: 'db_error' };
}

/** 응답 모양이 틀림 */
export const BAD_RESPONSE: AutoIngestFailure = { ok: false, code: 'bad_response' };

const isActionCode = (v: unknown): v is AutoIngestActionCode =>
  typeof v === 'string' && (AUTO_INGEST_ACTION_CODES as readonly string[]).includes(v);

/** {ok:false, code, part?} 응답 → 실패(모르는 코드면 bad_response) */
export function actionFailure(value: Record<string, unknown>): AutoIngestFailure {
  if (!isActionCode(value.code)) return BAD_RESPONSE;
  const failure: AutoIngestFailure = { ok: false, code: value.code };
  const part = DRAFT_ERROR_PARTS.find((p) => p === value.part);
  if (part !== undefined) failure.part = part;
  return failure;
}

/** RPC 하나를 부르고 data 를 돌려준다(오류는 코드로) */
export async function callRpc(
  client: AutoIngestRpcClient,
  fn: string,
  args: Record<string, unknown>,
): Promise<AutoIngestResult<unknown>> {
  const { data, error } = await client.rpc(fn, args);
  if (error) return rpcErrorFailure(error);
  return { ok: true, value: data };
}

/**
 * {ok:true, …} | {ok:false, code} 꼴 jsonb 응답을 읽는다 — 성공이면 read 로 값을 만든다(못 만들면 bad_response).
 */
export async function callAction<T>(
  client: AutoIngestRpcClient,
  fn: string,
  args: Record<string, unknown>,
  read: (value: Record<string, unknown>) => T | null,
): Promise<AutoIngestResult<T>> {
  const res = await callRpc(client, fn, args);
  if (!res.ok) return res;
  if (!isRecord(res.value)) return BAD_RESPONSE;
  if (res.value.ok !== true) return res.value.ok === false ? actionFailure(res.value) : BAD_RESPONSE;
  const value = read(res.value);
  return value === null ? BAD_RESPONSE : { ok: true, value };
}
