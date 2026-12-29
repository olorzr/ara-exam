'use client';

import { useState } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useAuth } from '@/lib/auth-context';
import type { PaperExclusionQuery } from '@/lib/problem-bank/paper-exclusions';
import type { ArchiveRow } from '@/hooks/useProblemArchive';
import VaultDetailBody from '@/components/vault/VaultDetailBody';
import ProblemDetailBody from './ProblemDetailBody';
import type { DetailTarget } from './SimilarProblemsPanel';

interface ProblemDetailDialogProps {
  /** 열 문항 id. null 이면 창이 닫혀 있다 */
  problemId: string | null;
  /** 여는 문항이 비공개 보관함 문항인가 — 보관함 화면(원장 전용)만 켠다 */
  vault?: boolean;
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
export default function ProblemDetailDialog({ problemId, vault = false, onClose, ...rest }: ProblemDetailDialogProps) {
  // 다른 탭에서 계정이 바뀌면 처음부터 다시 읽는다 — 원장 계정이 받아 둔 보관함 문항이 창에 남지 않게(코덱스 1R)
  const { user } = useAuth();
  const account = user?.id ?? '';
  return (
    <Dialog open={problemId !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-3xl max-h-[85vh] overflow-y-auto">
        {/* 창을 다시 열면 처음부터 읽는다 — key 로 마운트를 갈아 끼우면 옛 문항이 안 남는다 */}
        {problemId && <DetailTrail key={`${account}|${problemId}`} start={{ id: problemId, vault }} onClose={onClose} {...rest} />}
      </DialogContent>
    </Dialog>
  );
}

/** 비슷한 문제를 눌러 옮겨 다닌 길 — 마지막 것을 보이고, 한 걸음씩 되돌아간다 */
function DetailTrail({ start, ...rest }: { start: DetailTarget } & Omit<ProblemDetailDialogProps, 'problemId' | 'vault'>) {
  const [trail, setTrail] = useState<DetailTarget[]>([start]);
  const now = trail[trail.length - 1];
  // 형제로 옮겨 가 있었으면 그 형제로 되돌아오게 떠난 자리를 함께 적는다
  const openSimilar = (target: DetailTarget, fromId: string) =>
    setTrail((prev) => [...prev.slice(0, -1), { ...prev[prev.length - 1], id: fromId }, target]);
  // 같은 문항을 두 번 지나도 새로 마운트되게 걸음 수를 함께 쓴다
  const step = `${trail.length}-${now.id}`;
  return (
    <>
      {trail.length > 1 && (
        <button
          type="button" onClick={() => setTrail((prev) => prev.slice(0, -1))}
          className="w-fit text-xs text-primary underline underline-offset-2"
        >
          ← 앞에 보던 문항으로
        </button>
      )}
      {now.vault
        ? <VaultDetailBody key={step} problemId={now.id} onOpenSimilar={openSimilar} />
        : <ProblemDetailBody key={step} problemId={now.id} onOpenSimilar={openSimilar} {...rest} />}
    </>
  );
}
