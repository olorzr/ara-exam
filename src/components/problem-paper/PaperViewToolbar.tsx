'use client';

import Link from 'next/link';
import { ArrowLeft, BookOpen, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { COVER_LAYOUT_LABELS, type PaperCover } from '@/lib/problem-paper/cover';
import type { PaperDesign } from '@/lib/problem-paper/paper-look';
import type { PaperPrintLayout } from '@/lib/problem-paper/print-layout-pref';
import type { ProblemPaper } from '@/types/problem-bank';
import ProblemReportButton from '@/components/problem-report/ProblemReportButton';
import PaperEditEntry from './PaperEditEntry';
import PaperDesignToggle from './PaperDesignToggle';
import PaperGradeSyncButton from './PaperGradeSyncButton';
import PaperPrintLayoutToggle from './PaperPrintLayoutToggle';
import { Badge } from '@/components/ui/badge';
import { LEGACY_OMR_CARD_NAME } from '@/lib/problem-paper/omr-card-advice';
import PaperOmrCardLink from './PaperOmrCardLink';
import type { OmrCardLiveState } from '@/hooks/useOmrCardLive';
import type { PaperSyncHoldLink } from '@/hooks/usePaperSyncHold';

/** 보기 모드 — 문제지 / 교사용 / 답지 */
export type PaperViewMode = 'paper' | 'teacher' | 'key';

const VIEW_LABELS: { mode: PaperViewMode; label: string }[] = [
  { mode: 'paper', label: '문제지' },
  { mode: 'teacher', label: '교사용' },
  { mode: 'key', label: '답지' },
];

interface PaperViewToolbarProps {
  paper: ProblemPaper;
  itemCount: number;
  mode: PaperViewMode;
  onModeChange: (mode: PaperViewMode) => void;
  printLayout: PaperPrintLayout;
  onPrintLayoutChange: (layout: PaperPrintLayout) => void;
  cover: PaperCover | null;
  onCoverClick: () => void;
  /** 인쇄 단추 글자 — 준비 중이면 그 까닭 */
  printLabel: string;
  printDisabled: boolean;
  onPrint: () => void;
  /**
   * '복합 지문은 묻는 작품만 인쇄' — 뺄 수 있는 지문이 있을 때만 넘긴다(없으면 칸을 그리지 않는다).
   * 문제지·교사용에 함께 걸린다(problem-paper/trim-works.ts).
   */
  trimWorks?: { checked: boolean; onChange: (on: boolean) => void };
  /**
   * 시험지 디자인 고르기(기본 · 수능형 · 내신형) — 문제지·교사용·답지에 함께 걸린다. 안 넘기면 단추를 그리지 않는다.
   * 만들 때가 아니라 **여기서** 고른다(2026-12-05 원장 결정).
   */
  design?: { value: PaperDesign; onChange: (next: PaperDesign) => void };
  /** 학원 성적에 (다시) 보낸 뒤 — 보기 화면이 문제지 판을 다시 확인한다(그사이 다른 곳에서 고쳤을 수 있다) */
  onGradeSynced?: () => void;
  /** 문제지에 굳힌 OMR 카드의 확인(보기 화면이 들고 인쇄 직전에도 다시 읽는다) */
  omrLive: OmrCardLiveState;
  /** 이 문제지의 고치기 상태(인쇄 지킴과 같은 차례의 값) — '수정' 입구·반영 대기 경고·'카드 PDF' 가 쓴다(코덱스 23~26R) */
  editStatus: PaperSyncHoldLink;
  /** 문제지 판 확인 — '카드 PDF' 가 옛 판의 카드를 열지 않게(코덱스 9R) */
  revision: { stale: boolean; check: () => Promise<boolean | 'unavailable'>; staleNow?: () => boolean };
}

function coverLabel(cover: PaperCover | null): string {
  if (!cover) return '표지';
  const front = cover.kind === 'image' ? '표지 · 그림' : `표지 · ${COVER_LAYOUT_LABELS[cover.layout]}`;
  return cover.backKind === 'none' ? front : `${front} · 뒷표지`;
}

/**
 * 저장된 문제지 화면 위쪽 줄 — 목록으로 · 제목 · 수정 · 보기 모드 · 디자인 · 표지 · 인쇄 방식 · 인쇄(오류 신고는 오른쪽 아래에 떠 있다).
 * 인쇄물에는 나가지 않는다(`data-no-print`). 수정 입구와 '성적 반영 대기' 경고는 `PaperEditEntry` 가 그린다 —
 * 값은 보기 화면의 인쇄 지킴과 같은 것(`editStatus`)이고, 학원 성적에 다시 등록하면 다시 묻는다(코덱스 26R).
 */
export default function PaperViewToolbar({
  paper, itemCount, mode, onModeChange, printLayout, onPrintLayoutChange,
  cover, onCoverClick, printLabel, printDisabled, onPrint, trimWorks, design, onGradeSynced, omrLive, editStatus, revision,
}: PaperViewToolbarProps) {
  const omrCardName = paper.settings.omrCard?.name ?? LEGACY_OMR_CARD_NAME;
  return (
    <div className="flex flex-wrap items-center gap-2" data-no-print>
      <Link
        href="/problems/papers"
        className="flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900"
      >
        <ArrowLeft className="h-4 w-4" /> 목록
      </Link>
      {/* 띄어쓰기 없는 긴 제목도 꺾는다 — 페이지째 넓어지면 휴대폰에서 떠 있는 신고 단추가 화면 밖으로 밀린다(코덱스 15R) */}
      <span className="ml-2 min-w-0 break-keep font-semibold text-gray-900 [overflow-wrap:anywhere]">{paper.title}</span>
      <span className="text-sm text-gray-500">{itemCount}문항</span>
      {paper.settings.omr && (
        // 카드 이름까지 — 카드에 식별 표식이 없어 다른 종이에 마킹하면 못 가른다(인쇄 안내와 함께 막는다)
        <Badge title={`학원 성적 시스템에 시험으로 등록되고 '${omrCardName}' 답안지로 채점해요`}>
          OMR 채점 · {omrCardName}
        </Badge>
      )}
      {paper.settings.omr && paper.settings.omrCard && <PaperOmrCardLink card={paper.settings.omrCard} live={omrLive} revision={revision} hold={editStatus} viewedRevision={paper.updated_at} paperId={paper.id} />}
      <PaperEditEntry paperId={paper.id} omr={paper.settings.omr} state={editStatus.state} failed={editStatus.failed}
        cardDrift={paper.settings.omrCard ? { drift: omrLive.drift, name: paper.settings.omrCard.name } : null} />

      <div className="ml-auto flex flex-wrap items-center gap-1">
        {/* 학생에게 풀리다 찾은 오류를 그 자리에서 신고한다 — 원장님께 웍스로 간다(sql/113).
            툴바 줄이 아니라 오른쪽 아래에 떠 있다(2026-11-22) — 문제지를 내려 보다가도 바로 누르게 */}
        <ProblemReportButton look="floating" target={{ kind: 'paper', paperId: paper.id, revision: paper.updated_at }} />
        {paper.settings.omr && (
          <PaperGradeSyncButton
            paperId={paper.id} revision={paper.updated_at}
            onSynced={(settled) => { if (!settled) editStatus.refresh(); onGradeSynced?.(); }}
          />
        )}
        {VIEW_LABELS.map((v) => (
          <Button
            key={v.mode} type="button" size="sm"
            variant={mode === v.mode ? 'default' : 'outline'}
            onClick={() => onModeChange(v.mode)}
          >
            {v.label}
          </Button>
        ))}
        <span className="mx-1 h-5 w-px bg-gray-200" aria-hidden="true" />
        {design && (
          <>
            <PaperDesignToggle value={design.value} onChange={design.onChange} />
            <span className="mx-1 h-5 w-px bg-gray-200" aria-hidden="true" />
          </>
        )}
        <Button
          type="button" size="sm" variant={cover ? 'secondary' : 'outline'}
          onClick={onCoverClick}
        >
          <BookOpen className="h-3.5 w-3.5" />
          <span className="ml-1">{coverLabel(cover)}</span>
        </Button>
        <PaperPrintLayoutToggle value={printLayout} onChange={onPrintLayoutChange} />
        {trimWorks && (
          <label
            className="flex items-center gap-1.5 px-1 text-sm text-gray-600"
            title="(가)(나) 지문에서 담은 문항이 묻지 않는 작품의 구역을 빼고 인쇄해요"
          >
            <input
              type="checkbox" checked={trimWorks.checked}
              onChange={(e) => trimWorks.onChange(e.target.checked)}
              className="h-4 w-4 accent-[color:var(--primary)]"
            />
            복합 지문은 묻는 작품만
          </label>
        )}
        <Button type="button" size="sm" onClick={onPrint} disabled={printDisabled}>
          <Printer className="h-3.5 w-3.5" />
          <span className="ml-1">{printLabel}</span>
        </Button>
      </div>
    </div>
  );
}
