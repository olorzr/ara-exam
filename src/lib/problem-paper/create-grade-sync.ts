import { toast } from 'sonner';
import { fireGradeSync, gradeSyncFailureMessage, OMR_TEMPLATE_MISMATCH_MESSAGE } from '@/lib/grade-sync-client';
import { GRADE_SYNC_TIMED_OUT, GRADE_SYNC_WAIT_MS, requestPaperSyncWithin } from './grade-sync-wait';
import type { PaperSettings } from '@/types/problem-bank';

/** 새 문제지 성적 등록이 못 닿았을 때 다시 보내는 길 — 보기 화면 단추 이름 그대로 */
const RESEND_HINT = "문제지 화면의 '학원 성적에 등록' 으로 다시 보내 주세요.";
const FAILURE_TOAST_MS = 10_000;
/** 카드 문제지의 등록을 기다리는 최대 시간(코덱스 37R) — 세 기다림이 같은 값을 쓴다([grade-sync-wait.ts](./grade-sync-wait.ts)) */
export const CREATE_SYNC_TIMEOUT_MS = GRADE_SYNC_WAIT_MS;

/**
 * 방금 만든 문제지를 학원 성적에 등록하고 결과를 알린다 — 던지지 않는다.
 *
 * ⚠️ **카드를 고른 OMR 문제지는 등록을 기다린다**(코덱스 36R). 그 문제지는 만들 때부터 '반영 대기' 표시가 있어(sql/122
 * `trg_problem_papers_card_pending`) 성적 시스템이 카드를 확인해 줘야 보기 화면이 인쇄를 연다 — 쏘고 떠나면 보기 화면이
 * '반영 대기' 로 열린다. 그래서 저장 단추의 '저장 중' 이 등록까지 덮고, 결과를 글로 알린다.
 * 기다림은 `CREATE_SYNC_TIMEOUT_MS` 까지다(코덱스 37R — 멈추면 '확인 못 함' 으로 알리고 문제지 id 를 돌려준다. 요청은 keepalive 로
 * 계속 가고, 늦게 끝나면 열린 보기 화면이 반영 대기를 다시 묻는다 — 코덱스 38R).
 * 카드 없는 OMR 문제지(옛 90A 기본)는 예전처럼 쏘고 떠난다(표시가 없다). OMR 이 아니면 등록하지 않는다.
 * @param paperId - 만든 문제지 id
 * @param settings - 만들 때 보낸 설정
 */
export async function registerCreatedPaper(paperId: string, settings: PaperSettings): Promise<void> {
  if (!settings.omr) {
    toast.success('문제지를 만들었어요.');
    return;
  }
  if (!settings.omrCard) {
    fireGradeSync('/api/sync-paper-to-grades', { paperId });
    // ⚠️ 등록은 기다리지 않으므로 '등록했어요' 라고 말하지 않는다 — 실패하면 경고 토스트가 따로 뜬다
    toast.success('문제지를 만들었어요. 학원 성적에도 등록하는 중이에요.');
    return;
  }
  const res = await requestPaperSyncWithin({ paperId }, { keepalive: true });
  if (res === GRADE_SYNC_TIMED_OUT) {
    toast.warning(`문제지는 만들었지만 학원 성적 등록을 아직 확인하지 못했어요. 문제지 화면에 '반영 대기' 가 남아 있으면 ${RESEND_HINT}`, { duration: FAILURE_TOAST_MS });
    return;
  }
  const failure = res === null ? '로그인이 만료됐어요' : gradeSyncFailureMessage(res);
  if (failure) {
    toast.warning(`문제지는 만들었지만 학원 성적에 등록하지 못했어요 — ${failure}. ${RESEND_HINT}`, { duration: FAILURE_TOAST_MS });
    return;
  }
  const cardMismatch = res?.omrTemplateMismatch === true;
  // stale = 다른 탭이 더 새 판을 이미 등록했다(늦게 닿은 이 요청은 받아들여지지 않았다) — '등록했어요' 라고 말하지 않는다(코덱스 92R, 고치기·다시 보내기와 같은 글)
  if (res?.result?.stale) {
    toast.info('문제지를 만들었어요. 그 사이 다른 곳에서 더 새로 고친 문제지가 학원 성적에 이미 들어가 있어서, 정답표는 그 판 그대로예요.', { duration: FAILURE_TOAST_MS });
    if (cardMismatch) toast.warning(OMR_TEMPLATE_MISMATCH_MESSAGE, { duration: FAILURE_TOAST_MS });
    return;
  }
  // answerKeyFrozen = 다른 탭이 먼저 등록하고 채점이 시작된 뒤 닿았다 — 정답표는 옛것 그대로라 '등록했어요' 라고 말하지 않는다(코덱스 93R, 고치기의 frozen 과 같은 글)
  if (res?.result?.answerKeyFrozen) {
    toast.error('문제지는 만들었지만, 그 사이 채점이 시작돼 학원 성적의 정답표는 바뀌지 않았어요. 원장님께 알려 주세요.', { duration: FAILURE_TOAST_MS });
    if (cardMismatch) toast.warning(OMR_TEMPLATE_MISMATCH_MESSAGE, { duration: FAILURE_TOAST_MS });
    return;
  }
  if (cardMismatch) {
    toast.success('문제지를 만들었어요.');
    toast.warning(OMR_TEMPLATE_MISMATCH_MESSAGE, { duration: FAILURE_TOAST_MS });
    return;
  }
  toast.success('문제지를 만들고 학원 성적에도 등록했어요.');
}
