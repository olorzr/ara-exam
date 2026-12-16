/**
 * 미니 모의고사 RPC 거절 → 사유·상태 코드·안내 문구 (순수, 2026-12-15).
 *
 * sql/138 함수는 HINT 토큰으로 거절 까닭을 싣는다 — ⚠️ 토큰 목록은 그 파일과 같아야 한다(sql-mirror.test 가 대조한다).
 */

/** 거절 까닭 */
export const MINI_MOCK_REJECTIONS = [
  'invalid', 'not_found', 'confirmed', 'conflict', 'no_candidate', 'stale', 'changed', 'busy', 'unchecked',
] as const;
export type MiniMockRejection = (typeof MINI_MOCK_REJECTIONS)[number];

/**
 * 학원 시스템 자동 확정만 받는 거절 — 이 앱 라우트는 받지 않아 위 목록에 넣지 않는다(코덱스 r62).
 * `calendar`: 자동 뽑기·자동 확정·자동 다시 뽑기가 헤더 `x-ara-mini-mock-rev` 로 실은 달력 판이 지금과 다르다.
 * 선생님 라우트는 그 헤더를 싣지 않으므로 SQL 이 이 검사를 건너뛴다.
 */
export const MINI_MOCK_AUTO_ONLY_HINTS = ['calendar'] as const;

/** 까닭별 HTTP 상태 */
const STATUS: Record<MiniMockRejection, number> = {
  invalid: 400, not_found: 404, confirmed: 409, conflict: 409, no_candidate: 409, stale: 409, changed: 409, busy: 409, unchecked: 409,
};

/** 까닭별 안내 — 선생님이 다음에 무엇을 할지 드러나게 */
export const MINI_MOCK_MESSAGES: Record<MiniMockRejection | 'failed', string> = {
  invalid: '요청이 올바르지 않았어요. 새로고침한 뒤 다시 해 주세요.',
  not_found: '회차를 찾지 못했어요. 새로고침해 주세요.',
  confirmed: '이미 확정한 회차예요. 새로고침하면 만든 문제지가 보여요.',
  conflict: '그 사이 다른 선생님이 바꿨어요. 새로고침한 뒤 다시 봐 주세요.',
  no_candidate: '이 자리에 넣을 지문이 더 없어요. 원장님께 알려 주세요.',
  stale: '뽑은 뒤 문제 은행에서 바뀐 지문이 있어요. 표시된 자리를 바꿔 뽑은 뒤 확인해 주세요.',
  changed: '보던 사이 지문 내용이 바뀌었어요 — 새로 불러온 화면을 확인하고 다시 눌러 주세요.',
  busy: '지금 그 지문을 고치거나 다시 올리는 중이에요. 잠시 뒤 다시 눌러 주세요.',
  // 자동 확정(학원 시스템)만 받는 거절 — 선생님 확인은 늘 미리보기의 token 을 싣는다
  unchecked: '그림을 열어 확인하지 못했어요. 새로고침한 뒤 다시 눌러 주세요.',
  failed: '처리하지 못했어요. 잠시 뒤 다시 해 주세요.',
};

/** 보낸 뒤 답을 제대로 못 받았을 때(기한 · 끊김 · 읽지 못할 응답) — 서버는 이미 처리했을 수 있어 실패라고 하지 않는다(코덱스 r96·r97) */
export const MINI_MOCK_UNCONFIRMED_MESSAGE =
  '응답을 제대로 받지 못해 됐는지 확인하지 못했어요. 새로 불러온 화면을 보고, 그대로면 다시 눌러 주세요.';

/** DB 가 문장 시한(8초)을 넘겨 스스로 멈췄을 때의 SQLSTATE — 통째로 되돌아가 바뀐 것이 없다 */
const STATEMENT_TIMEOUT_CODE = '57014';

/** 시한을 넘겼을 때의 안내 — 다시 할 수 있는 거절(busy)로 돌려준다 */
export const MINI_MOCK_TIMED_OUT_MESSAGE = '시간이 오래 걸려 멈췄어요. 바뀐 것은 없으니 잠시 뒤 다시 눌러 주세요.';

/** DB 나 PostgREST 가 스스로 답한 오류 코드 — 이 모양이 아니면 DB 까지 갔는지, 커밋했는지 모른다(연결 끊김 · 게이트웨이 오류) */
const ANSWERED_CODE = /^(?:[0-9A-Z]{5}|PGRST[0-9A-Z]+)$/;

/** 학원 시스템 등록 함수(mig645·646)가 거절한 회차 — 이미 다른 내용으로 등록됐거나 성적이 들어 있다 */
const REGISTER_REJECTIONS = ['MINI_MOCK_ALREADY_REGISTERED', 'MINI_MOCK_LOCKED'] as const;

/** 학원 시스템이 회차 등록을 거절했을 때의 안내 — 확정은 통째로 되돌아가 회차는 초안 그대로다 */
export const MINI_MOCK_REGISTERED_MESSAGE =
  '학원 시스템에 이 회차가 이미 다른 내용으로 등록돼 있어 확정하지 못했어요. 원장님께 알려 주세요.';

/** 라우트가 돌려줄 거절 */
export interface MiniMockFailure {
  reason: MiniMockRejection | 'registered' | 'failed';
  status: number;
  message: string;
}

/**
 * PostgREST 오류를 거절로 읽는다. 모르는 오류는 `failed`(500) — DB 가 답한 코드가 없으면 결과를 모른다고 알린다.
 * @param error - supabase-js 오류(`code`·`hint`·`message`)
 * @returns 사유·상태·문구 — 뽑은 뒤 바뀐 자리면 문구에 그 자리를 붙인다
 */
export function miniMockFailureOf(
  error: { code?: string; hint?: string | null; message?: string; details?: string | null },
): MiniMockFailure {
  const hint = error.hint ?? '';
  const message = error.message ?? '';
  if (REGISTER_REJECTIONS.some((code) => message.startsWith(`${code}:`))) {
    return { reason: 'registered', status: 409, message: MINI_MOCK_REGISTERED_MESSAGE };
  }
  if (error.code === STATEMENT_TIMEOUT_CODE) {
    return { reason: 'busy', status: STATUS.busy, message: MINI_MOCK_TIMED_OUT_MESSAGE };
  }
  if (!(MINI_MOCK_REJECTIONS as readonly string[]).includes(hint)) {
    const message = ANSWERED_CODE.test(error.code ?? '') ? MINI_MOCK_MESSAGES.failed : MINI_MOCK_UNCONFIRMED_MESSAGE;
    return { reason: 'failed', status: 500, message };
  }
  const reason = hint as MiniMockRejection;
  const slots = reason === 'stale' && error.details ? ` (${error.details})` : '';
  return { reason, status: STATUS[reason], message: `${MINI_MOCK_MESSAGES[reason]}${slots}` };
}
