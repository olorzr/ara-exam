'use client';

import { useCallback, useMemo, useState } from 'react';
import { A4Document, CompactPageHeader } from '@/components/print';
import ExamPrintHeader from '@/components/exam/ExamPrintHeader';
import type { A4LayoutInfo, LayoutHandler } from '@/hooks/useA4Pagination';
import { LookSheetsOn } from '@/hooks/useLookFonts';
import { PAPER_SPLIT_ADAPTER, usePaperSplit } from '@/hooks/usePaperSplit';
import type { BookletDuplex } from '@/lib/print/booklet';
import type { BreakBefore } from '@/lib/print/paginate';
import { buildPaperBlocks } from '@/lib/problem-paper/blocks';
import type { PaperCover } from '@/lib/problem-paper/cover';
import { OMR_SHEET_QUESTIONS } from '@/lib/omr-sheet';
import { coverYearOf } from '@/lib/problem-paper/cover-text';
import { lookCompositionOf } from '@/lib/problem-paper/look-composition';
import { lookContentPages } from '@/lib/problem-paper/look-text';
import { isLookFallbackFace, lookClassName, lookOf, type PaperDesign } from '@/lib/problem-paper/paper-look';
import { shrunkLabelsOf } from '@/lib/problem-paper/shrunk-blocks';
import { buildOmrAnswerKey, omrSheetCountOf } from '@/lib/problem-paper/omr-payload';
import { LEGACY_OMR_CARD_NAME } from '@/lib/problem-paper/omr-card-advice';
import type { PaperItemSnapshot, ProblemPaper } from '@/types/problem-bank';
import { lookPageSlots } from './look/look-slots';
import LookNotice from './look/LookNotice';
import { renderCoverSlots, type CoverSlotImages } from './PaperCoverPage';
import { renderPaperBlocks } from './PaperPrintBlocks';
import PaperShrunkNotice from './PaperShrunkNotice';
import PaperPreviewScroll from './PaperPreviewScroll';

interface ProblemPaperViewProps {
  paper: ProblemPaper;
  items: PaperItemSnapshot[];
  /**
   * 경로 → 서명 URL.
   *
   * 훅을 여기서 부르지 않고 **페이지가 들고 내려 준다** — 이미지가 아직 안 왔거나
   * 실패했는지를 페이지가 알아야 인쇄를 막을 수 있기 때문이다(코덱스 리뷰 7R).
   */
  imageUrls: Map<string, string>;
  /**
   * 교사용인가 — 정답 선지에 표시가 붙고 문항 밑에 답·해설이 온다.
   *
   * 문제지와 **같은 컴포넌트**다. 두 벌로 두면 문항 모양이 언젠가 한쪽만 고쳐져
   * 선생님이 든 종이와 학생이 든 종이가 달라진다(학교 프린트 문답과 같은 규약).
   */
  showAnswers?: boolean;
  /** 중철 제본(A3 가로 양면)으로 그린다 */
  booklet?: boolean;
  /** 중철 인쇄 창의 양면 넘김 방향 — 긴 쪽이면 뒷면을 돌려 찍는다 */
  bookletDuplex?: BookletDuplex;
  /**
   * (가)(나) 복합 지문에서 담은 문항이 묻지 않는 작품의 구역을 빼고 그린다(trim-works.ts).
   * 확실하지 않은 지문은 그대로 전체를 그린다.
   */
  trimWorks?: boolean;
  /** 표지 (없으면 null) */
  cover?: PaperCover | null;
  /** 표지 그림(앞·뒤)의 서명 URL 과 깨짐 — 깨졌으면 그 자리에 인쇄되는 안내를 그린다 */
  coverImages?: CoverSlotImages;
  /** 디자인 표지의 선생님 이름 */
  coverTeacher?: string;
  /** 표지를 읽지 못했을 때 표지 자리에 찍을 안내 (있으면 표지 대신 이것) */
  coverNotice?: string;
  /** 배치가 끝나면 본문 쪽 수(표지 제외)를 알린다 — 중철 뒷표지 안내가 쓴다. 참조가 안정적이어야 한다 */
  onLayout?: LayoutHandler;
  /**
   * 보기 화면에서 고른 시험지 디자인. 안 주거나 `classic` 이면 **예전 그대로**다(머리·블록·바닥 마크업이 글자 그대로).
   * `exam`·`school` 이면 그 디자인의 머리글·바닥글·문항 모양으로 그리고, 학생용은 맨 앞에 안내 블록이 하나 붙는다.
   */
  design?: PaperDesign;
  /**
   * 디자인 글꼴을 시간 상한 안에 못 받아 대체 글꼴(웹 글꼴 없는 기기 글꼴)로 그리는가(`useLookFonts` 의 `fallback`).
   * 그때는 옛한글 글꼴만 기다려 쪼갠다(`isLookFallbackFace`). 부르는 쪽은 이 값이 바뀌면 문서를 다시 마운트한다 — 쪼갠 자리는 되돌릴 수 없다.
   * 디자인을 고르지 않았으면 보지 않는다
   */
  fontFallback?: boolean;
}

/** 값이 같은 번호 목록인가 — 같으면 상태를 안 바꾼다 */
function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/**
 * 기출 문제지 인쇄 뷰.
 *
 * 인쇄 엔진(`A4Document`)은 그대로 쓴다 — 블록 배열만 만들어 넘기면 된다.
 * 지문은 문단 단위 블록이라 단·쪽을 넘어 흘러가고, 긴 문단과 문항은 남은 자리에 맞춰 쪼개져 다음 단으로
 * 이어진다(`usePaperSplit`).
 */
export default function ProblemPaperView({
  paper, items, imageUrls, showAnswers = false, booklet = false, bookletDuplex, trimWorks = false, cover = null,
  coverImages, coverTeacher, coverNotice, onLayout, design, fontFallback = false,
}: ProblemPaperViewProps) {
  const look = lookOf(design);
  // 새 디자인의 학생용은 안내(유의 사항·문항 구성)가 **첫 블록**이다 — 쪽 머리는 전체 폭이라 2단에서 오른쪽 단 위에도 걸린다.
  // 쪼개기 훅의 목록 밖에 둔다(`blockOffset`) — 면 수가 채워질 때 목록이 바뀌면 쪼갠 것이 풀린다(책 목차와 같은 수법)
  const noticeCount = look && !showAnswers ? 1 : 0;
  // OMR 문제지만 답안지 안내를 붙인다 — 학생 종이에만(교사용은 채점하는 종이라 칸 안내가 필요 없다).
  // 장 수는 성적 시스템과 같은 규칙(버블로 채점하는 마지막 번호)으로, 고른 카드(sql/122)의 칸 수로 잰다.
  // 카드가 없는 옛 문제지는 90A — 그 인쇄물은 글자 그대로다
  const omrCard = paper.settings.omrCard;
  const perSheet = omrCard?.perSheet ?? OMR_SHEET_QUESTIONS;
  const omrSheets = useMemo(
    () => (paper.settings.omr && !showAnswers ? omrSheetCountOf(buildOmrAnswerKey(items), perSheet) : 0),
    [items, paper.settings.omr, showAnswers, perSheet],
  );
  // 쪼개기는 블록 목록에 건다 — 그리기는 그 뒤 일이고 그림이 높이를 바꾸면 처음부터 다시 쪼갠다(`resetKey`)
  const paperBlocks = useMemo(
    () => buildPaperBlocks(items, showAnswers, { trimWorks, look, columns: paper.settings.columns }),
    [items, showAnswers, trimWorks, look, paper.settings.columns],
  );
  const split = usePaperSplit(paperBlocks, PAPER_SPLIT_ADAPTER, {
    resetKey: imageUrls, blockOffset: noticeCount, fontFilter: look && fontFallback ? isLookFallbackFace : undefined,
  });
  // 줄여 찍히는 블록 — 엔진이 배치를 알릴 때 받는다. 같은 값이면 상태를 안 바꾼다(측정 패스와 얽혀 렌더가 돌지 않게)
  const [shrunk, setShrunk] = useState<readonly number[]>([]);
  // 내신형 안내의 '문제지 P면에' — 내용이 있는 쪽 수(중철의 채움 빈 쪽은 안 센다). 재기 전에는 null
  const [contentPages, setContentPages] = useState<number | null>(null);
  const needsPageCount = look === 'school' && noticeCount > 0;
  const handleLayout = useCallback((info: A4LayoutInfo) => {
    onLayout?.(info);
    // 엔진의 블록 번호에서 안내 몫을 빼 쪼갠 목록의 번호로 — 안내 블록 자신은 이름이 없어 버린다
    const next = (info.shrunkBlocks ?? []).map((index) => index - noticeCount).filter((index) => index >= 0);
    setShrunk((prev) => (sameNumbers(prev, next) ? prev : next));
    if (needsPageCount) setContentPages(lookContentPages(info.blockPages));
  }, [onLayout, noticeCount, needsPageCount]);
  // 블록 번호는 쪼갠 뒤 목록의 차례다(renderPaperBlocks 가 1:1 로 그린다)
  const shrunkLabels = useMemo(() => shrunkLabelsOf(split.blocks, shrunk), [split.blocks, shrunk]);
  const paperNodes = useMemo(
    () => renderPaperBlocks({
      blocks: split.blocks,
      settings: paper.settings,
      imageUrls,
      showAnswers,
      omrSheetCount: omrSheets,
      // 카드가 없으면 넘기지 않는다 — 옛 문제지는 예전처럼 90문항마다 구분 줄(장 수로 자르지 않는다, 코덱스 2R)
      omrPerSheet: omrCard?.perSheet,
      look,
    }),
    [split.blocks, paper.settings, imageUrls, showAnswers, omrSheets, omrCard?.perSheet, look],
  );

  const year = coverYearOf(paper.created_at);
  const coverSlots = renderCoverSlots({
    cover, paperTitle: paper.title, suffix: showAnswers ? ' - 교사용' : '',
    images: coverImages, notice: coverNotice, year, teacher: coverTeacher,
  });
  const composition = useMemo(() => lookCompositionOf(items), [items]);
  // 새 디자인의 머리글·바닥글 — 판 이름은 머리의 상자·칸이 맡으므로 제목에 ' - 교사용' 을 붙이지 않는다.
  // 메모하는 까닭: 바닥글 함수가 렌더마다 새것이면 낱장이 전부 다시 그려진다
  const lookSlots = useMemo(
    () => (look
      ? lookPageSlots({
        look, edition: showAnswers ? 'teacher' : 'student', title: paper.title, year, composition,
      })
      : null),
    [look, showAnswers, paper.title, year, composition],
  );
  const notice = useMemo(
    () => (look && noticeCount > 0 ? (
      <LookNotice
        key="look-notice" look={look} composition={composition} pageCount={contentPages}
        omr={omrSheets > 0 ? { cardName: omrCard?.name ?? LEGACY_OMR_CARD_NAME, sheets: omrSheets, perSheet } : null}
      />
    ) : null),
    [look, noticeCount, composition, contentPages, omrSheets, omrCard?.name, perSheet],
  );
  // 안내가 없으면(기본 디자인·교사용) 세 목록이 예전 참조 그대로다
  const blocks = useMemo(() => (notice ? [notice, ...paperNodes] : paperNodes), [notice, paperNodes]);
  const splittable = useMemo(
    () => (noticeCount > 0 ? [false, ...split.splittable] : split.splittable),
    [noticeCount, split.splittable],
  );
  const breakBefore = useMemo<readonly BreakBefore[]>(
    () => (noticeCount > 0 ? [false, ...split.breakBefore] : split.breakBefore),
    [noticeCount, split.breakBefore],
  );

  // 제목으로 두 인쇄물을 가른다 — 같은 제목이면 책상에 나란히 놓였을 때 구분이 안 된다
  const title = showAnswers ? `${paper.title} - 교사용` : paper.title;

  return (
    <>
      <PaperShrunkNotice labels={shrunkLabels} />
      {/* 낱장만 가로 스크롤 상자에 — 위 안내는 상자 밖이라 옆으로 넘겨도 제자리다(코덱스 18R). 상자는 터치 화면에서만 가둔다 */}
      <PaperPreviewScroll>
      {look && !fontFallback && <LookSheetsOn look={look} />}
      <A4Document
        blocks={blocks}
        splittable={splittable}
        breakBefore={breakBefore}
        onSplitRequest={split.handleSplitRequest}
        onLayout={handleLayout}
        booklet={booklet}
        bookletDuplex={bookletDuplex}
        {...coverSlots}
        columns={paper.settings.columns}
        // `--paper` 가 문항 사이를 넓힌다(다른 `.pb-sheet` 문서는 그대로). A4Document 가 이 클래스를
        // 측정 컨테이너와 낱장 양쪽에 붙이므로 넓힌 만큼이 배정에도 들어간다
        className={look ? `pb-sheet pb-sheet--paper ${lookClassName(look, fontFallback)}` : 'pb-sheet pb-sheet--paper'}
        firstPageHeader={lookSlots?.firstPageHeader ?? (
          // 머리글에 출처를 모아 찍지 않는다 — 출처는 문항마다 그 자리에 있다(`showSource`)
          // 이름·점수란은 학생 종이에만 — 교사용에 두면 채점표처럼 보인다
          <>
            <ExamPrintHeader
              title={title}
              showScoreRow={!showAnswers}
              totalCount={items.length}
              answerSheetCount={omrSheets}
            />
            {omrSheets > 0 && (
              <div className="section-bar section-bar--mint mb-2">
                <span>
                  객관식은 OMR 답안지({omrCard?.name ?? LEGACY_OMR_CARD_NAME})에 표시하세요. 답이 여러 개인 문항은 해당 번호를 모두 표시해요.
                  {omrSheets > 1 && ` ${perSheet}문항마다 새 답안지의 1번 칸부터 표시하세요.`}
                </span>
              </div>
            )}
          </>
        )}
        laterPageHeader={lookSlots?.laterPageHeader ?? <CompactPageHeader title={title} />}
        footer={lookSlots?.footer}
      />
      </PaperPreviewScroll>
    </>
  );
}
