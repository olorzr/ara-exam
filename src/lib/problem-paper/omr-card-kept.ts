import { supabase } from '@/lib/supabase';
import { sameInstant } from './same-instant';

/**
 * 고른 OMR 카드가 저장 뒤 문제지에 실제로 남지 않았을 때의 안내(코덱스 45R).
 * sql/122 가 적용되기 전의 DB(카드 키를 모르는 저장 RPC)에 새 앱이 붙으면 저장은 성공하지만 카드는 말없이 빠진다 —
 * 그러면 기본 90A 로 인쇄·채점된다.
 */
export const OMR_CARD_NOT_SAVED_MESSAGE =
  '고른 OMR 카드가 문제지에 저장되지 않았어요(시스템이 아직 업데이트 중이에요). 지금은 기본 90A 답안지로 인쇄·채점돼요 — '
  + '잠시 뒤 문제지를 고쳐 카드를 다시 골라 주세요.';

/** 다시 읽기 기한 — 넘기면 확인하지 못한 것으로 보고 저장 뒤 단계로 넘어간다(코덱스 46R — 멈춘 읽기가 저장 화면을 묶었다) */
export const OMR_CARD_KEPT_TIMEOUT_MS = 8_000;

interface SavedRow {
  settings?: { omrCard?: { id?: unknown } } | null;
  updated_at?: unknown;
}

/** 두 판(timestamptz 글자)이 같은 때인가 — 글자 모양(RPC·REST)이 달라도 같은 순간이면 같다. 마이크로초까지 본다(코덱스 47R) */
function sameRevision(a: unknown, b: string): boolean {
  return typeof a === 'string' && sameInstant(a, b);
}

/**
 * 카드를 골라 저장한 문제지에 카드가 남았는가 — 카드 키가 **빠졌다고 확인될 때만** false 다.
 * 못 읽거나 기한을 넘기면 남았다고 본다(조회 실패로 거짓 경고를 띄우지 않는다). 다른 카드가 붙어 있으면 다른 탭의 저장이 끼어든
 * 것이라 남았다고 본다(코덱스 46R — 다른 탭이 45칸 카드로 바꾼 문제지에 '90A 로 인쇄돼요' 를 띄웠다). 저장한 판(`revision`)을
 * 주면 그 판 그대로일 때만 판정한다.
 * @param paperId - 저장한 문제지
 * @param revision - 이 저장이 만든 문제지 판(`updated_at`) — 고치기 저장이 준다
 * @returns 카드 키가 없는 것을 그 판에서 확인했으면 false, 아니면 true
 */
export async function omrCardKept(paperId: string, revision?: string): Promise<boolean> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => { controller.abort(); resolve('timeout'); }, OMR_CARD_KEPT_TIMEOUT_MS);
  });
  try {
    const query = supabase.from('problem_papers').select('settings, updated_at').eq('id', paperId)
      .abortSignal(controller.signal).maybeSingle();
    const got = await Promise.race([query, timeout]);
    if (got === 'timeout') return true;
    const { data, error } = got;
    if (error || !data) return true;
    const row = data as SavedRow;
    if (revision !== undefined && !sameRevision(row.updated_at, revision)) return true;
    const kept = row.settings?.omrCard?.id;
    return typeof kept === 'string' && kept.length > 0;
  } catch {
    return true;
  } finally {
    clearTimeout(timer);
  }
}
