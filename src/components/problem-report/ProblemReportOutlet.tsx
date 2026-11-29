'use client';

import type { ReportDialogState } from '@/hooks/useReportDialog';
import ProblemReportDialog from './ProblemReportDialog';

/**
 * 신고 창이 그려지는 자리 — `useReportDialog` 한 벌에 하나. 한 번도 안 열었으면 아무것도 그리지 않는다.
 * ⚠️ 카드·줄 **밖**(화면 수준)에 둘 것 — 안에 두면 창 안의 클릭이 카드로 올라온다(`useReportDialog` 주석).
 * @param props - 창 상태
 * @returns 신고 창
 */
export default function ProblemReportOutlet({ dialog }: { dialog: ReportDialogState }) {
  if (dialog.round === 0 || !dialog.target) return null;
  return <ProblemReportDialog key={dialog.round} open={dialog.open} onClose={dialog.close} target={dialog.target} />;
}
