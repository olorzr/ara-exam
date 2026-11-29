'use client';

import type { ReportInput } from '@/lib/problem-report/queries';
import { REPORT_CATEGORY_LABELS } from '@/lib/problem-report/types';

/**
 * 결과를 모르는 저장이 남았다는 안내 — 신고 단추('앞의 신고 다시 보내기')는 이 내용을 그대로 다시 보낸다(지금 고친 내용이 아니다, 39R).
 * @param props - 남은 저장의 내용
 * @returns 안내 줄
 */
export default function PendingReportNotice({ input, label }: { input: ReportInput; label?: string }) {
  return (
    <p role="status" className="rounded-md bg-amber-50 px-3 py-2 text-xs break-keep [overflow-wrap:anywhere] text-amber-900 sm:col-span-2">
      앞에서 보낸 신고가 저장됐는지 모르는 채 연결이 끊겼어요. 아래 단추는 그때 보낸 내용
      ({label ? <><bdi>{label}</bdi> · </> : null}{REPORT_CATEGORY_LABELS[input.category]}{input.note ? <> · <bdi>{input.note}</bdi></> : null})을 그대로 다시 보내요.
      이미 저장돼 있었으면 새로 저장하지 않아요.
    </p>
  );
}
