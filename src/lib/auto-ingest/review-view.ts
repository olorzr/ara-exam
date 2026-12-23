/**
 * 확인 화면 라우트(`/api/auto-ingest/*`)의 응답 모양 · 거절 코드 → HTTP 상태 표 · 화면 글(순수 — 브라우저에서 가져와도 된다).
 *
 * 거절 코드 → 상태는 **이 표 한 곳**에서 정한다(라우트마다 따로 정하지 않는다). 화면은 상태가 아니라 코드로 글을 고른다.
 */
import type { AutoIngestErrorCode } from './rpc';
import { MAX_DRAFT_EDITS } from './draft-edits';
import { isAutoIngestState } from './job-row';
import { ASSETS_MAX_ATTEMPTS, type AutoIngestJob, type AutoIngestReason, type AutoIngestState, type DraftFigure,
  type SimilarTitleSuspect } from './types';

/** 라우트가 스스로 내는 거절 코드(RPC 코드 밖) */
export const ROUTE_ERROR_CODES = [
  'unauthorized', 'bad_id', 'bad_body', 'bad_edit', 'too_many_edits', 'duplicate_work', 'split_work', 'duplicate_number', 'bad_page', 'photos_unavailable',
  'commit_unknown', 'failed',
] as const;
export type RouteErrorCode = (typeof ROUTE_ERROR_CODES)[number];

/** 화면이 받는 거절 코드 전부 */
export type ReviewErrorCode = AutoIngestErrorCode | RouteErrorCode;

/** 거절 코드 → HTTP 상태(한 곳) */
export const REVIEW_HTTP_STATUS: Record<ReviewErrorCode, number> = {
  unauthorized: 401,
  bad_id: 400,
  bad_body: 400,
  invalid_argument: 400,
  forbidden: 403,
  denied: 403,
  not_found: 404,
  missing_row: 404,
  not_ready: 409,
  stale_rev: 409,
  blocked: 409,
  busy: 409,
  already_in_bank: 409,
  similar_title: 409,
  lease_lost: 409,
  analysis_changed: 409,
  confirm_lost: 409,
  assets_publishing: 409,
  // 분석이 지워진 확인 전 작업 — 초안 보기·고치기·넣기 모두(코덱스 11R)
  analysis_gone: 410,
  // 분석의 사진 칸이 비거나 바뀌어 닫힌 작업(코덱스 26R)
  photo_changed: 410,
  expired: 410,
  photos_unavailable: 410,
  bad_draft: 422,
  bad_edit: 422,
  too_many_edits: 422,
  duplicate_work: 422,
  split_work: 422,
  duplicate_number: 422,
  bad_page: 400,
  failed: 500,
  db_error: 500,
  bad_response: 502,
  commit_unknown: 502,
  missing_function: 503,
};

/**
 * 거절 코드의 HTTP 상태.
 * @param code - 거절 코드
 * @returns 상태
 */
export function reviewHttpStatus(code: ReviewErrorCode): number {
  return REVIEW_HTTP_STATUS[code];
}

/** 화면 글(코드마다) */
const MESSAGES: Record<ReviewErrorCode, string> = {
  unauthorized: '로그인이 풀렸어요. 다시 로그인해 주세요.',
  bad_id: '주소가 잘못됐어요.',
  bad_body: '요청이 잘못됐어요. 새로 고쳐 다시 해 주세요.',
  invalid_argument: '요청이 잘못됐어요. 새로 고쳐 다시 해 주세요.',
  forbidden: '이 초안은 올린 선생님과 원장님만 볼 수 있어요.',
  denied: '권한이 없어요.',
  not_found: '초안을 찾지 못했어요. 이미 버렸거나 넣었을 수 있어요.',
  missing_row: '초안을 찾지 못했어요.',
  not_ready: '지금은 확인할 수 있는 상태가 아니에요. 새로 고쳐 상태를 봐 주세요.',
  stale_rev: '다른 곳에서 이 초안을 고쳤어요. 새로 고쳐 다시 읽은 뒤 고쳐 주세요.',
  blocked: '먼저 해결해야 할 곳이 있어 넣을 수 없어요.',
  busy: '같은 시험을 다른 곳에서 넣는 중이에요. 잠시(몇 분) 뒤 다시 눌러 주세요.',
  already_in_bank: '문제은행에 같은 시험이 이미 있어요. 이 초안은 닫혔어요.',
  similar_title: '은행에 이미 있는 작품과 이름이 닮았어요. 작품명을 확인해 주세요.',
  lease_lost: '초안을 만드는 중이에요. 잠시 뒤 다시 봐 주세요.',
  analysis_gone: '내신 분석이 지워져 이 초안은 닫혔어요.',
  photo_changed: '내신 분석이 사진이 아닌 글로 바뀌었거나 다른 사진으로 바뀌어 이 초안은 닫혔어요.',
  analysis_changed: '분석이 바뀌어 이 초안은 넣을 수 없어요 — 버려 주세요.',
  confirm_lost: '넣는 데 너무 오래 걸려 멈췄어요. 새로 고쳐 상태를 본 뒤 다시 눌러 주세요.',
  assets_publishing: '같은 시험의 그림을 아직 올리는 중이에요 — 잠시 뒤 다시 눌러 주세요.',
  expired: '확인 기한(30일)이 지났어요.',
  photos_unavailable: '시험지 사진을 읽지 못했어요. 사진이 정리됐을 수 있어요.',
  bad_draft: '초안 모양이 맞지 않아요. 원장님께 알려 주세요.',
  bad_edit: '고친 값이 규칙에 맞지 않아요(객관식 정답은 1~5).',
  too_many_edits: `한 번에 고친 것 ${MAX_DRAFT_EDITS}개까지 저장할 수 있어요. 먼저 [고친 것 저장] 을 누른 뒤 이어서 고쳐 주세요.`,
  duplicate_work: '한 지문에 같은 작품명이 둘이에요. 하나를 다른 이름으로 바꾼 뒤 저장해 주세요.',
  split_work: '작품명 하나에 여러 작품을 넣을 수 없어요(· 로 잇지 말고 작품마다 따로 적어 주세요).',
  duplicate_number: '같은 번호의 문항이 둘 있어요. 번호를 고치거나 하나를 빼고 저장해 주세요.',
  bad_page: '쪽 번호가 잘못됐어요.',
  failed: '잠깐 문제가 생겼어요. 다시 해 주세요.',
  db_error: '잠깐 문제가 생겼어요. 다시 해 주세요.',
  bad_response: '응답을 읽지 못했어요. 새로 고쳐 상태를 봐 주세요.',
  commit_unknown: '넣었는지 확인하지 못했어요. 잠시 뒤 새로 고쳐 상태를 봐 주세요.',
  missing_function: '자동 적재가 아직 준비되지 않았어요.',
};

/**
 * 거절 코드의 화면 글(모르는 코드면 일반 글).
 * @param code - 응답의 code
 * @returns 선생님께 보일 글
 */
export function reviewErrorMessage(code: unknown): string {
  return typeof code === 'string' && code in MESSAGES ? MESSAGES[code as ReviewErrorCode] : MESSAGES.failed;
}

/** 목록 한 줄(`GET /api/auto-ingest/mine`) */
export interface AutoIngestListItem {
  id: string;
  /** 내가 올린 작업인가(원장은 남의 작업도 본다) */
  mine: boolean;
  schoolName: string | null;
  year: number | null;
  grade: string | null;
  semester: number | null;
  examType: string | null;
  subject: string | null;
  status: AutoIngestState;
  expiresAt: string | null;
  createdAt: string;
}

/** 초안 화면의 작업(`GET /api/auto-ingest/[jobId]`) — 임대 토큰·묶음 결과는 싣지 않는다 */
export interface AutoIngestJobView extends Omit<AutoIngestListItem, 'mine'> {
  mine: boolean;
  skipReason: AutoIngestReason | null;
  draftRev: number;
  draftInvalid: boolean;
  /**
   * 넣은 뒤 쪽 사진·그림 올리기 — 'pending' 올리는 중(곧 채워짐) · 'stuck' 다섯 번 다 쓰고 임대도 끝나 멈춤 ·
   * 'abandoned' 원장이 포기함 · null 끝남/해당 없음
   */
  assets: AssetsState;
}

/** 넣은 뒤 쪽 사진·그림 올리기 상태 */
export type AssetsState = 'pending' | 'stuck' | 'abandoned' | null;

/**
 * 작업의 올리기 상태 — 'stuck' 은 시도를 다 쓰고 **올리기 임대(assetsAfter)가 끝났을 때만**(다섯째 시도 중엔 아직 'pending',
 * 코덱스 5R).
 * @param job - 작업
 * @param now - 지금(ms)
 * @returns 상태
 */
export function assetsStateOf(
  job: Pick<AutoIngestJob, 'assetsPending' | 'assetsAttempts' | 'assetsAfter' | 'assetsAbandonedAt'>, now: number = Date.now(),
): AssetsState {
  if (!job.assetsPending) return job.assetsAbandonedAt ? 'abandoned' : null;
  const leaseOver = job.assetsAfter === null || Date.parse(job.assetsAfter) <= now;
  return job.assetsAttempts >= ASSETS_MAX_ATTEMPTS && leaseOver ? 'stuck' : 'pending';
}

/** 올리기 상태의 화면 글(끝났으면 null) */
const ASSETS_MESSAGES: Record<Exclude<AssetsState, null>, string> = {
  pending: '그림·쪽 사진은 곧 채워져요(문제은행 화면에서 잠깐 비어 보일 수 있어요).',
  stuck: '그림·쪽 사진을 올리지 못했어요(시험지 사진을 못 읽었을 수 있어요). 원장님께 알려 주세요.',
  abandoned: '그림·쪽 사진 올리기를 멈췄어요(원장님이 정리함). 문제은행에서 이 시험의 쪽·그림이 비어 있을 수 있어요.',
};

/**
 * 올리기 상태의 화면 글.
 * @param state - 상태
 * @returns 글, 끝났으면 null
 */
export function assetsMessage(state: AssetsState): string | null {
  return state === null ? null : ASSETS_MESSAGES[state];
}

/**
 * 작업 행 → 화면에 보낼 모양(비밀 칸을 뺀다).
 * @param job - 작업
 * @param viewerId - 보는 사람
 * @param now - 지금(ms — 올리기 상태 판정)
 * @returns 화면 모양
 */
export function toJobView(job: AutoIngestJob, viewerId: string, now: number = Date.now()): AutoIngestJobView {
  return {
    id: job.id, mine: job.ownerId === viewerId, schoolName: job.schoolName ?? null, year: job.year ?? null,
    grade: job.grade ?? null, semester: job.semester ?? null, examType: job.examType ?? null, subject: job.subject,
    status: job.status, skipReason: job.skipReason, draftRev: job.draftRev, draftInvalid: job.draftInvalid,
    assets: assetsStateOf(job, now), expiresAt: job.expiresAt, createdAt: job.createdAt,
  };
}

/**
 * 시험 이름 한 줄 — '2025 검증중학교 중2 1학기 중간'.
 * @param job - 시험 정체 칸
 * @returns 이름(칸이 비면 '시험 정보 없음')
 */
export function examLabel(job: Pick<AutoIngestListItem, 'schoolName' | 'year' | 'grade' | 'semester' | 'examType' | 'subject'>): string {
  const parts = [
    job.year === null ? '' : String(job.year), job.schoolName ?? '', job.grade ?? '',
    job.semester === null ? '' : `${job.semester}학기`, job.examType ?? '', job.subject ?? '',
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : '시험 정보 없음';
}

/** 상태의 화면 글 */
const STATE_LABELS: Record<AutoIngestState, string> = {
  대기: '초안 만들 차례 기다림', 진행중: '초안 만드는 중', 확인대기: '확인 기다림', 완료: '문제은행에 넣음',
  건너뜀: '건너뜀', 보류: '보류', 실패: '실패', 취소: '취소됨', 만료: '기한 지남', 버림: '버림',
};

/**
 * 상태의 화면 글.
 * @param state - 작업 상태
 * @returns 글
 */
export function stateLabel(state: AutoIngestState): string {
  return STATE_LABELS[state];
}

/**
 * 초안이 없을 때의 안내 — 확인 기다림인데 없으면 모양이 어긋난 것, 만드는 중이면 기다림, 닫힌 작업이면 그 상태(코덱스 12R P3).
 * @param state - 작업 상태
 * @returns 글
 */
export function noDraftMessage(state: AutoIngestState): string {
  if (state === '확인대기') return '초안 모양이 어긋나 보여 줄 수 없어요. 버리고 사진을 다시 올려 주세요.';
  if (state === '대기' || state === '진행중') return '아직 초안을 만드는 중이에요. 잠시 뒤 다시 열어 주세요.';
  return `이 작업은 '${STATE_LABELS[state]}' 상태라 볼 초안이 없어요.`;
}

/** 넣기 응답(`POST …/confirm`) */
export type ConfirmResponse =
  | { ok: true; sourceId: string }
  | { ok: false; code: ReviewErrorCode; suspects?: SimilarTitleSuspect[] };

/** 그림 미리보기 쿼리 칸(job-photos.parseFigureQuery 와 짝) */
export const FIGURE_QUERY_KEYS = ['page', 'x', 'y', 'w', 'h'] as const;

/**
 * 그림 미리보기 주소.
 * @param jobId - 작업 id
 * @param fig - 그림 자리(0~1)
 * @returns 경로 + 쿼리
 */
export function figurePreviewUrl(jobId: string, fig: DraftFigure): string {
  const q = new URLSearchParams(FIGURE_QUERY_KEYS.map((k) => [k, String(fig[k])]));
  return `/api/auto-ingest/${jobId}/figure?${q.toString()}`;
}

/**
 * 쪽 사진 주소(이름 칸을 가린 사진).
 * @param jobId - 작업 id
 * @param n - 쪽 번호(1부터)
 * @returns 경로
 */
export function pagePreviewUrl(jobId: string, n: number): string {
  return `/api/auto-ingest/${jobId}/pages/${n}`;
}

const textOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const intOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null);

/**
 * 표 행(snake_case) → 목록 줄(모양이 틀리면 null).
 * @param row - 표 행
 * @param viewerId - 보는 사람
 * @returns 줄
 */
export function toListItem(row: Record<string, unknown>, viewerId: string): AutoIngestListItem | null {
  if (typeof row.id !== 'string' || !isAutoIngestState(row.status)) return null;
  return {
    id: row.id, mine: row.owner_id === viewerId, schoolName: textOrNull(row.school_name), year: intOrNull(row.year),
    grade: textOrNull(row.grade), semester: intOrNull(row.semester), examType: textOrNull(row.exam_type),
    subject: textOrNull(row.subject), status: row.status, expiresAt: textOrNull(row.expires_at),
    createdAt: textOrNull(row.created_at) ?? '',
  };
}
