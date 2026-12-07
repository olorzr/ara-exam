'use client';

import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { paperSaveProblem } from '@/lib/problem-paper/paper-validate';
import { isOmrCardRejection, requestOmrCardListReload } from '@/lib/problem-paper/omr-card-refresh';
import { registerCreatedPaper } from '@/lib/problem-paper/create-grade-sync';
import { OMR_CARD_NOT_SAVED_MESSAGE, omrCardKept } from '@/lib/problem-paper/omr-card-kept';
import type { PaperComposer } from './usePaperComposer';

/** 저장 실패 문구 — PostgREST 오류는 `Error` 가 아닐 수 있어 `message` 칸을 직접 읽는다(카드 거절의 '다시 골라 주세요' 가 보이게) */
function saveErrorMessage(e: unknown): string {
  if (typeof e !== 'object' || e === null || !('message' in e)) return '저장하지 못했어요.';
  const { message } = e as { message?: unknown };
  return typeof message === 'string' && message ? message : '저장하지 못했어요.';
}

/**
 * 새 문제지를 저장한다 — 쓰기는 RPC 한 곳(`create_problem_paper`)이고 본문은 서버가 스냅샷으로 굳힌다.
 * 만든 뒤 학원 성적 등록과 결과 알림까지 여기서 한다(`registerCreatedPaper` — 카드를 고른 OMR 문제지는 등록을 기다려
 * `saving` 이 그동안 화면을 잠근다, 코덱스 36R).
 * @param paper - 조합 상태
 * @returns 저장 중 여부와 저장 동작(만들어진 문제지 id, 실패하면 null)
 */
export function usePaperCreateSave(paper: Pick<PaperComposer, 'items' | 'title' | 'settings' | 'omrPlan'>) {
  const [saving, setSaving] = useState(false);
  const { items, title, settings, omrPlan } = paper;

  const save = useCallback(async (): Promise<string | null> => {
    // OMR 을 골랐는데 채점할 수 없는 정답이면 **만들기 전에** 막는다 — 만들고 나면 성적 등록만 거절된다
    const problem = paperSaveProblem({ items, title, omrPlan }, 'create');
    if (problem) {
      toast.error(problem);
      return null;
    }

    setSaving(true);
    try {
      const { data, error } = await supabase.rpc('create_problem_paper', {
        p_title: title.trim(),
        p_problem_ids: items.map((i) => i.problemId),
        p_settings: settings,
      });
      if (error) throw error;
      const id = data as string;
      // 고른 카드가 실제로 저장됐는지 — sql/122 전의 DB 면 말없이 빠진다(코덱스 45R). 빠졌으면 알리고 카드 없는 문제지로 등록한다
      const cardLost = settings.omr && settings.omrCard ? !(await omrCardKept(id)) : false;
      if (cardLost) toast.error(OMR_CARD_NOT_SAVED_MESSAGE, { duration: 15000 });
      const saved = cardLost ? { ...settings, omrCard: undefined } : settings;
      await registerCreatedPaper(id, saved);  // 던지지 않는다 — 실패는 경고 토스트
      return id;
    } catch (e) {
      // 카드가 그사이 없어졌거나 못 쓰게 됐다 — 목록을 다시 읽어 추천을 새로 고른다(담은 문항은 그대로, 코덱스 14R)
      if (isOmrCardRejection(e)) requestOmrCardListReload();
      toast.error(saveErrorMessage(e));
      return null;
    } finally {
      setSaving(false);
    }
  }, [items, settings, title, omrPlan]);

  return { saving, save };
}
