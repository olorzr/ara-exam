'use client';

import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { DialogTitle } from '@/components/ui/dialog';
import PassageBodyView from '@/components/problem-bank/PassageBodyView';
import PassageWorksLine from '@/components/problem-bank/PassageWorksLine';
import ProblemBodyView from '@/components/problem-bank/ProblemBodyView';
import SimilarProblemsPanel, { type DetailTarget } from '@/components/problem-bank/SimilarProblemsPanel';
import { useSignedImageUrls } from '@/hooks/useSignedImageUrls';
import { sourceLabel } from '@/lib/problem-bank/source-label';
import { unitPathLabel } from '@/lib/problem-bank/unit-tree';
import { fetchVaultDetail, VAULT_BUCKET } from '@/lib/vault/queries';
import type { VaultDetail } from '@/types/vault';

interface VaultDetailBodyProps {
  problemId: string;
  /** 비슷한 문제를 눌렀다 */
  onOpenSimilar: (target: DetailTarget, fromId: string) => void;
}

/**
 * 보관함 문항의 상세 — 문제 은행 상세와 같은 본문 부품을 쓰되 **읽기만** 한다.
 * 편집·담기·신고가 없다(정본은 맥의 정리 파일이고, 문제지에 담는 것은 원장님이 아직 정하지 않았다).
 * `key` 로 마운트되므로 문항이 바뀌면 처음부터 읽는다.
 */
export default function VaultDetailBody({ problemId, onOpenSimilar }: VaultDetailBodyProps) {
  const [detail, setDetail] = useState<VaultDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shownId, setShownId] = useState(problemId);

  useEffect(() => {
    let alive = true;
    fetchVaultDetail(problemId)
      .then((res) => {
        if (!alive) return;
        if (res) setDetail(res);
        else setError('문항을 찾지 못했어요.');
      })
      .catch(() => { if (alive) setError('불러오지 못했어요.'); });
    return () => { alive = false; };
  }, [problemId]);

  const shown = detail?.siblings.find((p) => p.id === shownId) ?? detail?.problem ?? null;
  const paths = [...(detail?.passage?.figure_paths ?? []), ...(shown?.figure_paths ?? [])].filter(Boolean);
  const images = useSignedImageUrls(paths, undefined, VAULT_BUCKET);

  if (error || !detail || !shown) {
    return (
      <>
        <DialogTitle>문항</DialogTitle>
        <p className="py-8 text-center text-sm text-gray-500">{error ?? '불러오는 중…'}</p>
      </>
    );
  }

  const { source, passage, siblings } = detail;
  return (
    <div className="space-y-3">
      <div>
        <DialogTitle className="text-base">{shown.number !== null ? `${shown.number}번 문항` : '문항'}</DialogTitle>
        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-gray-500">
          <Badge variant="secondary">{source.source_type}</Badge>
          <Badge variant="outline">{shown.question_type}</Badge>
          <span>{sourceLabel(source)}</span>
          {shown.work_titles.map((title) => <span key={title}>· {title}</span>)}
          {shown.unit_path.length > 0 && <span>· {unitPathLabel(shown.unit_path)}</span>}
        </p>
      </div>

      {passage && (
        <section className="space-y-1.5 rounded-lg border border-gray-200 p-3">
          <p className="flex flex-wrap items-baseline gap-2 text-sm">
            <PassageWorksLine works={passage.works} fallback={passage.label || '지문'} />
          </p>
          <PassageBodyView passage={passage} figureUrls={images.urls} />
        </section>
      )}

      {siblings.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-gray-500">
          <span>이 지문의 문항</span>
          {siblings.map((sibling) => (
            <button
              key={sibling.id} type="button" onClick={() => setShownId(sibling.id)}
              aria-current={sibling.id === shown.id} aria-label={`${sibling.number ?? '번호 없는'}번 문항`}
              className={`rounded border px-2 py-0.5 ${
                sibling.id === shown.id ? 'border-primary bg-primary/10 font-medium text-primary' : 'border-gray-300 hover:bg-gray-50'
              }`}
            >
              {sibling.number ?? '?'}
            </button>
          ))}
        </div>
      )}

      <ProblemBodyView problem={shown} imageUrls={images.urls} />
      <SimilarProblemsPanel problemId={shown.id} vault onOpen={(target) => onOpenSimilar(target, shown.id)} />
    </div>
  );
}
