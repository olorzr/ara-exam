'use client';

import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useSignedImageUrls } from '@/hooks/useSignedImageUrls';
import { areaPathLabel } from '@/lib/problem-bank/area-tree';
import { fetchProblemDetail, type ProblemDetail } from '@/lib/problem-bank/detail-queries';
import type { PaperExclusionQuery } from '@/lib/problem-bank/paper-exclusions';
import { COMPOSITE_MIN_WORKS } from '@/lib/problem-bank/passage-type-filter';
import { sourceLabel } from '@/lib/problem-bank/source-label';
import { unitPathLabel } from '@/lib/problem-bank/unit-tree';
import type { ArchiveRow } from '@/hooks/useProblemArchive';
import PassageBodyView from './PassageBodyView';
import PassageWorksLine from './PassageWorksLine';
import ProblemBodyView from './ProblemBodyView';
import ProblemDetailActions from './ProblemDetailActions';

interface ProblemDetailDialogProps {
  /** 열 문항 id. null 이면 창이 닫혀 있다 */
  problemId: string | null;
  onClose: () => void;
  /**
   * 문제지에 담기 — **문제지 조합 화면만** 넘긴다.
   * 없으면 담기 단추가 아예 안 나온다(아카이브에는 담을 캔버스가 없다).
   * @returns 실제로 담았는가 — **false 면 창을 닫지 않는다**(상한에 막혔을 때)
   */
  onAdd?: (rows: ArchiveRow[], stillOpen: () => boolean) => boolean | Promise<boolean>;
  /** 담기를 기다리는 사이 창을 닫으면 부른다 — 부르는 쪽이 잡은 잠금을 곧바로 푼다(코덱스 12R) */
  onAddCancel?: () => void;
  /** 다른 담기가 도는 중 — 담기 단추를 잠그고 알린다(누르면 잠금에 막혀 말없이 아무 일도 안 일어난다, 코덱스 17R) */
  addLocked?: boolean;
  /** 이미 담긴 문항 id — 단추와 형제 칩에 표시한다 */
  addedIds?: ReadonlySet<string>;
  /** 문제지 만들기의 빼기 조건 — 걸린 형제 문항은 보이지도 담기지도 않는다 */
  exclusions?: PaperExclusionQuery;
}

/**
 * 문항 상세 창 — **지문과 함께** 본다.
 *
 * 목록 카드는 발문 90자와 썸네일뿐이라, 이 문항이 어떤 글에 딸린 것인지·선지가 무엇인지
 * 알 수 없었다. 문제지에 담고 인쇄한 뒤에야 알게 되는 일이 생긴다.
 *
 * 페이지가 아니라 창인 이유: 아카이브의 필터·스크롤·선택을 잃지 않아야 하고,
 * 문제지 조합 화면에서도 담기 전에 같은 방법으로 확인할 수 있어야 한다.
 */
export default function ProblemDetailDialog({
  problemId, onClose, onAdd, onAddCancel, addLocked, addedIds, exclusions,
}: ProblemDetailDialogProps) {
  return (
    <Dialog open={problemId !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-3xl max-h-[85vh] overflow-y-auto">
        {/* 창을 다시 열면 처음부터 읽는다 — key 로 마운트를 갈아 끼우면 옛 문항이 안 남는다 */}
        {problemId && (
          <DetailBody
            key={problemId}
            problemId={problemId}
            onClose={onClose}
            onAdd={onAdd}
            onAddCancel={onAddCancel}
            addLocked={addLocked}
            addedIds={addedIds}
            exclusions={exclusions}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** 실제 내용 — `key={problemId}` 로 마운트되므로 문항이 바뀌면 상태가 저절로 초기화된다 */
function DetailBody({ problemId, onClose, onAdd, onAddCancel, addLocked = false, addedIds, exclusions }: {
  problemId: string;
  onClose: () => void;
  onAdd?: (rows: ArchiveRow[], stillOpen: () => boolean) => boolean | Promise<boolean>;
  onAddCancel?: () => void;
  addLocked?: boolean;
  addedIds?: ReadonlySet<string>;
  exclusions?: PaperExclusionQuery;
}) {
  const [detail, setDetail] = useState<ProblemDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** 형제 중 지금 보고 있는 문항 */
  const [shownId, setShownId] = useState(problemId);
  const [showOriginal, setShowOriginal] = useState(false);
  /** 담기 직전 다시 확인하는 중 — 두 번 누르면 두 번 담긴다 */
  const checkingRef = useRef(false);
  /** 화면에 보일 '확인하는 중' — 단추를 잠그는 데 쓴다(ref 는 두 번 누름을 같은 흐름에서 막는다) */
  const [adding, setAdding] = useState(false);
  /** 창이 닫혀 몸체가 내려갔는가 — 다시 확인하는 사이 닫았으면 담지 않는다(닫은 것이 곧 취소다, 정지 게이트) */
  const aliveRef = useRef(true);
  const cancelRef = useRef(onAddCancel);
  useEffect(() => { cancelRef.current = onAddCancel; });
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      // 담기를 기다리는 중에 닫았다 — 잡아 둔 잠금을 그 요청이 끝날 때까지 들고 있지 않게(코덱스 12R)
      if (checkingRef.current) cancelRef.current?.();
    };
  }, []);

  // 부모가 렌더마다 새 객체를 넘겨도 다시 읽지 않게 값으로 견준다
  const exclusionKey = JSON.stringify(exclusions ?? {});

  // 마운트할 때 한 번만 읽는다. setState 는 `.then` 안에서만 한다
  // (효과 본문의 동기 setState 는 lint 가 막는다 — CLAUDE.md 규약 ④)
  useEffect(() => {
    let alive = true;
    fetchProblemDetail(problemId, JSON.parse(exclusionKey))
      .then((res) => {
        if (!alive) return;
        if (res) setDetail(res);
        else setError('문항을 찾지 못했어요.');
      })
      .catch((e) => {
        if (alive) setError(e instanceof Error ? e.message : '불러오지 못했어요.');
      });
    return () => { alive = false; };
  }, [problemId, exclusionKey]);

  const shown = detail?.siblings.find((p) => p.id === shownId) ?? detail?.problem ?? null;
  const paths = [
    detail?.passage?.image_path,
    ...(detail?.passage?.figure_paths ?? []),
    shown?.image_path,
    ...(shown?.figure_paths ?? []),
  ].filter((p): p is string => Boolean(p));
  const images = useSignedImageUrls(paths);

  if (error) {
    return (
      <>
        <DialogTitle>문항</DialogTitle>
        <p className="py-8 text-center text-sm text-gray-500">{error}</p>
      </>
    );
  }
  if (!detail || !shown) {
    return (
      <>
        <DialogTitle>문항</DialogTitle>
        <div className="flex justify-center py-16">
          <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary" />
        </div>
      </>
    );
  }

  const { source, passage, siblings } = detail;
  const originalUrl = shown.image_path ? images.urls.get(shown.image_path) : null;
  // 지금 읽은 지문이 복합이면 그 지문의 문항은 하나도 못 담는다 — 담기 단추를 내지 않는다(정지 게이트). 연 문항 하나만 빼기 조건에
  // 걸렸으면(형제에 없다) 알리기만 하고 단추는 둔다 — 걸리는 형제는 '이 지문의 문항 담기' 로 담을 수 있어야 하고, 누르는 순간
  // `usePaperDetailAdd` 가 id 로 다시 읽어 걸리지 않는 문항을 뺀다(코덱스 13R)
  const compositeNow = Boolean(exclusions?.no_composite) && (passage?.works?.length ?? 0) >= COMPOSITE_MIN_WORKS;
  // '지문 없는 문항만' 이 켜졌는데 지금 지문에 딸려 있으면 그 지문의 문항은 하나도 못 담는다 — 복합과 같이 단추를 내지 않는다(코덱스 18R)
  const attachedNow = Boolean(exclusions?.no_passage) && Boolean(passage);
  const shownExcluded = Boolean(passage) && !siblings.some((p) => p.id === shown.id);
  // 칩 줄은 **연 문항**이 걸렸는지로 정한다 — 보고 있는 문항으로 정하면 걸리는 형제로 옮겨 가는 순간 줄이 통째로 사라져
  // 키보드 초점이 날아간다(코덱스 15R)
  const openedExcluded = Boolean(passage) && !siblings.some((p) => p.id === detail.problem.id);
  const addBlocked = compositeNow || attachedNow;

  /**
   * 담는다 — 다시 확인·잠금은 부르는 쪽(`usePaperDetailAdd`)이 한다(코덱스 10·11R). 창이 닫히면 `stillOpen` 이 false 라 담지 않고,
   * 실제로 담겼을 때만 창을 닫는다(상한에 막혀 하나도 안 들었는데 닫히면 담긴 줄 안다).
   */
  const addChecked = async (rows: ArchiveRow[]) => {
    if (!onAdd || checkingRef.current) return;
    checkingRef.current = true;
    setAdding(true);
    try {
      const added = await onAdd(rows, () => aliveRef.current);
      if (added && aliveRef.current) onClose();
    } finally {
      checkingRef.current = false;
      if (aliveRef.current) setAdding(false);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <DialogTitle className="text-base">
          {shown.number !== null ? `${shown.number}번 문항` : '문항'}
        </DialogTitle>
        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-gray-500">
          <Badge variant="outline">{shown.question_type}</Badge>
          <span>{sourceLabel(source)}</span>
          {/* 문항이 여러 작품에 걸리면 파생 문자열이 아니라 낱개로 찍는다 */}
          {(shown.work_titles ?? []).map((title) => <span key={title}>· {title}</span>)}
          {shown.unit_path.length > 0 && <span>· {unitPathLabel(shown.unit_path)}</span>}
          {shown.area_path.length > 0 && <span>· {areaPathLabel(shown.area_path)}</span>}
        </p>
      </div>

      {passage && (
        <section className="space-y-1.5 rounded-lg border border-gray-200 p-3">
          <p className="flex flex-wrap items-baseline gap-2 text-sm">
            <PassageWorksLine works={passage.works} fallback={passage.label || '지문'} />
            {passage.label && passage.works?.length > 0 && (
              <span className="text-xs text-gray-400">{passage.label}</span>
            )}
          </p>
          <PassageBodyView
            passage={passage}
            imageUrl={passage.image_path ? images.urls.get(passage.image_path) : null}
            figureUrls={images.urls}
          />
        </section>
      )}

      {/* 연 문항이 빼기 조건에 걸렸으면 걸리는 형제가 하나여도 칩을 낸다 — 그리로 옮겨 가 담을 길이 있어야 한다(정지 게이트) */}
      {(siblings.length > 1 || (openedExcluded && siblings.length > 0)) && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-gray-500">
          <span>이 지문의 문항</span>
          {siblings.map((sibling) => (
            <button
              key={sibling.id}
              type="button"
              onClick={() => { setShownId(sibling.id); setShowOriginal(false); }}
              className={`flex items-center gap-0.5 rounded border px-2 py-0.5 ${
                sibling.id === shownId
                  ? 'border-primary bg-primary/10 font-medium text-primary'
                  : 'border-gray-300 hover:bg-gray-50'
              }`}
              aria-current={sibling.id === shownId}
              // 색·아이콘만으로 알리지 않는다 — 담긴 것인지를 이름으로도 말한다
              aria-label={`${sibling.number ?? '번호 없는'}번 문항${addedIds?.has(sibling.id) ? ' (담김)' : ''}`}
            >
              {sibling.number ?? '?'}
              {addedIds?.has(sibling.id) && <Check className="h-3 w-3 shrink-0" />}
            </button>
          ))}
        </div>
      )}

      <ProblemBodyView problem={shown} imageUrls={images.urls} />

      {/* 이미지 출제 문항은 위 본문이 곧 그 이미지다 — 같은 그림을 두 번 두지 않는다 */}
      {shown.image_path && shown.render_mode !== 'image' && (
        <div>
          <button
            type="button"
            onClick={() => setShowOriginal((v) => !v)}
            className="text-xs text-primary underline underline-offset-2"
          >
            {showOriginal ? '원본 접기' : '원본 보기'}
          </button>
          {showOriginal && (
            originalUrl
              // 서명 URL 이라 next/image 로 다룰 수 없다
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={originalUrl} alt="원본 문항" className="mt-1 max-w-full rounded border border-gray-200" />
              : <p className="mt-1 text-xs text-amber-700">원본 이미지를 불러오지 못했어요.</p>
          )}
        </div>
      )}

      {onAdd && (addBlocked || shownExcluded) && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800" role="status">
          {compositeNow
            ? `이 지문은 지금 작품이 ${passage?.works?.length ?? 0}편인 복합 지문이라 '복합 지문 빼기' 에 걸려 담지 않아요.`
            : attachedNow
              ? "이 문항은 지금 지문에 딸려 있어 '지문 없는 문항만' 에 걸려 담지 않아요."
              : '이 문항은 지금 빼기 조건에 걸려 있어 담기에서 빠져요. 같은 지문의 다른 문항은 담을 수 있어요.'}
        </p>
      )}

      <ProblemDetailActions
        shown={shown}
        source={source}
        passage={passage}
        siblings={siblings}
        addedIds={addedIds}
        adding={adding}
        // 이 창의 확인 중에도 화면의 addBusy 가 켜진다 — 그때는 '확인하는 중' 만 보인다(adding 이 먼저다)
        locked={addLocked && !adding}
        // 담기 직전 다시 확인하고 담는다(addChecked) — 담은 것은 오른쪽 캔버스에서 바로 보인다
        onAdd={onAdd && !addBlocked ? (rows) => { void addChecked(rows); } : undefined}
      />
    </div>
  );
}
