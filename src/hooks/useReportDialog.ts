'use client';

import { useCallback, useState } from 'react';
import type { ReportTarget } from '@/lib/problem-report/report-target';

/** 신고 창 한 벌의 상태 */
export interface ReportDialogState {
  /** 마지막으로 연 대상 — 닫은 뒤에도 남는다(닫히는 동안 창이 그대로 그려지게) */
  target: ReportTarget | null;
  /** 연 횟수 — 창의 `key` 다. 열 때마다 새로 마운트해 앞에 친 글·고른 번호가 남지 않는다 */
  round: number;
  open: boolean;
  show: (target: ReportTarget) => void;
  close: () => void;
}

/**
 * 오류 신고 창 상태 — 단추 하나(`ProblemReportButton`)도, 카드 여러 장이 나눠 쓰는 화면 한 벌도 이것을 쓴다.
 *
 * 카드마다 창을 품지 않는 까닭: React 이벤트는 포털을 지나 **React 조상**으로 올라온다. 창이 카드 안에 있으면
 * 창 안을 누를 때마다 카드의 click(상세 창 열기)·keydown 이 함께 돈다. 그래서 창은 화면 수준에 한 벌만 둔다.
 * @returns 창 상태와 열기·닫기
 */
export function useReportDialog(): ReportDialogState {
  const [target, setTarget] = useState<ReportTarget | null>(null);
  const [round, setRound] = useState(0);
  const [open, setOpen] = useState(false);
  const show = useCallback((next: ReportTarget) => {
    setTarget(next);
    setRound((n) => n + 1);
    setOpen(true);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  return { target, round, open, show, close };
}
