'use client';

import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import {
  adviseOmrCard, toPaperOmrCard, type OmrCardAdvice, type PaperOmrCard,
} from '@/lib/problem-paper/omr-card-advice';
import { fetchOmrCardOptions, type OmrCardList } from '@/lib/problem-paper/omr-cards';
import { onOmrCardListReload } from '@/lib/problem-paper/omr-card-refresh';
import type { OmrKeyPlan } from '@/lib/problem-paper/omr-payload';
import type { PaperSettings } from '@/types/problem-bank';

interface OmrCardChoiceArgs {
  settings: PaperSettings;
  setSettings: Dispatch<SetStateAction<PaperSettings>>;
  /** OMR 정답표 미리보기 — 객관식 마지막 번호가 추천의 기준이다 */
  plan: OmrKeyPlan | null;
  /** 고치기 화면인가 — 고치기에서는 카드를 저절로 바꾸지 않는다(이미 뽑았을 수 있다) */
  editing: boolean;
  /** 고치기 — 저장된 카드(없으면 기본 90A). 카드만 그 값으로 되돌릴 때 쓴다 */
  saved?: PaperOmrCard;
}

/** 카드 둘이 같은 양식인가 */
function sameCard(a: PaperOmrCard | undefined, b: PaperOmrCard | undefined): boolean {
  return (a?.id ?? null) === (b?.id ?? null) && a?.name === b?.name && a?.perSheet === b?.perSheet;
}

/** 설정에 카드를 넣거나 뺀다(없으면 키도 없다 — 옛 문제지 모양) */
function withCard(settings: PaperSettings, card: PaperOmrCard | undefined): PaperSettings {
  if (card) return { ...settings, omrCard: card };
  const rest = { ...settings };
  delete rest.omrCard;
  return rest;
}

/** 저장 잠금 안내 — 목록을 읽는 중 */
export const OMR_CARD_BLOCK_LOADING = 'OMR 카드 목록을 읽는 중이에요';
/** 저장 잠금 안내 — 직접 고른 카드의 이름·칸 수가 바뀌었다(다시 골라야 풀린다) */
export const OMR_CARD_BLOCK_STALE = '고른 OMR 카드의 이름이나 칸 수가 바뀌었어요 — 카드를 다시 골라 주세요';
/** 저장 잠금 안내 — 추천 카드를 설정에 넣는 바로 그 순간 */
export const OMR_CARD_BLOCK_SYNCING = '추천 OMR 카드를 맞추는 중이에요';

/**
 * 문제지의 OMR 카드 고르기 — 목록 읽기 · 추천 · 직접 고르기.
 *
 * 만들기 화면은 **추천 카드가 기본**이다 — 문항을 담고 뺄 때마다 추천을 따라가고, 선생님이 직접 고르면 그 뒤로는
 * 그 카드를 지킨다('추천으로' 로 되돌린다). 고치기 화면은 저절로 바꾸지 않고 추천을 한 줄로만 알린다.
 * 고른 카드는 조합 상태의 `settings.omrCard` 에 들어가 저장 RPC 로 그대로 간다(sql/122).
 * 만들기에서 목록을 읽는 동안은 저장을 잠근다(`blocksSave`) — 그 사이 저장하면 카드 없이(= 90A) 굳는다.
 * 직접 고른 카드의 이름·칸 수가 바뀌었을 때도 다시 고를 때까지 잠근다(코덱스 31R).
 * @param args - 설정 · 정답표 미리보기 · 고치기 여부
 */
export function useOmrCardChoice({ settings, setSettings, plan, editing, saved }: OmrCardChoiceArgs) {
  const { omr } = settings;
  const [list, setList] = useState<OmrCardList | null>(null);
  /** 만들기에서 직접 고른 카드(고른 때의 스냅샷) — 목록을 못 읽는 동안에도 기억한다(코덱스 32R) */
  const [manualPick, setManualPick] = useState<PaperOmrCard | null>(null);
  const manual = manualPick !== null;

  // OMR 을 켤 때 한 번 읽는다(끄고 켜도 다시 안 읽는다). 읽는 사이 꺼지면 결과를 버리고 다음에 켤 때 다시 읽는다.
  // 직접 고른 카드는 **읽기에 성공한** 새 목록에 그 카드가 없을 때만 잊는다(없어짐·못 쓰게 됨 → 만들기는 다시 추천).
  // 못 읽은 목록(빈 목록)으로 잊으면, 다시 읽어 이름만 바뀐 그 카드가 있어도 말없이 추천 카드로 굳었다(코덱스 32R)
  useEffect(() => {
    if (!omr || list) return undefined;
    let alive = true;
    void fetchOmrCardOptions().then((result) => {
      if (!alive) return;
      setList(result);
      if (result.failed) return;
      setManualPick((prev) => (prev && !result.options.some((o) => o.id === prev.id) ? null : prev));
    });
    return () => { alive = false; };
  }, [omr, list]);

  // 저장이 카드 거절로 막히면 목록을 다시 읽는다(코덱스 14R) — 비우면 위 이펙트가 다시 읽고, 만들기는 그동안 저장을 잠근다.
  // 담은 문항·제목은 건드리지 않는다. 직접 고른 것은 **새 목록에 그 카드가 없을 때만** 풀린다(위 이펙트, 코덱스 31R —
  // 이름만 바뀐 90A 를 직접 골랐는데 풀면 다음 저장이 말없이 추천 카드로 굳었다)
  useEffect(() => onOmrCardListReload(() => setList(null)), []);

  const lastObjectiveNo = plan?.lastObjectiveNo ?? 0;
  const advice: OmrCardAdvice | null = useMemo(
    () => (list ? adviseOmrCard(list.options, lastObjectiveNo) : null),
    [list, lastObjectiveNo],
  );

  // 만들기에서 추천을 따라갈 때 설정에 있어야 할 카드. 추천이 없으면(객관식 없음 · 목록 없음) 비워 성적 시스템이 90A 를 붙인다.
  // 목록을 못 읽었으면 직접 고른 것이 있어도 카드를 비운다(90A 로 저장하는 길 — 고른 카드는 기억해 두었다가 다시 읽으면 되살린다)
  const listOk = list !== null && !list.failed;
  const manualOption = manualPick && listOk ? list.options.find((o) => o.id === manualPick.id) : undefined;
  const following = !editing && omr && list !== null && (!manual || list.failed);
  const restoring = !editing && omr && manualOption !== undefined;
  const advisedCard = useMemo(() => (advice ? toPaperOmrCard(advice.card) : undefined), [advice]);
  // 만들기에서 직접 고른 카드의 이름·칸 수가 관리자센터에서 바뀌었다 — '바뀐 이름(칸 수)으로 다시 고르기' 로 굳힐 때까지
  // 저장을 잠근다(옛 스냅샷은 sql/122 가 거절한다, 코덱스 31R)
  const manualStale = !editing && omr && !!manualOption && !sameCard(settings.omrCard, toPaperOmrCard(manualOption));

  useEffect(() => {
    if (!following) return;
    setSettings((prev) => (sameCard(prev.omrCard, advisedCard) ? prev : withCard(prev, advisedCard)));
  }, [following, advisedCard, setSettings]);

  // 못 읽던 목록을 다시 읽었는데 직접 고른 카드가 있다 — 고른 때의 스냅샷을 되돌려 놓는다(이름·칸 수가 바뀌었으면
  // `manualStale` 이 '다시 고르기' 까지 저장을 잠근다)
  useEffect(() => {
    if (!restoring || !manualPick) return;
    setSettings((prev) => (prev.omrCard?.id === manualPick.id ? prev : withCard(prev, manualPick)));
  }, [restoring, manualPick, setSettings]);

  /** 목록에서 카드를 고른다 */
  const pick = useCallback((id: string) => {
    const option = list?.options.find((o) => o.id === id);
    if (!option) return;
    setManualPick(toPaperOmrCard(option));
    setSettings((prev) => withCard(prev, toPaperOmrCard(option)));
  }, [list, setSettings]);

  /** 만들기 — 직접 고른 것을 버리고 다시 추천을 따른다 */
  const followAdvice = useCallback(() => setManualPick(null), []);

  /**
   * 고치기 — 카드만 저장값으로 되돌린다(카드 없음이면 키를 뺀다 = 기본 90A). 담은 문항·제목은 그대로다.
   * 고른 카드가 저장에서 거절되고 목록에 다른 카드가 없거나 못 읽어도 다른 고친 것을 저장할 길이 남게(코덱스 15R)
   */
  const keepSaved = useCallback(() => setSettings((prev) => withCard(prev, saved)), [saved, setSettings]);

  /** 못 읽은 목록을 다시 읽는다(비우면 위 이펙트가 읽는다, 코덱스 19R) */
  const retry = useCallback(() => setList(null), []);

  // 저장을 잠그는 까닭 — 툴바가 그대로 안내한다(코덱스 37R: 다시 고를 카드인데 '목록을 읽는 중' 이라 알렸다)
  const blockReason: string | null = !editing && omr && list === null
    ? OMR_CARD_BLOCK_LOADING
    : manualStale
      ? OMR_CARD_BLOCK_STALE
      : following && !sameCard(settings.omrCard, advisedCard) ? OMR_CARD_BLOCK_SYNCING : null;

  return {
    options: list?.options ?? [],
    failed: list?.failed ?? false,
    /** 목록을 읽는 중 */
    loading: omr && list === null,
    /**
     * 만들기에서 저장을 잠근다 — 목록을 아직 못 받았거나, 추천을 따르는데 설정에 아직 그 카드가 안 들어갔다.
     * 추천은 이펙트가 설정에 쓰므로 목록·문항이 바뀐 바로 그 렌더에는 옛 카드(또는 없음)가 남아 있다 — 그때 저장하면
     * 추천과 다른 카드(90A)로 굳는다(코덱스 1R). 고치기는 카드를 안 바꾸면 저장값이 남아 막지 않는다.
     */
    blocksSave: blockReason !== null,
    /** 잠근 까닭(잠그지 않으면 null) — 읽는 중 · 다시 고르기 · 추천 맞추는 중 */
    blockReason,
    advice,
    lastObjectiveNo,
    /** 직접 고른 카드를 지키는 중(목록을 못 읽어 90A 로 저장되는 동안은 아니다) */
    manual: manual && !(list?.failed ?? false),
    pick,
    followAdvice,
    /** 고치기에서 카드를 저장값과 다르게 바꿨는가 */
    cardChanged: editing && omr && !sameCard(settings.omrCard, saved),
    keepSaved,
    retry,
  };
}

/** 카드 고르기 상태 — 고르기 칸이 받는다 */
export type OmrCardChoice = ReturnType<typeof useOmrCardChoice>;
