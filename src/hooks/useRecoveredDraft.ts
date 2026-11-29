'use client';

import { useCallback, useState } from 'react';
import type { PaperItemRef, ReportInput } from '@/lib/problem-report/queries';
import type { ReportCategory } from '@/lib/problem-report/types';

interface RecoveredDraftDeps {
  items: PaperItemRef[] | null;
  itemId: string;
  setItemId: (id: string) => void;
  category: ReportCategory | '';
  setCategory: (c: ReportCategory) => void;
  note: string;
  setNote: (n: string) => void;
}

/** 거절된 남은 저장의 글을 신고 창에 되돌리기 */
export interface RecoveredDraftView {
  /** 원래 문제지 번호가 지금 문제지에 없다 — 번호판 위에 보이고 다시 고르게 한다(58R) */
  retargetHint: string;
  /** 거절된 남은 저장의 종류·내용·(문제지면) 번호를 빈 칸에만 되돌린다(56·57R) */
  restore: (input: ReportInput, label: string, isPaper: boolean) => void;
}

/**
 * 거절된 남은 저장의 글을 되돌린다 — 종류·내용은 빈 칸에만, 문제지 번호는 원래 항목이 **지금 문제지에 있을 때만** 다시 고른다.
 * 대조는 문제지 항목을 다 읽은 뒤에 렌더 중에 한다(누를 때 아직 읽는 중이면 '없음' 으로 단정하지 않게, 59R).
 * @param deps - 창의 칸들
 * @returns 다시 고르라는 안내 · 되돌리기
 */
export function useRecoveredDraft(deps: RecoveredDraftDeps): RecoveredDraftView {
  const { items, itemId, setItemId, category, setCategory, note, setNote } = deps;
  const [recovered, setRecovered] = useState<{ itemId: string; label: string } | null>(null);
  // 렌더 중 파생 — 항목을 다 읽었고 원래 항목이 있으면 (비어 있을 때) 고르고 끝, 없으면 안내를 남긴다
  if (recovered && items !== null && items.some((i) => i.id === recovered.itemId)) {
    setRecovered(null);
    if (!itemId) setItemId(recovered.itemId);
  }
  const restore = useCallback((input: ReportInput, label: string, isPaper: boolean) => {
    if (category === '') setCategory(input.category);
    if (!note.trim()) setNote(input.note);
    if (isPaper && input.paperItemId) setRecovered({ itemId: input.paperItemId, label });
  }, [category, note, setCategory, setNote]);
  const retargetHint = recovered && items !== null ? recovered.label : '';
  return { retargetHint, restore };
}
