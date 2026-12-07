'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { FileDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { omrCardDriftMessage, type OmrCardLiveState, type OmrCardRead } from '@/hooks/useOmrCardLive';
import {
  OMR_CARD_BUSY_MESSAGE, OMR_CARD_SETTLE_TIMEOUT_MS, askHoldAgain, finalAsk, pendingOf, revisionAfterReads, settleNewerWithin,
  type ReadSettler,
} from '@/lib/problem-paper/omr-card-settle';
import type { PaperSyncHoldLink } from '@/hooks/usePaperSyncHold';
import { openSignedInNewTab } from '@/lib/problem-bank/open-signed';
import { paperSyncHoldMessage } from '@/lib/problem-paper/paper-edit';
import { holdOutranksDrift } from '@/lib/problem-paper/omr-card-drift';
import {
  PAPER_CARD_EXAM_UNVERIFIED_MESSAGE, PAPER_CARD_FILE_CHANGED_MESSAGE, PAPER_CARD_MISSING_MESSAGE, PAPER_CARD_STALE_MESSAGE,
  PAPER_CARD_UNVERIFIED_MESSAGE, serverCard,
} from '@/lib/problem-paper/paper-card-snapshot';
import type { PaperOmrCard } from '@/lib/problem-paper/omr-card-advice';

export { omrCardDriftMessage, PAPER_CARD_EXAM_UNVERIFIED_MESSAGE, PAPER_CARD_STALE_MESSAGE, PAPER_CARD_UNVERIFIED_MESSAGE };

interface PaperOmrCardLinkProps {
  card: PaperOmrCard;
  /** 보기 화면이 들고 있는 카드 확인(`useOmrCardLive`) — 인쇄 확인과 같은 상태를 본다 */
  live: OmrCardLiveState;
  /** 문제지 판 확인(`usePaperRevisionWatch`) — 다른 곳에서 고쳐졌으면 카드도 바뀌었을 수 있다(코덱스 9R). 확인하지 못했으면 'unavailable' */
  revision: { stale: boolean; check: () => Promise<boolean | 'unavailable'>; staleNow?: () => boolean };
  /** 정답표 반영 대기(아는 값 · 가장 새 값 · 다시 묻기) — 성적의 카드와 다를 수 있으니 열지 않는다(코덱스 23·25R) */
  hold?: Pick<PaperSyncHoldLink, 'hold' | 'current' | 'check' | 'settle' | 'mark'>
    & Partial<Pick<PaperSyncHoldLink, 'unverified' | 'snapshot' | 'missing' | 'pending'>>;
  /** 이 화면이 그린 문제지 판(`updated_at` 글자) — 마지막 상태 물음이 돌려준 판과 견준다(코덱스 63R) */
  viewedRevision?: string;
  /** 이 화면의 문제지 id — 누를 때 잡은 범위(문제지 · 판 · 카드)가 열기 직전에도 그대로인지 본다(코덱스 75R) */
  paperId?: string;
}

/** 주소 콜백이 '확인 끝' 을 알리는 표지 — 실제 주소는 옮기기 바로 앞의 동기 확인이 고른다 */
const READY = 'ready';

/**
 * 반영 대기 물음 결과로 열기를 멈출 까닭 — 반영 대기 · 못 물음 · 문제지 없음(64R) · 받는 시험을 못 확인함(코덱스 61R)
 * @param asked - `hold.check()` 의 답
 * @param hold - 반영 대기 묶음(받는 시험 확인 여부를 동기로 본다)
 * @returns 알릴 글(멈추지 않으면 null)
 */
function holdRefusal(asked: Awaited<ReturnType<PaperSyncHoldLink['check']>>, hold: PaperOmrCardLinkProps['hold']): string | null {
  if (asked === 'unavailable') return PAPER_CARD_UNVERIFIED_MESSAGE;
  // 먼저 시작한 물음과 늦게 시작한 물음이 다른 상태를 봤고 다시 물어도 가려지지 않았다(코덱스 70R)
  if (asked === 'busy') return OMR_CARD_BUSY_MESSAGE;
  if (asked !== null) return paperSyncHoldMessage(asked);
  if (hold?.missing?.()) return PAPER_CARD_MISSING_MESSAGE;
  return hold?.unverified?.() ? PAPER_CARD_EXAM_UNVERIFIED_MESSAGE : null;
}

/**
 * '카드 PDF' — 문제지에 고른 OMR 카드의 인쇄 파일을 새 탭으로 연다(관리자센터 양식 버킷, 공개 주소).
 *
 * 누를 때 카드를 **다시 읽어** 칸 수와 주소를 한 번에 받는다 — 빈 탭을 먼저 동기로 열어 팝업 차단을 피한다
 * (`openSignedInNewTab`, 시험 보기와 같은 수법). 그 사이 칸 수가 바뀌었거나 없어졌으면 탭을 닫고 고치는 길을
 * 알린다(코덱스 4·5R) — 열어 둔 화면에서 새 카드 PDF 를 경고 없이 열지 않게.
 * 문제지 판도 다시 본다 — 다른 탭이 카드를 바꿨으면 이 화면의 카드(옛 카드)의 PDF 를 열면 안 된다(코덱스 9R). 판은 카드를
 * 읽은 **뒤에** 본다(열기 바로 앞 — 카드 읽기가 늦는 사이의 변경까지, 코덱스 10R). 판 확인 뒤에는 끝난 카드 읽기 중
 * 가장 새 결과(`latestRead` — 어긋남과 주소)를 다시 본다 — 그 사이 도착한 '카드 없어짐'·바뀐 파일을 놓치지 않게(코덱스 11·13R).
 * 판 확인이 **'그대로' 일 때만** 연다 — 조회가 실패하거나 기한(8초)을 넘기면 '바뀌지 않음' 이 아니라 '확인 못 함' 이라
 * 빈 탭을 닫고 다시 누르게 한다(코덱스 21R — 실패를 그대로로 읽어 다른 탭이 바꾼 카드의 옛 PDF 를 열 수 있었다).
 * 판이 바뀐 것을 이미 알면 단추를 그리지 않는다(화면이 '고쳐졌어요' 안내를 띄운다). 고친 내용이 아직 성적에 반영되지
 * 않았으면(반영 대기 — 채점 여부와 상관없이) 단추 대신 그 사실을 알리고, 누를 때도 다시 묻는다(코덱스 23·25R). ⚠️ 그 물음은
 * 카드 읽기·판 확인보다 **먼저** 한다(코덱스 24R — 판 확인 뒤에 기다리면 그사이 다른 탭이 카드를 바꿔도 옛 PDF 를 열었다).
 * 못 물으면(8초 기한·실패) '그대로' 를 확인하지 못한 것과 같이 열지 않는다. 열기 바로 앞에서 가장 새로 아는 값도 본다
 * (기다리는 사이 툴바 경고가 다시 물어 반영 대기를 알았을 수 있다, 코덱스 25R).
 * @param props - 고른 카드 · 카드 확인 · 문제지 판 확인 · 반영 대기
 */
export default function PaperOmrCardLink({ card, live, revision, hold, viewedRevision, paperId }: PaperOmrCardLinkProps) {
  const [busy, setBusy] = useState(false);
  // 누를 때의 범위와 지금 범위 · 붙어 있는지 — 떠난 뒤 늦게 끝난 확인이 빈 탭을 옛 문제지의 PDF 로 옮기지 않게(코덱스 75R).
  // 떼어질 때 **커밋 안에서** 내린다(레이아웃 정리 — 수동 효과 정리는 커밋 뒤라 그 틈에 끝난 확인이 열었다)
  const scope = `${paperId ?? ''}:${viewedRevision ?? ''}:${card.id}`;
  const scopeRef = useRef(scope);
  const aliveRef = useRef(true);
  useLayoutEffect(() => { scopeRef.current = scope; });
  useLayoutEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const open = async () => {
    setBusy(true);
    const clickScope = scope;
    /** 화면을 떠났거나 다른 문제지 · 판 · 카드로 바뀌었다 — 탭을 닫고 말없이 멈춘다(떠난 화면의 알림을 띄우지 않는다) */
    const left = () => !aliveRef.current || scopeRef.current !== clickScope;
    let drifted = false;
    let clicked: OmrCardRead | null = null;
    // 마지막 상태 물음을 시작할 때 반영돼 있던 카드 읽기 차례(코덱스 64R)
    let readMark = 0;
    // 기다릴 읽기 — 카드 읽기와 반영 대기 물음(동기 `pending` 까지 실어 마지막 확인이 본다, 코덱스 69R)
    const settlers: ReadSettler[] = hold ? [live, { settle: hold.settle, mark: hold.mark, pending: hold.pending }] : [live];
    const refuse = (message: string): null => {
      drifted = true;
      if (!left()) toast.error(message);
      return null;
    };
    /**
     * 탭을 옮기기 **바로 앞의 동기 확인**(코덱스 47R — 주소 콜백 안에서 하면 그 await 가 이어지는 사이 판 감시가 바뀜을
     * 확인해도 옛 PDF 를 열었다). 판 확인을 기다리는 사이 다른 읽기(창 복귀)가 더 새 결과를 가져왔을 수 있어 끝난 읽기 중 가장
     * 새 결과로 어긋남과 **주소를 함께** 본다(코덱스 11·13R), 반영 대기를 새로 알았거나(25R) 판 감시가 바뀜을 확인했으면(46R) 열지 않는다.
     */
    const finalCheck = (now: OmrCardRead): string | null => {
      if (left()) {
        drifted = true;
        return null;
      }
      // 마지막 기다림이 끝난 뒤의 마이크로태스크 틈에 시작한 읽기(창 복귀 · 다시 보낸 뒤)가 돌면 그 결과를 모른 채 열지 않는다(코덱스 69R)
      if (pendingOf(settlers)) return refuse(OMR_CARD_BUSY_MESSAGE);
      const cached = live.latestRead();
      const drift = cached ? cached.drift : now.drift;
      if (drift) return refuse(omrCardDriftMessage(drift, card.name));
      // 누를 때의 읽기가 주소를 못 받았으면(실패·없어짐) 열지 않는다 — 앞서 읽어 둔 옛 주소를 열면 관리자센터가 같은 칸 수의
      // 새 파일로 바꾼 뒤에도 옛 PDF 가 나간다(코덱스 14R). 허락은 누를 때의 읽기로, 주소는 마지막 확인으로(45R)
      if (!now.ownHadFileUrl) return null;
      const latestHold = hold?.current() ?? null;
      if (latestHold) return refuse(paperSyncHoldMessage(latestHold));
      if (hold?.unverified?.()) return refuse(PAPER_CARD_EXAM_UNVERIFIED_MESSAGE);
      if (revision.staleNow?.()) return refuse(PAPER_CARD_STALE_MESSAGE);
      // 주소·판·지워짐은 **가장 새로 아는** 상태 스냅샷에서 다시 고른다(63R 의 주소를 옮기기 앞에서 다시 — 코덱스 65R: 마지막 물음 뒤
      // 창 복귀 물음이 지워짐 · 새 판 · 새 주소를 가져와도 저장해 둔 옛 주소를 열었다). 주소 키가 없는 옛 RPC 면 카드 읽기의 주소
      if (hold?.missing?.()) return refuse(PAPER_CARD_MISSING_MESSAGE);
      const server = hold ? serverCard(hold.snapshot?.(), viewedRevision) : null;
      if (server && 'refusal' in server) return server.refusal ? refuse(server.refusal) : null;
      const serverUrl = server?.url ?? null;
      // 마지막 물음을 기다리는 사이 끝난 카드 읽기(창 복귀)가 다른 주소를 봤으면 어느 쪽이 새 파일인지 모른다 — 열지 않고 다시
      // 누르게 한다(코덱스 64R — 물음이 옛 주소 A 를 잡은 뒤 늦게 오는 사이 그 읽기가 바뀐 주소 B 를 먼저 가져와도 A 를 열었다)
      if (serverUrl && cached && live.mark() !== readMark && cached.fileUrl !== serverUrl) return refuse(PAPER_CARD_FILE_CHANGED_MESSAGE);
      if (serverUrl) return serverUrl;
      return cached ? cached.fileUrl : now.fileUrl;
    };
    try {
      const result = await openSignedInNewTab(card.id, async () => {
        // 반영 대기는 **맨 먼저** 묻는다 — 카드 읽기·판 확인 뒤에 기다리면 그사이의 변경을 놓친다(코덱스 24R)
        const first = hold ? holdRefusal(await hold.check(), hold) : null;
        if (first) return refuse(first);
        // 카드를 먼저 읽고 판은 **그 뒤에**(열기 바로 앞) 본다 — 함께 돌리면 판 확인이 먼저 끝난 뒤 카드 읽기가 늦는 사이
        // 다른 탭이 카드를 바꿔도 옛 PDF 를 열었다(코덱스 10R)
        const now = await live.read();
        // 판 확인을 기다리는 사이 시작한·끝난 카드 읽기 · 반영 대기 물음(창 복귀)도 보고 판을 다시 본다(코덱스 16·18·32R)
        const changed = now.busy ? 'busy' : await revisionAfterReads(settlers, revision.check);
        if (changed === 'busy') return refuse(OMR_CARD_BUSY_MESSAGE);
        if (changed === 'unavailable') return refuse(PAPER_CARD_UNVERIFIED_MESSAGE);
        if (changed) return refuse(PAPER_CARD_STALE_MESSAGE);
        // 마지막으로 상태를 한 번 더 묻는다(기한 8초) — 카드를 읽고 판을 보는 사이 관리자센터가 받는 시험을 지웠을 수 있고
        // (판도 카드도 그대로다, 코덱스 61R), 같은 물음이 받는 시험 · 카드 PDF 주소 · 문제지 판을 한 스냅샷으로 준다(63R)
        // 기다리며 무엇이든 반영했으면 상태를 다시 묻는다 — 마지막 물음이 정말 마지막이 될 때까지(코덱스 99R — 물음 뒤 카드 읽기를
        // 기다리는 사이 받는 시험이 지워지면 같은 카드 결과로 앞의 '깨끗' 한 답을 믿고 열었다, `askHoldAgain`)
        // 표식은 첫 마지막 물음 앞에서 한 번 — 다시 물은 뒤에도 그 사이 끝난 카드 읽기의 다른 주소를 놓치지 않게(64·67R)
        readMark = live.mark();
        const startedAt = Date.now();
        for (let round = 0; hold; round += 1) {
          const cardSince = live.mark(); // 물음 앞에서 — 물음이 오는 사이 끝난 카드 읽기도 다시 묻게(코덱스 100R)
          const asked = await finalAsk(hold.check, round, startedAt + OMR_CARD_SETTLE_TIMEOUT_MS); // 다시 묻기도 한 기한(101R)
          if (asked === 'timeout') return refuse(OMR_CARD_BUSY_MESSAGE);
          const last = holdRefusal(asked, hold);
          if (last) return refuse(last);
          const server = serverCard(hold.snapshot?.(), viewedRevision);
          if (server && 'refusal' in server) return server.refusal ? refuse(server.refusal) : null;
          // 그 물음이 늦게 오는 사이 시작한 더 새 물음(창 복귀)과 **카드 읽기**가 아직 돌면 한 기한(8초) 안에서 다 끝날 때까지 —
          // 결과는 아래 finalCheck 가 본다(66R. 67R — 상태 물음이 주소 A 를 먼저 가져오고 같은 창 복귀의 카드 읽기가 바뀐 주소 B 를
          // 아직 읽는 사이 A 를 열었다. 기다린 뒤 B 가 들어오면 finalCheck 가 주소가 다르다고 멈춘다)
          const waited = await settleNewerWithin(settlers, undefined, { since: [cardSince], until: startedAt + OMR_CARD_SETTLE_TIMEOUT_MS });
          const next = waited === 'timeout' ? 'busy' : askHoldAgain(waited, round, startedAt);
          if (next === 'busy') return refuse(OMR_CARD_BUSY_MESSAGE);
          if (next === 'done') break;
        }
        clicked = now;
        return READY;
      }, () => (clicked ? finalCheck(clicked) : null));
      if (left()) return;
      if (result === 'blocked') toast.error('새 탭이 막혔어요. 브라우저의 팝업 차단을 풀어 주세요.');
      if (result === 'failed' && !drifted) toast.error(`'${card.name}' 카드 파일을 찾지 못했어요. 관리자센터 OMR 양식에서 확인해 주세요.`);
    } finally {
      setBusy(false);
    }
  };

  if (revision.stale) return null;

  // 채점 전 반영 대기인데 카드 문제가 확인됐으면 카드 문제가 먼저다(코덱스 98R — 다시 보내도 지워진 카드라 거절된다)
  if (hold?.hold && holdOutranksDrift(hold.hold, live.drift)) {
    return <p role="alert" className="max-w-md text-xs font-medium text-red-700 break-keep">{paperSyncHoldMessage(hold.hold)}</p>;
  }

  if (live.drift) {
    return (
      <p role="alert" className="max-w-md text-xs font-medium text-red-700 break-keep [overflow-wrap:anywhere]">
        {omrCardDriftMessage(live.drift, card.name)}
      </p>
    );
  }

  return (
    <Button type="button" size="sm" variant="outline" onClick={() => void open()} disabled={busy}
      aria-label={`OMR 카드 '${card.name}' 인쇄 파일 열기(새 탭)`}>
      <FileDown className="h-3.5 w-3.5" />
      <span className="ml-1">카드 PDF</span>
    </Button>
  );
}
