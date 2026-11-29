'use client';

import type { PaperItemRef } from '@/lib/problem-report/queries';
import { reportExcerpt } from '@/lib/problem-report/types';
import ReportNumberGrid from './ReportNumberGrid';
import { VisibleText } from './ReportValueParts';

interface ReportItemPickerProps {
  /** 문제지 항목들(읽는 중이면 null) */
  items: PaperItemRef[] | null;
  /** 화면이 본 판과 지금 판이 다르다 */
  stale: boolean;
  itemId: string;
  onChange: (id: string) => void;
  busy: boolean;
  picked: PaperItemRef | null;
  pickedNo: number;
  pickedOriginLabel: string;
  /** 되살린 신고의 원래 번호가 지금 문제지에 없다 — 그 번호를 보이며 다시 고르게 한다(글에 붙이면 1,000자 상한을 넘는다, 58R) */
  retargetHint?: string;
}

/**
 * 문제지 신고의 번호 고르기 — 번호판과 고른 문항의 글 확인(신고 창에서 뗐다, 300줄).
 * @param props - 항목·고른 번호
 * @returns 번호 고르기 칸
 */
export default function ReportItemPicker({
  items, stale, itemId, onChange, busy, picked, pickedNo, pickedOriginLabel, retargetHint,
}: ReportItemPickerProps) {
  return (
  <div className="space-y-1 text-sm">
    <span className="text-gray-600">몇 번 문항인가요?</span>
    {items === null ? (
      <p className="text-gray-400">문항을 불러오는 중…</p>
    ) : stale ? (
      <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
        이 문제지가 다른 곳에서 바뀌었어요. 화면을 새로 고친 뒤 다시 신고해 주세요 — 번호가 달라졌을 수 있어요.
      </p>
    ) : items.length === 0 ? (
      <p className="text-gray-400">이 문제지에 문항이 없어요.</p>
    ) : (
      <ReportNumberGrid items={items} value={itemId} onChange={onChange} disabled={busy} />
    )}
    {retargetHint && !itemId && (
      <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
        앞 신고는 <bdi>{retargetHint}</bdi> 문항이었는데 이 문제지에서 그 문항을 찾지 못했어요. 신고할 번호를 다시 골라 주세요.
      </p>
    )}
    {/* 고른 문항을 글로 확인 — 종이의 번호와 맞는지 발문 앞부분으로 본다 */}
    <div aria-live="polite" className="text-xs break-keep [overflow-wrap:anywhere] text-gray-500">
      {picked && (
        <>
          <p className="font-semibold text-gray-700">
            {/* 발문 앞부분은 그대로(드러내면 옛한글·이모지 조합이 깨진다), 방향 제어는 <bdi> 안에 가둔다 */}
            {pickedNo}번{reportExcerpt(picked.snapshot) ? <> · <bdi>{reportExcerpt(picked.snapshot)}</bdi></> : null}
          </p>
          {/* 출처 줄도 드러내 그린다 — 방향 제어 글자가 남으면 뒤의 번호가 뒤집혀 보인다(Stop 게이트) */}
          <p>원본: <VisibleText value={pickedOriginLabel} /></p>
        </>
      )}
    </div>
  </div>
  );
}
