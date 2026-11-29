'use client';

import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { announceReport, provesNotSaved } from '@/components/problem-report/report-submit';
import { submitProblemReport, type ReportInput } from '@/lib/problem-report/queries';

/** 결과를 모르는 저장 다루기 */
export interface PendingReportView {
  /** 결과를 모르는 채 남은 저장(없으면 null) — 있으면 신고 단추를 잠그지 않는다(확정하러 눌러야 한다) */
  pending: ReportInput | null;
  /** 결과를 모르는 채 끊긴 저장을 **보낸 그대로** 남긴다 */
  remember: (input: ReportInput) => void;
  /**
   * 남은 저장을 먼저 확정한다(판 확인보다 먼저 — 그사이 문항이 지워지거나 문제지가 바뀌어도 이미 저장된 신고를 찾는다, 38R).
   * @returns 저장돼 있었으면 true(알리고 창을 닫았다), 남은 것이 없거나 저장되지 않았으면 false(지금 내용으로 보낸다),
   *   또 결과를 모르면 null(이번 누름은 끝)
   */
  settle: () => Promise<boolean | null>;
  /** 창을 닫아도 되나 — 결과를 모르는 저장이 남았으면 묻는다(닫으면 다시 확인할 길이 없다, 41R) */
  confirmDiscard: () => boolean;
}

/**
 * 신고 저장이 응답 없이 끊겼을 때 — 고친 내용을 같은 요청 번호로 보내면 서버는 처음 신고를 돌려주고 창은 고친 것이 저장된 줄 안다.
 * 그래서 끊긴 저장을 보낸 그대로 기억해 다음 누름이 먼저 확정한다(코덱스 38R).
 * @param onClose - 창 닫기
 * @returns 남은 저장 · 기억 · 확정
 */
export function usePendingReport(onClose: () => void): PendingReportView {
  const [pending, setPending] = useState<ReportInput | null>(null);
  const remember = useCallback((input: ReportInput) => setPending(input), []);
  const settle = useCallback(async () => {
    if (!pending) return false;
    try {
      const id = await submitProblemReport(pending);
      setPending(null);
      await announceReport(id, true);
      onClose();
      return true;
    } catch (e) {
      // RPC 가 스스로 거절했으면 앞 신고는 저장되지 않았다(같은 번호면 이미 저장된 신고를 먼저 돌려준다) — 지금 내용으로 새로 보낸다
      if (provesNotSaved(e)) {
        setPending(null);
        return false;
      }
      // 끊김·인증 만료 등 — 앞 신고에 대해 아무것도 모른다. 남긴다(39R)
      toast.error('앞에서 보낸 신고가 저장됐는지 아직 확인하지 못했어요. 연결·로그인을 확인하고 다시 눌러 주세요.');
      return null;
    }
  }, [pending, onClose]);
  const confirmDiscard = useCallback(() => !pending || window.confirm(
    '앞에서 보낸 신고가 저장됐는지 아직 몰라요. 창을 닫으면 다시 확인할 수 없어요(다시 신고하면 두 번 들어갈 수 있어요). 닫을까요?',
  ), [pending]);
  return { pending, remember, settle, confirmDiscard };
}
