'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';
import ProblemPaperView from '@/components/problem-paper/ProblemPaperView';
import ProblemAnswerKeyView from '@/components/problem-paper/ProblemAnswerKeyView';
import PaperBackCoverAdvice from '@/components/problem-paper/PaperBackCoverAdvice';
import PaperBrokenImagesNotice from '@/components/problem-paper/PaperBrokenImagesNotice';
import PaperIdentityNotice from '@/components/problem-paper/PaperIdentityNotice';
import PaperLookFontsPending from '@/components/problem-paper/PaperLookFontsPending';
import PaperCoverAlerts from '@/components/problem-paper/PaperCoverAlerts';
import PaperCoverDialog from '@/components/problem-paper/PaperCoverDialog';
import PaperRenumberNotice from '@/components/problem-paper/PaperRenumberNotice';
import PaperStaleNotice from '@/components/problem-paper/PaperStaleNotice';
import PaperOmrDriftNotice from '@/components/problem-paper/PaperOmrDriftNotice';
import { PaperPrintLayoutNotice } from '@/components/problem-paper/PaperPrintLayoutToggle';
import PaperViewToolbar, { type PaperViewMode } from '@/components/problem-paper/PaperViewToolbar';
import { useImagesReady } from '@/hooks/useImagesReady';
import { useLookFonts } from '@/hooks/useLookFonts';
import { useCoverFontsReady } from '@/hooks/useCoverFontsReady';
import { useCoverImages } from '@/hooks/useCoverImages';
import { usePaperCover } from '@/hooks/usePaperCover';
import { usePaperBodyPages } from '@/hooks/usePaperBodyPages';
import { usePaperLoad } from '@/hooks/usePaperLoad';
import { usePaperRevisionWatch } from '@/hooks/usePaperRevisionWatch';
import { useCheckedPrint } from '@/hooks/useCheckedPrint';
import { usePaperOmrGuard, type PaperPrintTicket } from '@/hooks/usePaperOmrGuard';
import { useSignedImageUrls } from '@/hooks/useSignedImageUrls';
import {
  imagePathsOf, renumberedImageItems, renumberedPrintConfirmMessage,
} from '@/lib/problem-paper/blocks';
import { adviseDropBackCover, coverWithoutBack } from '@/lib/problem-paper/booklet-advice';
import { coverTeacherName, coverYearOf } from '@/lib/problem-paper/cover-text';
import { lookOf } from '@/lib/problem-paper/paper-look';
import { paperPrintLabel } from '@/lib/problem-paper/print-label';
import { trimmableGroupCount } from '@/lib/problem-paper/trim-works';
import { usePaperPrintPrefs } from '@/hooks/usePaperPrintPrefs';

/** 표지를 못 읽은 채 Cmd/Ctrl+P 로 뽑으면 표지 자리에 찍히는 말 */
const COVER_FETCH_FAILED_NOTICE =
  '표지를 불러오지 못했어요. 화면 위쪽에서 \'다시 시도\' 를 누르거나 \'표지 없이 인쇄\' 를 고른 뒤 다시 인쇄해 주세요.';

/** 번호 어긋남 안내를 확인하기 전에는 중철로 그리지 않는다(아래 `bookletBlocked`) */
const BOOKLET_BLOCKED_REASON =
  '이미지 문항의 번호 어긋남 안내를 확인하면 중철 제본으로 바뀌어요. 그전에는 낱장으로 보여 줘요.';

/**
 * 저장된 문제지 보기·인쇄 (`/problems/papers/[id]`).
 *
 * 본문은 만들 때 굳힌 **스냅샷**이라 원본 문항을 고치거나 지워도 그대로 인쇄된다.
 */
export default function ProblemPaperViewPage() {
  const params = useParams<{ id: string }>();
  const paperId = params?.id ?? '';

  const { paper, items, loaded, creatorName, miniMock, recheckMiniMock, dropMiniMockRecheck } = usePaperLoad(paperId);
  /** 열어 둔 사이 다른 곳에서 고쳐졌는가 — 고쳐졌으면 옛 차례를 인쇄하지 않는다 */
  const revisionWatch = usePaperRevisionWatch(paperId, paper?.updated_at);
  const [mode, setMode] = useState<PaperViewMode>('paper');
  const prefs = usePaperPrintPrefs(loaded ? miniMock : undefined);   // 인쇄 방식·묻는 작품만·디자인 — 브라우저에 기억해 둔 값으로 시작
  const { printLayout, changePrintLayout, bookletDuplex, changeBookletDuplex, trimWorks, changeTrimWorks, design, changeDesign } = prefs;
  const { identityBlocked, skipIdentity } = prefs;   // 미니 모의고사인지 못 물었으면 인쇄를 잠근다(코덱스 r66)
  /** 판 + 디자인 — 쪽 수는 둘 다에 달렸다. 문서도 이 열쇠로 새로 마운트한다(아래 `key`) */
  const edition = `${mode}:${design}`;
  const [coverOpen, setCoverOpen] = useState(false);
  const coverState = usePaperCover(paperId);
  const { cover } = coverState;
  /** 표지를 못 읽었지만 표지 없이 가기로 했는가 */
  const [skipCover, setSkipCover] = useState(false);
  const coverUnknown = coverState.failed && !skipCover;
  /** 지금 판의 본문 쪽 수 — 중철에서 뒷표지만 빼면 딱 맞는지 가른다 */
  const { bodyPages, handleLayout } = usePaperBodyPages(edition);
  /** '그대로 두기' — 이 화면에서만 뒷표지 안내를 접는다(저장하지 않는다) */
  const [keepBackCover, setKeepBackCover] = useState(false);
  const adviseDrop = !keepBackCover && adviseDropBackCover({ printLayout, cover, coverUnknown, bodyPages });
  /**
   * 문항 본문을 인쇄하는 모드인가.
   *
   * ⚠️ 교사용도 **같은 본문**이라 이미지 문항과 원본 번호가 그대로 실린다 — 이미지 준비
   *    잠금·깨진 이미지 안내·번호 어긋남 확인이 문제지에만 걸리면, 교사용으로 뽑을 때
   *    그 모든 경고를 조용히 건너뛴다.
   */
  const printsProblems = mode === 'paper' || mode === 'teacher';

  // 이미지는 **페이지가 들고 있는다** — 아직 안 왔거나 실패했는지를 알아야 인쇄를 막는다.
  // 이미지로 출제한 문항은 그 이미지가 본문 전체라, 조용히 비워 인쇄하면
  // 문항이 통째로 빠진 시험지가 나간다(코덱스 리뷰 7R)
  // '묻는 작품만 인쇄' 로 뺀 구역의 그림은 받지 않는다 — 인쇄하지 않을 그림이 단추를 잠그면 안 된다
  const images = useSignedImageUrls(useMemo(() => imagePathsOf(items, { trimWorks }), [items, trimWorks]));   // 서명만으론 부족 ↓
  const ready = useImagesReady(useMemo(() => [...images.urls.values()], [images.urls]));
  const brokenCount = images.missing.length + ready.failed.length;
  const imagesBlocked = images.loading || ready.loading || brokenCount > 0;
  const renumbered = useMemo(() => renumberedImageItems(items), [items]);   // 이미지에 찍힌 원본 번호와 자리가 다른 문항
  // 묻지 않는 (가)(나) 구역을 뺄 수 있는 지문이 하나라도 있어야 체크박스를 낸다 — 옛 문제지(sql/68 전)는 없다
  const trimmable = useMemo(() => trimmableGroupCount(items) > 0, [items]);

  // 표지 그림(앞·뒤)은 **따로** 서명·확인한다 — 문항 이미지와 한 묶음으로 두면 답지 모드에서도
  // 화면에 없는 문항 그림 때문에 인쇄가 막히거나 엉뚱한 경고가 뜬다
  const coverImages = useCoverImages(cover);
  // 그림 표지가 아직 안 왔거나 깨졌으면 첫 장(끝 장)이 빈 종이로 나간다 — 인쇄를 막는다
  // 표지를 못 읽었는데 '표지 없이' 를 고르지 않았어도 막는다 — 있는 표지가 빠진 채 나간다(코덱스 1R)
  const coverBlocked = coverState.loading || coverUnknown || coverImages.pending || coverImages.broken;

  /**
   * 번호 어긋남을 **사람이 확인했는가.**
   *
   * ⚠️ 확인 전에는 안내가 **인쇄물에도 찍힌다**(코덱스 리뷰 3R). 확인창만 두면 `Cmd/Ctrl+P` 와 브라우저 메뉴 인쇄가
   *    그것을 건너뛰는데 화면 안내는 `data-no-print` 라 **인쇄물에 아무 표시가 없다** — 조용히 나가는 바로 그 경로다.
   *    인쇄 자체를 막지는 않는다(급할 때 뽑아 손으로 고치는 길까지 막힌다, 사용자 결정).
   */
  const [renumberAcked, setRenumberAcked] = useState(false);
  /**
   * 중철은 번호 어긋남 안내를 **확인한 뒤에만** 켠다.
   * ⚠️ 그 안내는 확인 전에는 일부러 인쇄물에 찍힌다(바로 위 주석). 낱장에서는 앞에 한 장이 붙을 뿐이지만 중철에서는
   *    그 한 장 때문에 **모든 면이 한 면씩 밀려 책자 전체가 어긋난다.**
   *    확인창을 지나면 같은 커밋에서 중철로 바뀌고, 아래 효과가 그 뒤에 인쇄한다.
   */
  const bookletBlocked = printsProblems && renumbered.length > 0 && !renumberAcked;
  const booklet = printLayout === 'booklet' && !bookletBlocked;
  /** 확인창을 통과해 이을 인쇄 요청(차례 번호 + 허락한 확인의 표) — 안내를 뺀 **뒤에** 인쇄한다. 확인 여부와 따로 든다(21·56R) */
  const [printAfterAck, setPrintAfterAck] = useState<{ n: number; ticket?: PaperPrintTicket }>({ n: 0 });

  // 디자인 표지는 글꼴 조각을 받기 전에 인쇄하면 표지만 대체 글꼴로 찍힌다 — 그동안 단추를 잠근다(fail-open)
  const coverYear = coverYearOf(paper?.created_at);
  const teacher = coverTeacherName(cover, creatorName);
  const coverFontsReady = useCoverFontsReady(cover, { paperTitle: paper?.title ?? '', year: coverYear, teacher });

  // OMR 카드도 인쇄 직전에 판과 함께 다시 본다 — 칸 수가 바뀌었거나 정답표 반영 대기면 멈춘다(코덱스 5·6·23·25R)
  const omrCard = paper?.settings.omr ? paper.settings.omrCard : undefined;
  const omr = usePaperOmrGuard(omrCard, printsProblems, revisionWatch.check, paper?.id, paper?.settings.omr === true, revisionWatch.staleNow, mode, paper?.updated_at, revisionWatch.noteRevision);
  const { stopsNow: omrStopsNow, printSoon: omrPrintSoon, printTicket: omrPrintTicket } = omr;
  /** 문서를 그리는 조건(아래 return 과 같다, 스타일시트 빼고 — 신원 잠금 포함, 코덱스 r69) — 그린 **뒤에만** 글꼴 조각을 기다린다(2R) */
  const documentShown = loaded && !!paper && !coverState.loading && !coverImages.pending && !revisionWatch.stale && !omr.blocked && !identityBlocked;
  // 수능형·내신형 글꼴은 고른 때만 받는다 — 시트 전엔 문서를 안 그리고, 그린 판의 조각까지 기다린다(작품 잘라 찍기도 글자가 바뀐다)
  const lookFonts = useLookFonts(lookOf(design), documentShown ? `${edition}|${trimWorks}` : null);
  const fontsReady = lookFonts.ready && coverFontsReady;
  /** 인쇄를 막는 것들 — 그림·표지·글꼴 준비, 다른 곳에서 고쳐짐, OMR 카드가 바뀜·수정이 얼어붙음 */
  const printBlocked = (printsProblems && imagesBlocked) || coverBlocked || !fontsReady || revisionWatch.stale || omr.blocked || identityBlocked;
  const printBlockedRef = useRef(printBlocked);
  useLayoutEffect(() => { printBlockedRef.current = printBlocked; });   // 커밋과 함께 — 타이머가 효과 전 옛 값을 못 읽게(50R)
  const printedAckRef = useRef(0);
  useEffect(() => {
    if (!renumberAcked || printAfterAck.n === printedAckRef.current) return;
    printedAckRef.current = printAfterAck.n;
    // 효과 밖(다음 작업)에서 다시 보고 인쇄(코덱스 42R) — 그림·표지·글꼴 준비도 그때의 값으로(49R), 허락한 확인의 표로(56R)
    omrPrintSoon(() => printBlockedRef.current, printAfterAck.ticket);
  }, [printAfterAck, renumberAcked, omrPrintSoon]);
  /** 판을 확인하는 중 — 단추를 잠근다(두 번 눌러 겹쳐 돌지 않게) */
  const checked = useCheckedPrint(omr.check, { printBlocked, printsProblems, renumberAcked, renumbered }, `${paperId}:${paper?.updated_at ?? ''}`);

  /**
   * 인쇄 — 직전에 판을 확인하고(`useCheckedPrint`, 9R), 번호가 어긋난 이미지 문항이 있으면 **한 번 묻는다**(확인하면 안내를 빼고
   * 위 효과가 잇는다). 잠금은 기다린 뒤의 **지금 값**으로, 확인창 뒤 카드·판을 **다시** 본다(12R). 그 확인 중 '확인했어요' 를
   * 눌러도 인쇄 요청은 남는다(`printAfterAck` — 21R).
   */
  const handlePrint = () => checked.run((now) => {
    if (now.printBlocked || omrStopsNow()) return;
    const ask = now.printsProblems && !now.renumberAcked ? renumberedPrintConfirmMessage(now.renumbered) : null;
    if (!ask) { window.print(); return; }
    if (!window.confirm(ask)) return;
    void checked.run((after) => {
      if (after.printBlocked || omrStopsNow()) return;
      setRenumberAcked(true);
      const ticket = omrPrintTicket();   // 이 확인의 표 — 효과 전에 새 확인이 시작되면 인쇄하지 않는다(코덱스 56R)
      setPrintAfterAck((p) => ({ n: p.n + 1, ticket }));
    });
  });

  const printLabel = paperPrintLabel({
    coverLoading: coverState.loading, coverNeedsCheck: coverUnknown || coverImages.broken, coverImagePending: coverImages.pending,
    imagesPending: printsProblems && (images.loading || ready.loading), fontsPending: !fontsReady, booklet,
  });

  // ⚠️ 표지(그림 표지는 그림까지, 앞·뒤 모두)를 다 받을 때까지 문서를 그리지 않는다 — 단추만 잠그면 그 짧은
  //    틈에 Cmd/Ctrl+P 로 뽑은 인쇄물에서 표지가 빠지거나 '불러오는 중' 이 표지로 나가고, 중철 면
  //    배정까지 한 쪽씩 밀린다(코덱스 2R·3R). 못 받았으면(깨짐) 인쇄되는 안내로 그린다
  if (!loaded || coverState.loading || coverImages.pending) {
    return (
      <div className="flex justify-center py-16">
        <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary" />
      </div>
    );
  }

  if (!paper) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-sm text-gray-500">
          문제지를 찾지 못했어요.{' '}
          <Link href="/problems/papers" className="text-primary underline underline-offset-2">
            목록으로
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <PaperViewToolbar
        paper={paper}
        itemCount={items.length}
        mode={mode}
        onModeChange={setMode}
        printLayout={printLayout}
        onPrintLayoutChange={changePrintLayout}
        cover={cover}
        onCoverClick={() => setCoverOpen(true)}
        printLabel={printLabel}
        printDisabled={printBlocked || checked.checking}
        onPrint={() => { void handlePrint(); }}
        trimWorks={trimmable ? { checked: trimWorks, onChange: changeTrimWorks } : undefined}
        design={{ value: design, onChange: changeDesign }}
        onGradeSynced={() => { void revisionWatch.check(); }}
        omrLive={omr.live} editStatus={omr.holdLink}
        revision={revisionWatch}
      />

      {printLayout === 'booklet' && (
        <PaperPrintLayoutNotice
          blockedReason={bookletBlocked ? BOOKLET_BLOCKED_REASON : undefined}
          duplex={bookletDuplex} onDuplexChange={changeBookletDuplex}
        />
      )}

      {adviseDrop && lookFonts.ready && cover && (
        <PaperBackCoverAdvice
          backIsImage={cover.backKind === 'image'}
          busy={coverState.saving}
          onDrop={() => { void coverState.save(coverWithoutBack(cover)); }}
          onKeep={() => setKeepBackCover(true)}
        />
      )}

      <PaperCoverAlerts
        fetchFailed={coverUnknown}
        imageBroken={coverImages.broken}
        onRetryFetch={coverState.reload}
        onSkipCover={() => setSkipCover(true)}
        onRetryImage={coverImages.reload}
      />

      {printsProblems && brokenCount > 0 && <PaperBrokenImagesNotice count={brokenCount} onRetry={images.reload} />}
      {identityBlocked && <PaperIdentityNotice onRetry={recheckMiniMock} onSkip={() => { dropMiniMockRecheck(); skipIdentity(); }} />}

      {printsProblems && renumbered.length > 0 && (
        <PaperRenumberNotice renumbered={renumbered} acked={renumberAcked} onAck={() => setRenumberAcked(true)} />
      )}

      {/* 다른 곳에서 고쳐졌으면 인쇄를 잠그고, Cmd/Ctrl+P 로 뽑아도 이 안내가 함께 찍힌다(sql/103 고치기, 코덱스 4R) */}
      {revisionWatch.stale && <PaperStaleNotice />}
      {/* OMR 카드가 바뀌었거나 반영 대기(확인 중 포함)면 문제지·교사용 대신 이 안내가 인쇄된다(Cmd/Ctrl+P 포함, 코덱스 6·23·26R) */}
      {omr.blocked && !revisionWatch.stale && <PaperOmrDriftNotice drift={omr.live.drift} hold={omr.hold} checking={omr.checking} cardChecking={omr.cardChecking} toolbarOnly={omr.toolbarOnly} cardName={omrCard?.name ?? ''} />}

      {/* 문제지와 교사용은 같은 컴포넌트다 — `key` 로 판·디자인마다 따로 마운트해 A4Document 가 새로 재고 쪽 수를
          반드시 알리게 한다(같은 인스턴스면 쪽 배정이 우연히 같을 때 알림이 안 와 뒷표지 안내가 빠진다) */}
      {/* 다른 곳에서 고쳐졌으면 문서 대신 위 안내만 — 중철 면 앞에 안내가 끼면 면 짝이 밀린다(코덱스 9R) */}
      {documentShown && !lookFonts.sheetsReady && <PaperLookFontsPending />}
      {printsProblems && lookFonts.sheetsReady && !revisionWatch.stale && !omr.blocked && !identityBlocked && (
        <ProblemPaperView
          key={lookFonts.fallback ? `${edition}|fallback` : edition}
          paper={paper} items={items} imageUrls={images.urls} design={design} fontFallback={lookFonts.fallback}
          showAnswers={mode === 'teacher'} trimWorks={trimWorks}
          booklet={booklet} bookletDuplex={bookletDuplex}
          cover={cover} coverImages={coverImages} coverTeacher={teacher}
          coverNotice={coverUnknown ? COVER_FETCH_FAILED_NOTICE : undefined}
          onLayout={handleLayout}
        />
      )}
      {mode === 'key' && lookFonts.sheetsReady && !revisionWatch.stale && !identityBlocked && (
        <ProblemAnswerKeyView
          key={lookFonts.fallback ? `${edition}|fallback` : edition}
          paper={paper} items={items} design={design} fontFallback={lookFonts.fallback}
          booklet={booklet} bookletDuplex={bookletDuplex}
          cover={cover} coverImages={coverImages} coverTeacher={teacher}
          coverNotice={coverUnknown ? COVER_FETCH_FAILED_NOTICE : undefined}
          onLayout={handleLayout}
        />
      )}
      {/* 화면 전용 빈자리 — 끝까지 내려도 마지막 쪽 아래 귀퉁이가 떠 있는 오류 신고 단추에 안 가려지게(코덱스 3R). 문서 밖이라 쪽 배치와 무관 */}
      <div aria-hidden="true" data-no-print className="h-24" />

      <PaperCoverDialog
        open={coverOpen}
        paperTitle={paper.title}
        cover={cover}
        coverImageUrl={coverImages.frontUrl}
        backImageUrl={coverImages.backUrl}
        year={coverYear}
        creatorName={creatorName}
        busy={coverState.saving}
        onClose={() => setCoverOpen(false)}
        onSave={coverState.save}
        onRemove={coverState.remove}
      />
    </div>
  );
}
