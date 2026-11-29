'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { announceReport, provesNotSaved } from '@/components/problem-report/report-submit';
import { currentUserId, submitProblemReport, type ReportInput } from '@/lib/problem-report/queries';
import {
  clearPending, hasPending, loadPending, prunePending, savePending, type PendingEntry,
} from '@/lib/problem-report/pending-store';

/** 남은 저장을 어디에 둘지 — 계정과 신고 대상(문항·저장 항목·문제지)으로 가른다 */
export interface PendingScope {
  userId: string | null;
  targetKey: string;
}

/** 남은 저장 확정의 결과 — `notSaved` 면 RPC 가 거절한 오류(판 충돌이면 거절 뒤처리를 똑같이 건다, 44R) */
export type SettleResult = { outcome: 'saved' | 'unknown' } | { outcome: 'notSaved'; error: unknown };

/** 결과를 모르는 저장 다루기 */
export interface PendingReportView {
  /** 결과를 모르는 채 남은 저장(없으면 null) — 있으면 신고 단추를 잠그지 않는다(확정하러 눌러야 한다) */
  pending: ReportInput | null;
  /** 결과를 모르는 채 끊긴 저장을 **보낸 그대로**, 보낸 계정·보여 줄 글(문제지 번호 등)과 함께 남긴다 */
  remember: (input: ReportInput, userId: string | null, label?: string) => void;
  /** 남은 저장이 무엇이었는지 보여 줄 글(없으면 '') */
  pendingLabel: string;
  /** 보내기 전에 보관만 한다(54R) */
  stage: (input: ReportInput, userId: string | null, label?: string) => void;
  /** 결과가 확정된 보내기의 보관분을 지운다(보낸 계정의 범위에서) */
  unstage: (input: ReportInput, userId: string | null) => void;
  /**
   * 남은 저장을 먼저 확정한다(판 확인보다 먼저 — 그사이 문항이 지워지거나 문제지가 바뀌어도 이미 저장된 신고를 찾는다, 38R).
   * 보낸 계정과 지금 계정이 다르면 보내지 않는다(44R).
   * @returns `saved`(알리고 창을 닫았다) · `notSaved`(RPC 가 거절 — 앞 저장은 없다) · `unknown`(또 모름·다른 계정 — 남긴다)
   */
  settle: () => Promise<SettleResult>;
  /** 창을 닫아도 되나 — 남은 저장이 브라우저에 보관됐으면 그냥 닫고(다시 열면 되살아난다), 보관 못 했으면 묻는다(41·51R) */
  confirmDiscard: () => boolean;
}

/**
 * 신고 저장이 응답 없이 끊겼을 때 — 고친 내용을 같은 요청 번호로 보내면 서버는 처음 신고를 돌려주고 창은 고친 것이 저장된 줄 안다.
 * 그래서 끊긴 저장을 보낸 그대로 기억해 다음 누름이 먼저 확정한다(코덱스 38R).
 * @param onClose - 창 닫기
 * @returns 남은 저장 · 기억 · 확정
 */
export function usePendingReport(onClose: () => void, scope?: PendingScope): PendingReportView {
  // 계정·대상마다, 요청 번호마다 브라우저에 보관한다 — 로그인이 풀려 창이 닫혀도 같은 대상을 다시 열면 되살린다(51·53R)
  const store = scope?.userId ? `${scope.userId}:${scope.targetKey}` : null;
  const [entry, setEntry] = useState<PendingEntry | null>(() => (store ? loadPending(store) : null));
  // 계정이 늦게 읽혀(창을 연 뒤 로그인 정보가 옴) 열쇠가 생기면 그때 되살린다 — 렌더 중 파생 상태(효과 안에서 상태를 안 바꾼다)
  const [seenStore, setSeenStore] = useState(store);
  if (seenStore !== store) {
    // 범위(계정·대상)가 바뀌면 그 범위의 보관분으로 바꾼다 — 다른 탭에서 계정이 A → B 로 바뀌면 A 의 남은 저장을 B 에게 보이지 않는다
    // (A 의 보관분은 그대로 — A 로 돌아오면 되살아난다, 54R)
    setSeenStore(store);
    setEntry(store ? loadPending(store) : null);
  }
  // 열릴 때마다 기한 지난 칸을 지운다(다시 안 여는 대상의 신고 내용까지, 53R)
  useEffect(() => { prunePending(); }, []);
  // 지금 범위 — 커밋된 값. 늦게 온 결과는 **보낸 계정의 범위**로 보관하고, 화면은 그 범위가 아직 지금 범위일 때만 바꾼다(55R —
  // 다른 탭에서 A → B 로 바뀐 뒤 A 의 늦은 실패가 B 의 화면에 A 의 글을 띄우거나 B 의 남은 저장을 지우지 않게)
  const activeRef = useRef(store);
  useLayoutEffect(() => { activeRef.current = store; }, [store]);
  // 범위 없이 쓰면(계정을 모른다) 보관하지 않고 화면에만 둔다 — 그때는 열쇠가 둘 다 null 이라 화면 갱신이 그대로 된다
  const targetKey = scope ? scope.targetKey : null;
  const scopeOf = useCallback(
    (userId: string | null) => (targetKey !== null && userId ? `${userId}:${targetKey}` : null),
    [targetKey],
  );
  const pending = entry?.input ?? null;
  const remember = useCallback((input: ReportInput, userId: string | null, label?: string) => {
    const next: PendingEntry = { input, userId, ...(label ? { label } : {}) };
    const own = scopeOf(userId);
    if (own) savePending(own, next);
    if (own === activeRef.current) setEntry(next);
  }, [scopeOf]);
  /** 보내기 **전에** 보관만 한다(화면 상태는 그대로) — 응답 전에 탭을 닫아도 다시 열면 그 요청 번호로 확정할 수 있게(54R) */
  const stage = useCallback((input: ReportInput, userId: string | null, label?: string) => {
    const own = scopeOf(userId);
    if (own) savePending(own, { input, userId, ...(label ? { label } : {}) });
  }, [scopeOf]);
  /** 결과가 확정된 보내기의 보관분을 지운다(저장됨·RPC 가 거절) — 보낸 계정의 범위에서 */
  const unstage = useCallback((input: ReportInput, userId: string | null) => {
    const own = scopeOf(userId);
    if (own) clearPending(own, input.requestId);
  }, [scopeOf]);
  /** 확정된 저장을 놓는다 — 그 요청 번호 칸만 지우고(다른 탭의 남은 저장은 그대로, 53R), 화면은 같은 저장일 때만 비운다(55R) */
  const release = useCallback((done: PendingEntry) => {
    const own = scopeOf(done.userId);
    if (own) clearPending(own, done.input.requestId);
    // 같은 범위에 남은 다음 저장(다른 탭이 남긴 것)을 불러온다 — 비우면 새로 보내기가 열려 그 저장과 겹칠 수 있다(57R)
    if (own === activeRef.current) setEntry((prev) => (prev?.input.requestId === done.input.requestId ? (own ? loadPending(own) : null) : prev));
  }, [scopeOf]);
  const settle = useCallback(async (): Promise<SettleResult> => {
    if (!entry) return { outcome: 'unknown' };
    // 다른 탭에서 계정이 바뀌었으면 같은 요청 번호도 다른 사람 것이다 — 보내지 않는다(44R)
    if ((await currentUserId()) !== entry.userId) {
      toast.error('다른 계정으로 바뀌었어요. 처음 신고한 계정으로 돌아와 다시 눌러 주세요.');
      return { outcome: 'unknown' };
    }
    try {
      const id = await submitProblemReport(entry.input);
      release(entry);
      await announceReport(id, true);
      onClose();
      return { outcome: 'saved' };
    } catch (e) {
      // RPC 가 스스로 거절했으면 앞 신고는 저장되지 않았다(같은 번호면 이미 저장된 신고를 먼저 돌려준다)
      if (provesNotSaved(e)) {
        release(entry);
        return { outcome: 'notSaved', error: e };
      }
      // 끊김·인증 만료 등 — 앞 신고에 대해 아무것도 모른다. 남긴다(39R)
      toast.error('앞에서 보낸 신고가 저장됐는지 아직 확인하지 못했어요. 연결·로그인을 확인하고 다시 눌러 주세요.');
      return { outcome: 'unknown' };
    }
  }, [entry, onClose, release]);
  // 남은 저장이 있어도 닫을 수 있다 — 브라우저에 남아(같은 계정·같은 대상) 다시 열면 되살아난다(51R). 저장소를 못 쓰면 묻는다(41R)
  const confirmDiscard = useCallback(() => {
    if (!pending) return true;
    if (store && hasPending(store, pending.requestId)) return true;
    return window.confirm('앞에서 보낸 신고가 저장됐는지 아직 몰라요. 창을 닫으면 다시 확인할 수 없어요(다시 신고하면 두 번 들어갈 수 있어요). 닫을까요?');
  }, [pending, store]);
  return { pending, remember, stage, unstage, settle, confirmDiscard, pendingLabel: entry?.label ?? '' };
}
