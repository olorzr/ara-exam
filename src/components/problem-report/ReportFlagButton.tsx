'use client';

import { Flag } from 'lucide-react';

interface ReportFlagButtonProps {
  /** 화면 읽기용 이름 — 어느 문항인지까지('17번 문항 오류 신고') */
  label: string;
  onClick: () => void;
}

/**
 * 문항 카드·담은 문항 줄의 작은 '신고' 단추(깃발 + 글자 — 아이콘만이면 눈에 안 띈다).
 * 누르면 카드의 click(상세 창 열기)으로 번지지 않는다.
 * @param props - 이름과 누름
 * @returns 단추
 */
export default function ReportFlagButton({ label, onClick }: ReportFlagButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title="이 문항 오류 신고"
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      className="inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-[11px] font-semibold text-gray-500 hover:bg-red-50 hover:text-red-700 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
    >
      <Flag className="h-3 w-3" aria-hidden="true" />
      신고
    </button>
  );
}
