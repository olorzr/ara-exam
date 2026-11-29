'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { sourceLabelWithNumber } from '@/lib/problem-bank/source-label';
import { useReportFreshness } from '@/hooks/useReportFreshness';
import { useReportState } from '@/hooks/useReportState';
import { useAuth } from '@/lib/auth-context';
import { categoryShowsState, reportSourceInput } from '@/lib/problem-report/display';
import {
  REPORT_CONFLICT_CODE, ReportSubmitError, countOpenReports, fetchPaperItemRefs, submitProblemReport,
  type PaperItemRef, type ReportInput,
} from '@/lib/problem-report/queries';
import {
  REPORT_CATEGORIES, REPORT_NOTE_MAX, isReportCategory, reportNotePlaceholder, type ReportCategory,
} from '@/lib/problem-report/types';
import ReportCurrentState from './ReportCurrentState';
import ReportItemPicker from './ReportItemPicker';
import PendingReportNotice from './PendingReportNotice';
import { announceReport, isUnknownOutcome } from './report-submit';
import { usePendingReport } from '@/hooks/usePendingReport';
import ReportFreshnessNotices from './ReportFreshnessNotices';
import ReportOriginalPage from './ReportOriginalPage';
import { VisibleText } from './ReportValueParts';
import { isPinchZoomed } from '@/hooks/useVisualViewportAnchor';
import { reportTargetKey, type ProblemSeen, type ReportTarget } from '@/lib/problem-report/report-target';

export type { ReportTarget } from '@/lib/problem-report/report-target';

interface ProblemReportDialogProps {
  open: boolean;
  onClose: () => void;
  target: ReportTarget;
}

/**
 * 문제 은행 오류 신고 창 — 문제지 보기 화면('오류 신고' 단추)과 문제 은행 문항 상세 창이 같이 쓴다.
 *
 * 번호는 숫자 판으로 고르고(`ReportNumberGrid`), 고른 문항의 원본 시험지 쪽을 옆(좁으면 아래)에 보여 준다(`ReportOriginalPage`,
 * 2026-11-22 원장 요청 — "번호 고르는 게 힘들다", "신고할 때 그 시험지(원본 사진)를 보여 주면 좋겠다").
 *
 * 저장(RPC)이 먼저이고 원장 웍스 알림은 그 뒤다 — 알림이 실패해도 신고는 남는다(목록에 '알림 안 감').
 * 열 때마다 새로 마운트된다(부르는 쪽 `key`) — 앞에 친 글이 남지 않는다.
 */
export default function ProblemReportDialog({ open, onClose, target }: ProblemReportDialogProps) {
  const [items, setItems] = useState<PaperItemRef[] | null>(target.kind === 'paper' ? null : []);
  const [stale, setStale] = useState(false); // 화면이 본 판과 지금 판이 다르다 — 고르면 다른 문항이 신고된다(1R)
  const [itemId, setItemId] = useState('');
  const [category, setCategory] = useState<ReportCategory | ''>('');
  const [note, setNote] = useState('');
  const [openCount, setOpenCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [retargetHint, setRetargetHint] = useState(''); // 되살린 신고의 원래 번호가 지금 문제지에 없을 때(58R)
  const { user } = useAuth();
  // 이 창의 요청 번호 — 응답만 잃고 다시 보내도 서버가 처음 신고를 돌려준다(sql/118). 창은 열 때마다 새로 마운트된다
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  /** 보내기 직전 바뀜을 잡을 때마다 올린다 — 원본 쪽 미리보기를 새로 읽게(코덱스 16R) */
  const [originRound, setOriginRound] = useState(0);
  // 손가락으로 확대한 채 열면 첫 칸 대신 창 자신에 초점(base-ui 는 그때 화면을 안 옮겨 읽던 자리가 그대로다, 20·23R), 아니면 첫 칸
  const popupRef = useRef<HTMLDivElement>(null);
  const initialFocus = () => (isPinchZoomed() ? popupRef.current : true);

  const paperId = target.kind === 'paper' ? target.paperId : null;
  const revision = target.kind === 'paper' ? target.revision : null;
  useEffect(() => {
    if (!paperId || !revision) return;
    let alive = true;
    fetchPaperItemRefs(paperId, revision)
      .then((read) => {
        if (!alive) return;
        setItems(read.items);
        setStale(read.stale);
      })
      .catch(() => { if (alive) { setItems([]); toast.error('문제지 문항을 불러오지 못했어요.'); } });
    return () => { alive = false; };
  }, [paperId, revision]);

  const picked = items?.find((i) => i.id === itemId) ?? null;
  const pickedNo = picked && items ? items.indexOf(picked) + 1 : 0;
  const fixed = target.kind !== 'paper'; // 문항이 미리 정해졌나(문제 은행 문항 · 저장 항목) — 아니면 번호를 고른다
  const { value: freshness, recheck, changedAt, unverified, markConflict, needsRead, currentSourceId, clickAck } = useReportFreshness(target);
  const itemStale = freshness === 'stale', problemGone = freshness === 'gone'; // 막는 두 경우(문제지 바뀜 · 문항 지워짐)
  const problemId = target.kind === 'paper' ? picked?.problem_id ?? null : target.problemId;
  // 원본을 보여 줄 문항이 정해졌나 — 문제지는 번호를 골라야 한다(원본이 지워진 항목이면 problemId 가 null 이라 그 사실을 알린다)
  const originChosen = fixed || picked !== null;
  useEffect(() => {
    if (!problemId) return;
    let alive = true;
    countOpenReports(problemId).then((n) => { if (alive) setOpenCount(n); });
    return () => { alive = false; };
  }, [problemId]);
  const shownCount = problemId ? openCount : 0;
  // 태그·출처 신고는 굳힐 값을 보여 주고 그 지문을 실어 보낸다 — 굳힐 값과 다르면 RPC 가 거절한다(sql/114, 코덱스 4·5R).
  // 문제지는 항목 기준이다(출처·번호가 문제지를 만들 때의 스냅샷 — 신고가 굳히는 값). 원본이 지워진 항목도 출처·번호는 읽는다
  const showsState = categoryShowsState(category);
  const stateSubject = target.kind === 'problem' ? { problemId: target.problemId }
    : target.kind === 'paperItem' ? { paperItemId: target.itemId }
      : picked ? { paperItemId: picked.id } : null;
  // 바뀜을 보여 주는 동안은 종류와 상관없이 지금 출처·번호를 읽어 머리 줄을 바꾼다(18R, 지문은 태그·출처 종류에만). 요청 열쇠에
  // 잡은 바뀜의 판(19R)과, 머리 줄만 읽는 요청은 따로인 'header'(24R)를 넣는다 — 늦은 바뀜에 새로 읽고, 출처 신고가 그 실패를 안 물려받게
  const baseMode = showsState ? category : target.kind === 'problem' && freshness === 'changed' ? 'header' : null;
  const stateMode = baseMode ? `${baseMode}|${changedAt}` : null;
  const stateView = useReportState(stateSubject, stateMode);
  const pickedSource = picked ? reportSourceInput(picked.snapshot.source) : null;
  const pickedOriginLabel = picked
    ? sourceLabelWithNumber(pickedSource ?? picked.snapshot.source, picked.snapshot.number)
    : '';
  const confirmedSource = stateView.state ? reportSourceInput(stateView.state.source) : null;
  const headerLabel = fixed && stateView.state && confirmedSource
    ? sourceLabelWithNumber(confirmedSource, stateView.state.number)
    : target.kind !== 'paper' ? target.label : '';
  const headerStale = target.kind === 'problem' && freshness === 'changed' && !(stateView.state && confirmedSource);

  // 태그·출처 신고만 지금 상태를 읽는 동안 기다린다(보여 준 값 = 실을 지문, 못 읽으면 지문 없이). 다른 종류는 안 기다린다(19R)
  const ready = category !== '' && !stale && !itemStale && !problemGone && freshness !== 'checking' && (fixed || picked !== null)
    && (category !== 'other' || note.trim() !== '') && !(showsState && stateView.loading);

  /** 결과를 모르는 채 남은 저장 — 다음 누름이 판 확인보다 먼저 그대로 다시 보낸다(같은 요청 번호라 서버가 처음 신고를 돌려준다, 38R) */
  const { pending, pendingLabel, remember, stage, unstage, settle: settlePending, confirmDiscard } = usePendingReport(onClose, { userId: user?.id ?? null, targetKey: reportTargetKey(target) });

  // 거절 뒤처리(처음 보내기·다시 보내기 공용, 44R) — 태그·출처·판이 바뀌었으면 다시 띄우고, 판을 실어 보냈다 판 충돌(40001)로 거절되면
  // 판을 제대로 읽기 전엔 다시 안 보낸다(24·31R). 자동 다시 읽기는 띄우기만 한다(확인한 판은 선생님이 누를 때, 43R)
  const afterRejection = (e: unknown, sentSeen: ProblemSeen | undefined) => {
    if (showsState) stateView.reload();
    if (target.kind === 'paper') return;
    if (sentSeen && e instanceof ReportSubmitError && e.code === REPORT_CONFLICT_CODE) markConflict();
    void recheck(false); // 저장 항목도 — 문제지 판이 바뀌었으면 '문제지가 바뀜' 을 고정해 보인다(51R)
  };

  const submit = async () => {
    if ((!ready && !pending) || busy) return;
    setBusy(true);
    let sentSeen: ProblemSeen | undefined; // 이번에 실어 보낸 판 — 거절되면 그 사실을 기억한다
    let sent: ReportInput | null = null; // 이번에 보낸 내용 — 결과를 모르는 채 끊기면 그대로 남긴다
    let sentBy: string | null = null;
    const sentLabel = target.kind === 'paper' ? `${pickedNo}번` : headerLabel; // 남은 저장에 보여 줄 글
    try {
      if (pending) { // '앞의 신고 다시 보내기' 는 그 내용만 — 거절되면 이 누름은 여기서 끝(지금 내용은 '신고하기' 로, 40R)
        const settled = await settlePending();
        if (settled.outcome === 'notSaved') {
          setRequestId(crypto.randomUUID());
          if (category === '') setCategory(pending.category); // 되살린 종류·내용을 빈 칸에만 되돌린다(56R)
          // 문제지 번호는 원래 항목이 지금 문제지에 있을 때만 다시 고른다 — 없으면 원래 번호를 보이며 새로 고르게 한다(57·58R)
          const sameItem = items?.some((i) => i.id === pending.paperItemId) ? pending.paperItemId : undefined;
          if (sameItem && !itemId) setItemId(sameItem);
          if (!note.trim()) setNote(pending.note);
          if (target.kind === 'paper' && !sameItem) setRetargetHint(pendingLabel);
          toast.warning('앞에서 보낸 신고는 저장되지 않았어요. 지금 내용으로 보내려면 신고하기를 눌러 주세요.');
          afterRejection(settled.error, pending.seen); // 판 충돌이면 처음 보내기와 똑같이(44R)
        }
        return;
      }
      if (!ready) return;
      // 누른 순간의 확인한 판과 계정(그려진 로그인 정보에서 동기로 — getSession 은 기다리는 사이 다른 탭 계정을 읽는다, 46·47·48R)
      const ackAtClick = clickAck();
      sentBy = user?.id ?? null;
      if (!sentBy) { toast.error('로그인이 풀렸어요. 다시 로그인한 뒤 신고해 주세요.'); return; }
      const checked = await recheck(true, ackAtClick);
      const { outcome } = checked;
      sentSeen = target.kind === 'problem' ? checked.seen : undefined;
      if (outcome === 'unverified') {
        toast.warning(checked.needsRead
          ? '바뀐 내용을 아직 읽지 못했어요. 지금 판을 읽어야 보낼 수 있어요 — 연결을 확인하고 다시 눌러 주세요.'
          : '그사이 바뀌었는지 확인하지 못했어요. 창의 안내를 보고 다시 누르면 그대로 신고돼요.');
        return;
      }
      if (outcome === 'moved') {
        toast.warning('신고 창을 연 사이 바뀐 것이 있어요. 창의 안내를 확인하고 다시 눌러 주세요.');
        // 태그·출처 칸(머리 줄)도 새로 읽는다 — 옛 값·옛 지문 그대로면 다시 눌렀을 때 RPC 가 또 거절한다(코덱스 15R)
        if (stateMode) stateView.reload();
        setOriginRound((n) => n + 1);
        return;
      }
      sent = {
        category, note: note.trim(),
        ...(target.kind === 'problem' ? { problemId: target.problemId }
          : target.kind === 'paperItem' ? { paperItemId: target.itemId, paperRevision: target.revision }
            : { paperItemId: itemId, paperRevision: target.revision }),
        ...(showsState && stateView.state ? { stateToken: stateView.state.token } : {}),
        // 선생님이 확인한 판 — RPC 가 스냅샷과 같은 SELECT 에서 다시 견준다(마지막 확인과 저장 사이 틈, sql/118)
        ...(sentSeen ? { seen: sentSeen } : {}),
        requestId,
        expectedUser: sentBy,
      };
      stage(sent, sentBy, sentLabel); // 보내기 전에 보관 — 응답 전에 탭을 닫아도 다시 열면 확정한다(54R)
      const id = await submitProblemReport(sent);
      unstage(sent, sentBy);
      await announceReport(id);
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '신고하지 못했어요.');
      if (sent && isUnknownOutcome(e)) remember(sent, sentBy, sentLabel); // 결과 모름 — 보낸 그대로 남겨 다음 누름이 먼저 확정(38R)
      else if (sent) { unstage(sent, sentBy); setRequestId(crypto.randomUUID()); } // RPC 거절 — 번호 하나는 내용 하나(56R)
      afterRejection(e, sentSeen);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !busy && confirmDiscard()) onClose(); }}>
      <DialogContent
        ref={popupRef} initialFocus={initialFocus}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-4xl" noPrint
      >
        <DialogTitle className="text-base">문제 오류 신고</DialogTitle>
        <DialogDescription className="text-sm text-gray-500">
          신고하면 원장님께 웍스로 바로 알려요. 고쳐지면 오류 신고 목록에서 확인할 수 있어요.
        </DialogDescription>
        {/* 넓으면 왼쪽 신고 칸 · 오른쪽 원본, 좁으면 번호 → 원본 → 종류·내용 차례로 쌓인다 */}
        <form
          onSubmit={(e) => { e.preventDefault(); void submit(); }}
          className="grid min-w-0 gap-3 sm:grid-cols-2 sm:grid-rows-[auto_1fr] sm:gap-x-6"
        >
          <div className="min-w-0 space-y-3 sm:col-start-1">
            {target.kind === 'paper' ? (
              <ReportItemPicker
                items={items} stale={stale} itemId={itemId} onChange={setItemId} busy={busy || pending !== null}
                picked={picked} pickedNo={pickedNo} pickedOriginLabel={pickedOriginLabel} retargetHint={retargetHint}
              />
            ) : (
              <>
                <p className="text-sm break-keep [overflow-wrap:anywhere] text-gray-700">
                  <VisibleText value={headerLabel} />
                  {/* 바뀜을 잡았는데 지금 출처·번호를 아직 못 읽었으면 머리 줄이 옛 값임을 밝힌다(신고는 막지 않는다, 22R) */}
                  {headerStale && (
                    <span className="ml-1 text-xs text-amber-700">
                      ({stateView.loading ? '바뀌기 전 출처·번호 — 지금 값을 읽는 중' : '바뀌기 전 출처·번호예요'})
                    </span>
                  )}
                </p>
                <ReportFreshnessNotices
                  target={target} freshness={freshness} unverified={unverified} needsRead={needsRead} currentSourceId={currentSourceId}
                />
              </>
            )}
            {shownCount > 0 && (
              <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
                이 문항은 이미 {shownCount}건 신고돼 있어요(접수 중). 다른 내용이면 그대로 신고해 주세요.
              </p>
            )}
          </div>

          <div className="min-w-0 sm:col-start-2 sm:row-span-2 sm:row-start-1">
            {originChosen ? (
              <>
                {/* 문제지 항목은 신고가 문제지에 담긴 스냅샷을 남기는데, 원본 쪽은 문항의 **지금** 출처에서 읽는다 — 원본이 옮겨졌으면 둘이 다르다(33R) */}
                {target.kind !== 'problem' && (
                  <p className="mb-1 text-[11px] text-gray-500">
                    문제 은행 원본의 지금 쪽이에요. 문제지에 담긴 출처·번호와 다르면 그 뒤 원본이 옮겨진 거예요(신고에는 문제지에 담긴 모습이 남아요).
                  </p>
                )}
                <ReportOriginalPage key={`${problemId ?? `gone:${target.kind === 'paperItem' ? target.itemId : itemId}`}:${originRound}:${changedAt}`} problemId={problemId} />
              </>
            ) : (
              <p className="rounded-md bg-gray-50 px-3 py-6 text-center text-xs text-gray-500">
                번호를 고르면 원본 시험지 쪽이 여기 보여요.
              </p>
            )}
          </div>

          <div className="min-w-0 space-y-3 sm:col-start-1">
            <div className="space-y-1 text-sm">
              <span className="text-gray-600">어떤 오류인가요?</span>
              {/* 브라우저 기본 고르기 — 휴대폰에서는 운영체제 고르기 창이 떠 손가락으로 확대한 화면에서도 글자가 안 잘린다(코덱스 19R).
                  터치 화면에서는 폭과 상관없이 글자 16px — 그보다 작으면 아이폰 사파리가 초점을 줄 때 화면을 확대한다(22·23R) */}
              <select
                value={category} aria-label="오류 종류" disabled={busy}
                onChange={(e) => { if (isReportCategory(e.target.value)) setCategory(e.target.value); }}
                className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm outline-none [@media(hover:none)]:text-base focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 disabled:opacity-50"
              >
                <option value="" disabled>종류 고르기</option>
                {REPORT_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
            {categoryShowsState(category) && stateSubject && <ReportCurrentState kind={category} view={stateView} />}
            <label className="block space-y-1 text-sm">
              <span className="text-gray-600">내용 {category === 'other' ? '(꼭 적어 주세요)' : '(있으면 좋아요)'}</span>
              <Textarea
                value={note} maxLength={REPORT_NOTE_MAX} disabled={busy} rows={3}
                onChange={(e) => setNote(e.target.value)}
                placeholder={reportNotePlaceholder(category)}
              />
            </label>
          </div>
          {pending && <PendingReportNotice input={pending} label={pendingLabel} />}
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => { if (confirmDiscard()) onClose(); }} disabled={busy}>취소</Button>
            <Button type="submit" disabled={busy || (!ready && !pending)}>
              {busy ? '신고하는 중…' : pending ? '앞의 신고 다시 보내기' : '신고하기'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
