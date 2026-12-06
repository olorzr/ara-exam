'use client';

import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface PaperBrokenImagesNoticeProps {
  /** 불러오지 못한 이미지 수 (서명 실패 + 요청 실패) */
  count: number;
  /** 다시 서명해 받아 본다 */
  onRetry: () => void;
}

/**
 * 문제지 보기 화면 — 이미지를 못 받았을 때의 안내.
 *
 * 이미지로 출제한 문항은 그 이미지가 본문 전체라, 조용히 비워 인쇄하면 문항이 통째로 빠진 시험지가 나간다.
 * 화면 전용이다(`data-no-print`) — 인쇄 단추는 보기 화면이 따로 잠근다.
 */
export default function PaperBrokenImagesNotice({ count, onRetry }: PaperBrokenImagesNoticeProps) {
  return (
    <div
      className="flex flex-wrap items-center gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
      data-no-print
    >
      <AlertTriangle className="h-4 w-4" />
      <span>
        이미지 {count}개를 불러오지 못했어요. 지금 인쇄하면 그 문항이 빈칸으로 나갑니다.
      </span>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        다시 시도
      </Button>
    </div>
  );
}
