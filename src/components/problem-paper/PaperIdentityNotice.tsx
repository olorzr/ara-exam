'use client';

import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface PaperIdentityNoticeProps {
  /** 미니 모의고사 문제지인지 다시 묻는다 */
  onRetry: () => void;
  /** 모르는 채 지금 고른 설정으로 인쇄한다 */
  onSkip: () => void;
}

/**
 * 문제지 보기 화면 — 미니 모의고사 문제지인지 확인하지 못했을 때의 안내(코덱스 r66·r67).
 *
 * 확정한 미니 모의고사는 수능형·묻는 작품만으로 여는데, 모른 채 열면 브라우저에 기억한 설정으로 인쇄된다(여는 길마다 다른
 * 시험지). 그동안 보기 화면은 문서를 그리지 않고, 이 안내 글은 Cmd/Ctrl+P 로 뽑아도 찍힌다(`PaperStaleNotice` 와 같은 규약).
 * 다시 묻거나 그대로 인쇄할지 고르는 단추만 화면 전용이다(`data-no-print`).
 */
export default function PaperIdentityNotice({ onRetry, onSkip }: PaperIdentityNoticeProps) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      <AlertTriangle className="h-4 w-4" aria-hidden="true" />
      <span>미니 모의고사 문제지인지 확인하지 못했어요. 미니 모의고사라면 시험지 모양이 달라질 수 있어 인쇄를 잠시 막아 두었어요.</span>
      <span className="flex gap-2" data-no-print>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>다시 확인</Button>
        <Button type="button" variant="ghost" size="sm" onClick={onSkip}>이대로 인쇄</Button>
      </span>
    </div>
  );
}
