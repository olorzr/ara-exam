'use client';

import { useLayoutEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import PaperComposeBody from '@/components/problem-paper/PaperComposeBody';
import PaperEditBanner from '@/components/problem-paper/PaperEditBanner';
import type { MiniMockIdentity } from '@/hooks/useMiniMockIdentity';
import { usePaperComposer, type PaperComposerSeed } from '@/hooks/usePaperComposer';
import { usePaperEditSave } from '@/hooks/usePaperEditSave';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { isPaperEditDirty, toCanvasItems } from '@/lib/problem-paper/edit-items';
import type { PaperEditData } from '@/lib/problem-paper/paper-edit';
import { PageTitle } from '@/components/magazine';

interface PaperEditWorkspaceProps {
  data: PaperEditData;
  /** 저장한 뒤 갈 곳 */
  doneHref: string;
  /** 저장된 것을 다시 읽는다(충돌 뒤) */
  onReload: () => void;
  /** 미니 모의고사 문제지인가 — 보통 문제지일 때만 문항 바꾸는 법을 알린다(코덱스 r156). 막는 것은 서버다 */
  identity: MiniMockIdentity;
}

/** 저장된 문제지 → 조합 상태의 처음 값 */
function seedOf(data: PaperEditData): PaperComposerSeed {
  return {
    items: toCanvasItems(data.items),
    title: data.paper.title,
    settings: data.paper.settings,
    stored: new Map(data.items.map((item) => [item.id, item])),
  };
}

/** 떠나기 전에 묻는 말 */
const LEAVE_MESSAGE = '고친 내용이 저장되지 않았어요. 이 화면을 떠날까요?';

/**
 * 문제지 고치기의 작업 칸 — 읽은 문제지 하나로 조합 상태를 연다.
 *
 * ⚠️ 조합 상태는 처음 렌더에서만 씨앗을 읽는다 — 다시 읽으면(충돌 뒤) 부르는 쪽이 `key` 를 바꿔 이 칸을 새로 연다.
 * @param props - 읽은 문제지 · 저장 뒤 갈 곳 · 다시 읽기
 * @returns 작업 칸
 */
export default function PaperEditWorkspace({ data, doneHref, onReload, identity }: PaperEditWorkspaceProps) {
  const router = useRouter();
  const seed = useMemo(() => seedOf(data), [data]);
  const paper = usePaperComposer(seed);
  const omr = data.paper.settings.omr;
  const save = usePaperEditSave({
    paperId: data.paper.id, expectUpdatedAt: data.paper.updated_at, omr, savedCard: data.paper.settings.omrCard, paper,
  });
  const dirty = isPaperEditDirty(seed, paper);
  // ⚠️ 저장하는 동안에도 켜 둔다(코덱스 7R) — 화면은 inert 로 잠기지만 사이드바·새로 고침은 열려 있어, 그때 떠나면 저장이
  //    끊기거나 실패한 저장의 고친 것이 말없이 사라진다. 저장에 성공하면 router.push 로 떠난다(이 보호는 링크 누름·창 닫기만 막는다)
  useUnsavedGuard(dirty, LEAVE_MESSAGE);

  // 저장·재등록을 기다리는 사이 화면을 떠났으면 끌고 가지 않는다(코덱스 76R) — 표시는 커밋 안(레이아웃 정리)에서 내린다
  const aliveRef = useRef(true);
  useLayoutEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const handleSave = async () => {
    if (await save.save() && aliveRef.current) router.push(doneHref);
  };

  const header = (
    <div className="space-y-2 border-b border-ink pb-3">
      <PageTitle eyebrow="PROBLEM BANK" size="sm">문제지 고치기</PageTitle>
      <p className="text-sm text-gray-500">
        <strong className="text-gray-800">{data.paper.title}</strong> —{' '}
        {identity === 'miniMock' && <>제목과 인쇄 설정을 바꾼 뒤 &lsquo;수정 저장&rsquo; 을 누르세요.</>}
        {(identity === 'checking' || identity === 'unknown') && <>수정을 마치면 &lsquo;수정 저장&rsquo; 을 누르세요.</>}
        {identity === 'regular' && (
          <>
            순서를 바꾸거나, ✕ 로 빼거나, 왼쪽에서 문항을 더 담은 뒤
            &lsquo;수정 저장&rsquo; 을 누르세요. 원래 있던 문항은 만들 때 담은 내용 그대로 남고, 새로 담은 문항만 지금 문제 은행의
            내용으로 들어가요. 뺐던 문항을 다시 담으면 원래 것이 돌아오고, 지문 묶음을 지금 문제 은행 것으로 바꾸려면 묶음 머리의
            &lsquo;최신 지문으로&rsquo; 를 누르세요.
          </>
        )}
      </p>
      {omr && <PaperEditBanner kind="omr" />}
      {save.conflict && <PaperEditBanner kind="conflict" onReload={onReload} />}
      {save.blocked && <PaperEditBanner kind="blocked" reason={save.blocked} />}
    </div>
  );

  return (
    <PaperComposeBody
      paper={paper}
      header={header}
      saving={save.saving}
      onSave={handleSave}
      edit={{ dirty, onReset: paper.reset, savedOmrCard: data.paper.settings.omrCard }}
      hidePaperId={data.paper.id}
      reportPaper={{ id: data.paper.id, revision: data.paper.updated_at }}
    />
  );
}
