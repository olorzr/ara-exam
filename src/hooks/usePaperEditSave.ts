'use client';

import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { OMR_CARD_NOT_SAVED_MESSAGE, omrCardKept } from '@/lib/problem-paper/omr-card-kept';
import { gradeSyncFailureMessage, OMR_TEMPLATE_MISMATCH_MESSAGE } from '@/lib/grade-sync-client';
import { GRADE_SYNC_TIMED_OUT, requestPaperSyncWithin } from '@/lib/problem-paper/grade-sync-wait';
import { omrCardChanged, toEditEntries } from '@/lib/problem-paper/edit-items';
import type { PaperSettings } from '@/types/problem-bank';
import {
  PaperEditBlockedError, PaperEditConflictError, updatePaper, type PaperEditBlock, type PaperUpdateResult,
} from '@/lib/problem-paper/paper-edit';
import { paperSaveProblem } from '@/lib/problem-paper/paper-validate';
import { isOmrCardRejection, requestOmrCardListReload } from '@/lib/problem-paper/omr-card-refresh';
import type { PaperComposer } from './usePaperComposer';

/** OMR 문제지를 저장하기 직전에 묻는 말 */
export const OMR_EDIT_CONFIRM =
  'OMR 채점 문제지예요.\n'
  + '번호가 곧 답안지 칸이라, 이미 뽑아 나눠 준 문제지가 있으면 고친 뒤 다시 뽑아야 해요.\n'
  + '저장하면 학원 성적의 정답표도 새로 등록해요. 저장할까요?';

/** OMR 카드를 바꿔 저장할 때 확인창에 덧붙이는 말 */
export const OMR_CARD_CHANGE_NOTE =
  '\n\nOMR 카드를 바꿨어요 — 이미 뽑아 둔 카드는 쓸 수 없고, 새 카드로 다시 뽑아야 해요.';

/** 학원 성적 정답표를 다시 등록한 결과 */
export type GradeResyncOutcome =
  | { kind: 'synced'; cardMismatch: boolean }
  | { kind: 'frozen'; cardMismatch: boolean }
  /** 다른 탭이 더 새로 고친 판이 이미 학원 성적에 들어가 있다 — 이 저장의 정답표는 등록되지 않았다(코덱스 48R) */
  | { kind: 'stale'; cardMismatch: boolean }
  | { kind: 'failed'; message: string }
  /** 기한 안에 답을 못 받았다 — 요청은 뒤에서 계속 간다(코덱스 38R) */
  | { kind: 'unconfirmed' };

interface PaperEditSaveArgs {
  paperId: string;
  /** 읽어 둔 문제지 `updated_at` — 글자 그대로 */
  expectUpdatedAt: string;
  /** OMR 채점 문제지인가(저장값 — 고치기 화면에서 바뀌지 않는다) */
  omr: boolean;
  /** 저장된 OMR 카드 — 바꿨으면 확인창이 알리고 새 카드를 싣는다 */
  savedCard?: PaperSettings['omrCard'];
  paper: Pick<PaperComposer, 'items' | 'title' | 'settings' | 'omrPlan'>;
}

/**
 * 수정한 OMR 문제지의 정답표를 학원 성적에 다시 등록한다 — **기다린다**(결과를 알려야 한다).
 * 못 닿아도 서버의 '반영 대기' 표시가 남아 보기 화면이 경고한다(sql/103).
 * 기다림에는 기한이 있다(`GRADE_SYNC_WAIT_MS`, 코덱스 38R) — 멈추면 저장된 문제지로 넘어가지 못하고 고치기 화면이 잠긴 채였다.
 */
async function resyncGrades(paperId: string, revision: string): Promise<GradeResyncOutcome> {
  // 방금 저장한 판을 싣는다 — 그사이 또 누가 고쳤으면 라우트가 거절하고(paper_changed) 반영 대기 표시가 남는다
  const body: { paperId: string } & Record<string, string> = revision ? { paperId, revision } : { paperId };
  const res = await requestPaperSyncWithin(body, { keepalive: true });
  if (res === GRADE_SYNC_TIMED_OUT) return { kind: 'unconfirmed' };
  if (res === null) return { kind: 'failed', message: '로그인이 만료됐어요' };
  const failure = gradeSyncFailureMessage(res);
  if (failure) return { kind: 'failed', message: failure };
  // 고른 카드와 성적 시험의 양식이 다르면(채점 시작 · 더 새 판) 어느 갈래든 따로 알린다(코덱스 1R)
  const cardMismatch = res?.omrTemplateMismatch === true;
  if (res?.result?.answerKeyFrozen) return { kind: 'frozen', cardMismatch };
  // stale = 이보다 더 새로 고친 정답표가 이미 들어가 있다(겹친 전송, Ara-system mig599) — 이 저장의 정답표를 새로 등록했다고 말하지 않는다(코덱스 48R)
  if (res?.result?.stale) return { kind: 'stale', cardMismatch };
  return { kind: 'synced', cardMismatch };
}

/** 저장 뒤 알림 — 지문 판 · 성적 반영 결과 */
function announceSaved(result: PaperUpdateResult, grades: GradeResyncOutcome | null): void {
  if (result.passageChanged.length > 0) {
    toast.info(
      `${result.passageChanged.join(', ')}번은 같은 묶음의 기존 지문으로 인쇄돼요(문제 은행의 지문이 그 뒤 바뀌었어요). `
      + '새 지문으로 바꾸려면 다시 \'수정\' 에서 그 묶음 머리의 \'최신 지문으로\' 를 눌러 주세요.',
      { duration: 10000 },
    );
  }
  if (!grades) {
    toast.success('문제지를 고쳤어요.');
    return;
  }
  if (grades.kind === 'synced') {
    toast.success('문제지를 고치고 학원 성적의 정답표도 새로 등록했어요.');
  } else if (grades.kind === 'stale') {
    toast.info('문제지를 고쳤어요. 그 사이 다른 곳에서 더 새로 고친 문제지가 학원 성적에 이미 들어가 있어서, 정답표는 그 판 그대로예요.', { duration: 10000 });
  } else if (grades.kind === 'frozen') {
    toast.error('고친 것은 저장했지만, 그 사이 채점이 시작돼 학원 성적의 정답표는 바뀌지 않았어요. 원장님께 알려 주세요.', { duration: 15000 });
  } else if (grades.kind === 'unconfirmed') {
    toast.warning("고친 것은 저장했지만 학원 성적 반영을 아직 확인하지 못했어요. 문제지 화면에 '반영 대기' 가 남아 있으면 '학원 성적에 등록' 으로 다시 보내 주세요.", { duration: 15000 });
  } else {
    toast.warning(`고친 것은 저장했지만 학원 성적에 반영하지 못했어요 — ${grades.message}. 문제지 화면의 '학원 성적에 등록' 으로 다시 보내 주세요.`, { duration: 15000 });
  }
  if ((grades.kind === 'synced' || grades.kind === 'frozen' || grades.kind === 'stale') && grades.cardMismatch) toast.warning(OMR_TEMPLATE_MISMATCH_MESSAGE, { duration: 15000 });
}

/**
 * 고친 문제지를 저장한다.
 *
 * 차례: 저장 전 검사 → (OMR 이면) 확인창 → `update_problem_paper` → (OMR 이면) 정답표 재등록을 기다림 → 알림.
 * 충돌·막힘은 화면이 띠로 보여 주도록 상태로 남긴다(캔버스는 그대로 — 무엇을 고쳤는지 볼 수 있게).
 * @param args - 문제지 id · 읽어 둔 버전 · OMR 여부 · 조합 상태
 * @returns 저장 중 · 충돌 · 막힌 까닭 · 저장 동작(성공하면 true)
 */
export function usePaperEditSave({ paperId, expectUpdatedAt, omr, savedCard, paper }: PaperEditSaveArgs) {
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [blocked, setBlocked] = useState<PaperEditBlock | null>(null);
  const { items, title, settings, omrPlan } = paper;

  const save = useCallback(async (): Promise<boolean> => {
    const problem = paperSaveProblem({ items, title, omrPlan }, 'edit');
    if (problem) {
      toast.error(problem);
      return false;
    }
    const cardChanged = omr && omrCardChanged({ omrCard: savedCard }, settings);
    if (omr && !window.confirm(OMR_EDIT_CONFIRM + (cardChanged ? OMR_CARD_CHANGE_NOTE : ''))) return false;

    setSaving(true);
    try {
      const result = await updatePaper({
        paperId, expectUpdatedAt, title, entries: toEditEntries(items),
        // 카드는 바꿨을 때만 — 안 바꾼 저장은 예전 모양 그대로 보낸다(서버가 저장값을 지킨다)
        settings: {
          columns: settings.columns, showSource: settings.showSource,
          ...(cardChanged && settings.omrCard ? { omrCard: settings.omrCard } : {}),
        },
      });
      // 바꾼 카드가 실제로 저장됐는지 — sql/122 전의 DB 면 말없이 저장값이 남는다(코덱스 45R)
      const cardLost = cardChanged && settings.omrCard ? !(await omrCardKept(paperId, result.updatedAt)) : false;
      const grades = omr ? await resyncGrades(paperId, result.updatedAt) : null;
      announceSaved(result, grades);
      if (cardLost) toast.error(OMR_CARD_NOT_SAVED_MESSAGE, { duration: 15000 });
      return true;
    } catch (e) {
      if (e instanceof PaperEditConflictError) setConflict(true);
      if (e instanceof PaperEditBlockedError) setBlocked(e.reason);
      // 카드가 그사이 없어졌거나 못 쓰게 됐다 — 고르기 칸이 목록을 다시 읽어 그 카드를 더는 내주지 않게(코덱스 14R)
      if (isOmrCardRejection(e)) requestOmrCardListReload();
      toast.error(e instanceof Error ? e.message : '저장하지 못했어요.');
      return false;
    } finally {
      setSaving(false);
    }
  }, [items, title, settings, omrPlan, omr, savedCard, paperId, expectUpdatedAt]);

  return { saving, conflict, blocked, save };
}
