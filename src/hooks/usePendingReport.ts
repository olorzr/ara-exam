'use client';

import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { announceReport, provesNotSaved } from '@/components/problem-report/report-submit';
import { currentUserId, submitProblemReport, type ReportInput } from '@/lib/problem-report/queries';

/** 남은 저장 확정의 결과 — `notSaved` 면 RPC 가 거절한 오류(판 충돌이면 거절 뒤처리를 똑같이 건다, 44R) */
export type SettleResult = { outcome: 'saved' | 'unknown' } | { outcome: 'notSaved'; error: unknown };

/** 결과를 모르는 저장 다루기 */
export interface PendingReportView {
  /** 결과를 모르는 채 남은 저장(없으면 null) — 있으면 신고 단추를 잠그지 않는다(확정하러 눌러야 한다) */
  pending: ReportInput | null;
  /** 결과를 모르는 채 끊긴 저장을 **보낸 그대로**, 보낸 계정과 함께 남긴다 */
  remember: (input: ReportInput, userId: string | null) => void;
  /**
   * 남은 저장을 먼저 확정한다(판 확인보다 먼저 — 그사이 문항이 지워지거나 문제지가 바뀌어도 이미 저장된 신고를 찾는다, 38R).
   * 보낸 계정과 지금 계정이 다르면 보내지 않는다(44R).
   * @returns `saved`(알리고 창을 닫았다) · `notSaved`(RPC 가 거절 — 앞 저장은 없다) · `unknown`(또 모름·다른 계정 — 남긴다)
   */
  settle: () => Promise<SettleResult>;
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
  const [entry, setEntry] = useState<{ input: ReportInput; userId: string | null } | null>(null);
  const pending = entry?.input ?? null;
  const remember = useCallback((input: ReportInput, userId: string | null) => setEntry({ input, userId }), []);
  const settle = useCallback(async (): Promise<SettleResult> => {
    if (!entry) return { outcome: 'unknown' };
    // 다른 탭에서 계정이 바뀌었으면 같은 요청 번호도 다른 사람 것이다 — 보내지 않는다(44R)
    if ((await currentUserId()) !== entry.userId) {
      toast.error('다른 계정으로 바뀌었어요. 처음 신고한 계정으로 돌아와 다시 눌러 주세요.');
      return { outcome: 'unknown' };
    }
    try {
      const id = await submitProblemReport(entry.input);
      setEntry(null);
      await announceReport(id, true);
      onClose();
      return { outcome: 'saved' };
    } catch (e) {
      // RPC 가 스스로 거절했으면 앞 신고는 저장되지 않았다(같은 번호면 이미 저장된 신고를 먼저 돌려준다)
      if (provesNotSaved(e)) {
        setEntry(null);
        return { outcome: 'notSaved', error: e };
      }
      // 끊김·인증 만료 등 — 앞 신고에 대해 아무것도 모른다. 남긴다(39R)
      toast.error('앞에서 보낸 신고가 저장됐는지 아직 확인하지 못했어요. 연결·로그인을 확인하고 다시 눌러 주세요.');
      return { outcome: 'unknown' };
    }
  }, [entry, onClose]);
  const confirmDiscard = useCallback(() => !pending || window.confirm(
    '앞에서 보낸 신고가 저장됐는지 아직 몰라요. 창을 닫으면 다시 확인할 수 없어요(다시 신고하면 두 번 들어갈 수 있어요). 닫을까요?',
  ), [pending]);
  return { pending, remember, settle, confirmDiscard };
}
