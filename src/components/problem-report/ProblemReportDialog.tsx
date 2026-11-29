'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { sourceLabelWithNumber } from '@/lib/problem-bank/source-label';
import { useReportFreshness } from '@/hooks/useReportFreshness';
import { useReportState } from '@/hooks/useReportState';
import { categoryShowsState, reportSourceInput } from '@/lib/problem-report/display';
import { notifyProblemReport } from '@/lib/problem-report/notify-client';
import {
  countOpenReports, fetchPaperItemRefs, submitProblemReport, type PaperItemRef,
} from '@/lib/problem-report/queries';
import {
  REPORT_CATEGORIES, REPORT_NOTE_MAX, isReportCategory, reportExcerpt, reportNotePlaceholder, type ReportCategory,
} from '@/lib/problem-report/types';
import ReportCurrentState from './ReportCurrentState';
import ReportNumberGrid from './ReportNumberGrid';
import ReportOriginalPage from './ReportOriginalPage';
import { VisibleText } from './ReportValueParts';
import { isPinchZoomed } from '@/hooks/useVisualViewportAnchor';
import type { ProblemSeen, ReportTarget } from '@/lib/problem-report/report-target';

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
  // 화면이 보고 있는 판과 지금 판이 다르다 — 그대로 고르면 화면의 번호와 다른 문항이 신고된다(코덱스 1R)
  const [stale, setStale] = useState(false);
  const [itemId, setItemId] = useState('');
  const [category, setCategory] = useState<ReportCategory | ''>('');
  const [note, setNote] = useState('');
  const [openCount, setOpenCount] = useState(0);
  const [busy, setBusy] = useState(false);
  /** 보내기 직전 바뀜을 잡을 때마다 올린다 — 원본 쪽 미리보기를 새로 읽게(코덱스 16R) */
  const [originRound, setOriginRound] = useState(0);
  // 손가락으로 확대한 채 열면 첫 칸 대신 창 자신에 초점 — base-ui 가 창에 줄 때는 화면을 옮기지 않아(preventScroll)
  // 읽던 자리가 그대로다(코덱스 20·23R). 확대하지 않았으면 보통대로 첫 칸에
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
  // 문항이 미리 정해진 대상인가 — 문제 은행 문항 · 저장된 문제지 항목(고치기 화면). 아니면 문제지에서 번호를 고른다
  const fixed = target.kind !== 'paper';
  // 열 때 판 견주기 — 저장 항목의 문제지가 그사이 고쳐졌으면 막고(RPC 가 반드시 거절한다), 문항이 고쳐졌으면 알린다
  const { value: freshness, recheck, changedAt, unverified, markConflict } = useReportFreshness(target);
  const itemStale = freshness === 'stale';
  const problemGone = freshness === 'gone';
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
  // 바뀜을 보여 주는 동안은 종류와 상관없이 지금 출처·번호를 읽어 머리 줄을 바꾼다 — 신고는 지금 값을 굳힌다(코덱스 18R).
  // 지문(stateToken)은 여전히 태그·출처 종류에만 싣는다
  // 요청 열쇠에 잡은 바뀜의 판(`changedAt`)도 넣는다 — 열 때 확인이 늦게 바뀜을 잡으면 태그·출처를 새로 읽어 안내와 값이 함께 온다(19R)
  // 머리 줄만 새로 읽는 요청은 열쇠를 따로('header') — 출처 신고를 고르면 그 실패를 물려받지 않고 새로 읽는다(24R)
  const baseMode = showsState ? category : target.kind === 'problem' && freshness === 'changed' ? 'header' : null;
  const stateMode = baseMode ? `${baseMode}|${changedAt}` : null;
  const stateView = useReportState(stateSubject, stateMode);
  // 문제지에서 고른 항목의 원본 출처 — 스냅샷 출처를 신고 지문과 같은 정규화로 읽는다
  const pickedSource = picked ? reportSourceInput(picked.snapshot.source) : null;
  const pickedOriginLabel = picked
    ? sourceLabelWithNumber(pickedSource ?? picked.snapshot.source, picked.snapshot.number)
    : '';
  // 머리 줄도 확인한 상태를 따른다 — 다시 읽어 번호가 바뀌었는데 머리만 옛 번호면 그 번호로 믿고 신고한다(코덱스 10R)
  const confirmedSource = stateView.state ? reportSourceInput(stateView.state.source) : null;
  const headerLabel = fixed && stateView.state && confirmedSource
    ? sourceLabelWithNumber(confirmedSource, stateView.state.number)
    : target.kind !== 'paper' ? target.label : '';
  const headerStale = target.kind === 'problem' && freshness === 'changed' && !(stateView.state && confirmedSource);

  // 태그·출처 신고는 지금 상태를 읽는 동안 기다린다 — 보여 준 값과 실어 보낼 지문이 짝이어야 한다(못 읽었으면 지문 없이 보낸다).
  // 다른 종류는 머리 줄 새로 읽기를 기다리지 않는다 — 그 조회가 멈춰도 신고는 막지 않는다(19R)
  const ready = category !== '' && !stale && !itemStale && !problemGone && freshness !== 'checking' && (fixed || picked !== null)
    && (category !== 'other' || note.trim() !== '') && !(showsState && stateView.loading);

  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    /** 이번에 실어 보낸 판 — 거절되면 그 사실을 기억한다 */
    let sentSeen: ProblemSeen | undefined;
    try {
      // 창을 연 사이 바뀐 것이 있으면 보내지 않고 안내를 보게 한다(쓰던 글은 그대로 — 확인하고 다시 누르면 보낸다)
      const checked = await recheck();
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
      const id = await submitProblemReport({
        category, note: note.trim(),
        ...(target.kind === 'problem' ? { problemId: target.problemId }
          : target.kind === 'paperItem' ? { paperItemId: target.itemId, paperRevision: target.revision }
            : { paperItemId: itemId, paperRevision: target.revision }),
        ...(showsState && stateView.state ? { stateToken: stateView.state.token } : {}),
        // 선생님이 확인한 판 — RPC 가 스냅샷과 같은 SELECT 에서 다시 견준다(마지막 확인과 저장 사이 틈, sql/118)
        ...(sentSeen ? { seen: sentSeen } : {}),
      });
      const notified = await notifyProblemReport(id);
      if (notified === 'reached') toast.success('신고했어요. 원장님께 알렸어요.');
      else toast.warning('신고는 저장됐어요. 원장님께 알림은 못 보냈어요(오류 신고 목록에 남아 있어요).');
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '신고하지 못했어요.');
      // 그사이 태그·출처가 바뀌어 거절됐으면 바뀐 값을 다시 띄운다(쓰던 글은 그대로 — 확인하고 다시 누르면 된다)
      if (showsState) stateView.reload();
      // 판이 달라 거절됐으면 바뀐 것을 창에 띄운다 — 확인하고 다시 누르면 새 판으로 보낸다(sql/118).
      // 판을 실어 보냈다 거절되면 판을 제대로 읽기 전엔 판 없이 다시 보내지 않는다(24R)
      if (target.kind === 'problem') {
        if (sentSeen) markConflict();
        void recheck();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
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
              <div className="space-y-1 text-sm">
                <span className="text-gray-600">몇 번 문항인가요?</span>
                {items === null ? (
                  <p className="text-gray-400">문항을 불러오는 중…</p>
                ) : stale ? (
                  <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    이 문제지가 다른 곳에서 바뀌었어요. 화면을 새로 고친 뒤 다시 신고해 주세요 — 번호가 달라졌을 수 있어요.
                  </p>
                ) : items.length === 0 ? (
                  <p className="text-gray-400">이 문제지에 문항이 없어요.</p>
                ) : (
                  <ReportNumberGrid items={items} value={itemId} onChange={setItemId} disabled={busy} />
                )}
                {/* 고른 문항을 글로 확인 — 종이의 번호와 맞는지 발문 앞부분으로 본다 */}
                <div aria-live="polite" className="text-xs break-keep [overflow-wrap:anywhere] text-gray-500">
                  {picked && (
                    <>
                      <p className="font-semibold text-gray-700">
                        {/* 발문 앞부분은 그대로(드러내면 옛한글·이모지 조합이 깨진다), 방향 제어는 <bdi> 안에 가둔다 */}
                        {pickedNo}번{reportExcerpt(picked.snapshot) ? <> · <bdi>{reportExcerpt(picked.snapshot)}</bdi></> : null}
                      </p>
                      {/* 출처 줄도 드러내 그린다 — 방향 제어 글자가 남으면 뒤의 번호가 뒤집혀 보인다(Stop 게이트) */}
                      <p>원본: <VisibleText value={pickedOriginLabel} /></p>
                    </>
                  )}
                </div>
              </div>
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
                {/* 판 견주기는 창을 연 뒤에 끝난다 — 안내 구역을 늘 붙여 두어 초점을 옮기지 않고 읽히게(코덱스 6R) */}
                <div aria-live="polite" className="space-y-2">
                  {itemStale && (
                    <p role="alert" className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      이 문제지가 다른 곳에서 바뀌었어요. 화면을 새로 고친 뒤 다시 신고해 주세요.
                    </p>
                  )}
                  {problemGone && (
                    <p role="alert" className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      화면을 띄운 뒤 이 문항이 지워졌어요(다시 올라왔을 수 있어요). 화면을 새로 고친 뒤 다시 찾아 신고해 주세요.
                    </p>
                  )}
                  {/* 못 읽었거나 기한을 넘겼으면 막지 않되 말없이 넘어가지 않는다(Stop 게이트) */}
                  {(freshness === 'unknown' || unverified) && (
                    <p className="rounded-md bg-gray-50 px-3 py-2 text-xs text-gray-600">
                      {target.kind === 'paperItem'
                        ? '이 문제지가 그사이 바뀌었는지 확인하지 못했어요. 신고에는 문제지에 담긴 모습이 남고, 다른 곳에서 바뀌었으면 신고가 거절돼요.'
                        : '그사이 문항이 바뀌었는지 확인하지 못했어요. 신고에는 지금 내용이 남아요 — 원본 쪽과 함께 한 번 확인해 주세요.'}
                    </p>
                  )}
                  {freshness === 'changed' && (
                    <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      화면을 띄운 뒤 이 문항(출처·지문 포함)이 고쳐졌어요. 신고에는 지금 내용이 남아요 — 오류가 아직 있는지 확인해 주세요.
                      {target.kind === 'problem' && (
                        <>
                          {' '}
                          {/* 새 탭 — 이 창을 닫지 않아 쓰던 글이 남는다(25R) */}
                          <a
                            href={`/problems/edit/${target.problemId}`} target="_blank" rel="noopener noreferrer"
                            className="font-semibold underline underline-offset-2"
                          >
                            지금 문항 보기(새 탭)
                          </a>
                        </>
                      )}
                    </p>
                  )}
                </div>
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
              <ReportOriginalPage key={`${problemId ?? `gone:${target.kind === 'paperItem' ? target.itemId : itemId}`}:${originRound}:${changedAt}`} problemId={problemId} />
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
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>취소</Button>
            <Button type="submit" disabled={busy || !ready}>{busy ? '신고하는 중…' : '신고하기'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
