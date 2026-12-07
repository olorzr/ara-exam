'use client';

import { useState } from 'react';
import { Send } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { gradeSyncFailureMessage, OMR_TEMPLATE_MISMATCH_MESSAGE } from '@/lib/grade-sync-client';
import { GRADE_SYNC_TIMED_OUT, requestPaperSyncWithin } from '@/lib/problem-paper/grade-sync-wait';

interface PaperGradeSyncButtonProps {
  paperId: string;
  /**
   * 이 화면이 보고 있는 문제지 판(`updated_at`) — 발신 라우트가 지금 판과 다르면 등록하지 않는다. 다른 곳에서 고친 뒤 이
   * 화면에서 보내면 화면에 없는 정답표가 올라가 인쇄물과 어긋나기 때문이다(코덱스 4R)
   */
  revision?: string;
  /**
   * 보내기가 끝났다(성공이든 실패든). `settled` 는 요청이 기한 안에 끝났는가 — 끝났으면 `requestPaperSyncWithin` 이 이미
   * 끝남 신호를 울려 보기 화면이 반영 대기를 다시 묻는다(코덱스 79R — 여기서 또 물으면 상태를 두 번 읽고, 하나가 멈추면
   * 인쇄·'카드 PDF' 가 그 읽기를 8초 기다렸다). 기한을 넘겼으면 신호가 아직 안 왔으니 부르는 쪽이 직접 묻는다
   */
  onSynced?: (settled: boolean) => void;
}

/**
 * OMR 문제지를 학원 성적 시스템에 (다시) 등록하는 단추.
 *
 * 만들 때 한 번 자동으로 보내지만(fire-and-forget), 연동이 잠깐 막혔거나 경고 토스트를 놓쳤으면
 * 여기서 다시 보낸다 — 수신부가 멱등이라 여러 번 눌러도 시험이 늘지 않는다. 등록 상태를 이 앱에
 * 저장하지 않으므로(진실은 성적 시스템에 있다) 결과는 **응답을 그대로** 알린다.
 * 기다림에는 기한이 있다(`GRADE_SYNC_WAIT_MS`, 코덱스 38R) — 멈춘 요청이 이 화면이 살아 있는 동안 단추를 잠갔다. 넘기면 단추를
 * 풀고 반영 대기를 다시 묻는다(요청이 늦게 끝나면 `usePaperSyncHold` 가 신호를 받아 또 묻는다).
 */
export default function PaperGradeSyncButton({ paperId, revision, onSynced }: PaperGradeSyncButtonProps) {
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true);
    let settled = false;
    try {
      const body: { paperId: string } & Record<string, string> = revision ? { paperId, revision } : { paperId };
      const res = await requestPaperSyncWithin(body);
      settled = res !== GRADE_SYNC_TIMED_OUT;
      if (res === GRADE_SYNC_TIMED_OUT) {
        toast.warning("학원 성적 등록의 답을 아직 못 받았어요. 잠시 뒤 '반영 대기' 가 남아 있으면 다시 눌러 주세요.");
        return;
      }
      if (res === null) {
        toast.error('로그인이 만료됐어요. 새로고침 후 다시 눌러 주세요.');
        return;
      }
      const failure = gradeSyncFailureMessage(res);
      if (failure) {
        toast.error(`학원 성적 등록 실패 — ${failure}`);
        return;
      }
      const result = res?.result;
      const where = result?.teacher ? `'문제은행 시험지 › ${result.teacher}' 폴더` : '문제은행 시험지 폴더';
      // 카드가 다르면 어느 갈래든 알린다 — 더 새 판(stale)이 다른 카드를 붙였을 수도 있다(코덱스 1R)
      if (res?.omrTemplateMismatch) toast.warning(OMR_TEMPLATE_MISMATCH_MESSAGE, { duration: 12000 });
      if (result?.stale) {
        toast.info('이미 더 새로 고친 정답표가 학원 성적에 들어가 있어요.');
        return;
      }
      // 채점을 시작한 시험은 정답표가 얼어 있어 고친 값이 반영되지 않는다 — '보냈어요' 라고 먼저 말하지 않는다(코덱스 94R, 만들기·고치기와 같은 갈래)
      if (result?.answerKeyFrozen) {
        toast.warning('이미 채점한 시험이라 정답표는 바뀌지 않았어요. 고친 정답이 필요하면 원장님께 알려 주세요.', { duration: 12000 });
        return;
      }
      toast.success(`${where}에 ${result?.created ? '새로 등록했어요' : '다시 보냈어요(이미 등록돼 있었어요)'}.`);
      if (result?.omrTemplateDetached) toast.warning('정답표가 OMR 로 채점할 수 없는 모양이라 OMR 양식을 뗐어요.');
    } finally {
      setBusy(false);
      onSynced?.(settled);
    }
  };

  return (
    <Button type="button" size="sm" variant="outline" onClick={send} disabled={busy} data-no-print>
      <Send className="h-3.5 w-3.5" />
      <span className="ml-1">{busy ? '보내는 중…' : '학원 성적에 등록'}</span>
    </Button>
  );
}
