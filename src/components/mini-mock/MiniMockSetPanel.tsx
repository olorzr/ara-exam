'use client';

import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  MINI_MOCK_SLOT_LABELS, editionQuestionCount, miniMockPaperHref, miniMockRoundLabel, type MiniMockSlot,
} from '@/lib/mini-mock/editions';
import { groupSourceLabel, type MiniMockPreview } from '@/lib/mini-mock/preview';
import { toKstDate } from '@/lib/kst-date';

interface MiniMockSetPanelProps {
  preview: MiniMockPreview;
  /** 확인한 선생님 이름(못 읽으면 undefined) */
  confirmerName?: string;
  /** 동작 중이면 단추를 잠근다 */
  busy: boolean;
  /** 미리보기가 본문·그림까지 다 그려졌는가 — 아니면 [확인 완료]를 잠근다 */
  previewReady: boolean;
  onRedraw: (slot: MiniMockSlot | null) => void;
  onConfirm: () => void;
}

/**
 * 한 회차의 자리별 지문과 동작 — [이 지문 바꾸기] · [전체 다시 뽑기] · [확인 완료], 확정 뒤엔 학년판 [문제지 열기].
 *
 * 원래 출처는 선생님 확인용으로만 보인다(인쇄되는 문제지는 출처를 숨긴다).
 * @param props - 미리보기·동작
 * @returns 패널
 */
export default function MiniMockSetPanel({
  preview, confirmerName, busy, previewReady, onRedraw, onConfirm,
}: MiniMockSetPanelProps) {
  const confirmed = preview.status === 'confirmed';
  const staleCount = preview.groups.filter((g) => !g.fresh).length;
  return (
    <section aria-label={`미니 모의고사 ${miniMockRoundLabel(preview.year, preview.round)}`} className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold">미니 모의고사 {miniMockRoundLabel(preview.year, preview.round)}</h2>
        {confirmed ? <Badge variant="ok">확정</Badge> : <Badge variant="warn">확인 필요</Badge>}
        {confirmed && (
          <span className="text-xs text-gray-500">
            {preview.autoConfirmed ? '자동 확정' : `${confirmerName ?? '선생님'} 확인`}
            {preview.confirmedAt ? ` · ${toKstDate(preview.confirmedAt)}` : ''}
          </span>
        )}
      </div>

      <ul className="divide-y divide-gray-200 rounded-md border border-gray-200 bg-white">
        {preview.groups.map((group) => (
          <li key={group.slot} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
            <span className="w-24 font-semibold">{MINI_MOCK_SLOT_LABELS[group.slot]}</span>
            <span className="min-w-0 flex-1 text-gray-600">
              {group.items.length === 0 && !group.unreadable ? '비어 있음' : (
                <>
                  {groupSourceLabel(group)} · {group.items.length}문항
                  {group.items[0]?.passage?.title ? ` · ${group.items[0].passage.title}` : ''}
                </>
              )}
            </span>
            {group.items.length === 0 && !group.unreadable
              ? <Badge variant="danger">지문이 없어요 — 바꿔 뽑아 주세요</Badge>
              : group.unreadable
              ? <Badge variant="danger">문항을 그릴 수 없어요 — 바꿔 뽑아 주세요</Badge>
              : !group.fresh && <Badge variant="danger">문제 은행에서 바뀜 — 바꿔 뽑아 주세요</Badge>}
            {!confirmed && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => onRedraw(group.slot)}>이 지문 바꾸기</Button>
            )}
          </li>
        ))}
      </ul>

      {confirmed ? <ConfirmedPapers papers={preview.papers} /> : (
        <ConfirmActions
          busy={busy} blocked={staleCount > 0} previewReady={previewReady}
          onConfirm={onConfirm} onRedrawAll={() => onRedraw(null)}
        />
      )}
    </section>
  );
}

/** 확정 뒤 학년별 [문제지 열기] — 미니 모의고사 판(수능형·묻는 작품만)으로 연다 */
function ConfirmedPapers({ papers }: { papers: MiniMockPreview['papers'] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {papers.map((p) => (
        <Link
          key={p.grade}
          href={miniMockPaperHref(p.paperId)}
          className="inline-flex h-8 items-center rounded-md border border-ink px-3 text-sm hover:bg-muted"
        >
          {p.grade} 문제지 열기 ({editionQuestionCount(p.grade)}문항)
        </Link>
      ))}
      <p className="w-full text-xs text-gray-500">
        학원 시스템 클리닉 &gt; 미니모의 탭에 회차·정답·영역이 등록됐어요. 확정한 문제지는 문항을 바꿀 수 없어요.
      </p>
    </div>
  );
}

interface ConfirmActionsProps {
  busy: boolean;
  /** 문제 은행에서 바뀐 자리가 있다 */
  blocked: boolean;
  previewReady: boolean;
  onConfirm: () => void;
  onRedrawAll: () => void;
}

/** 확정 전 [확인 완료] · [전체 다시 뽑기] */
function ConfirmActions({ busy, blocked, previewReady, onConfirm, onRedrawAll }: ConfirmActionsProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="accent" disabled={busy || blocked || !previewReady} onClick={onConfirm}>
        확인 완료
      </Button>
      <Button variant="outline" disabled={busy} onClick={onRedrawAll}>
        전체 다시 뽑기
      </Button>
      {!previewReady && !blocked && (
        <p className="w-full text-xs text-amber-700">
          아래 미리보기가 다 그려지면 누를 수 있어요. 그림이 안 보이면 미리보기 위의 [다시 시도]를 눌러 주세요.
        </p>
      )}
      <p className="w-full text-xs text-gray-500">
        [확인 완료]를 누르면 중1·중2·중3 문제지가 만들어지고 학원 시스템 미니모의 탭에 정답이 등록돼요. 선생님 한 분만 누르면 돼요.
      </p>
    </div>
  );
}
