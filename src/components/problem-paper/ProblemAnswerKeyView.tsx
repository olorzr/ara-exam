'use client';

import { useMemo } from 'react';
import { A4Document, CompactPageHeader } from '@/components/print';
import ExamPrintHeader from '@/components/exam/ExamPrintHeader';
import type { LayoutHandler } from '@/hooks/useA4Pagination';
import { LookSheetsOn } from '@/hooks/useLookFonts';
import type { BookletDuplex } from '@/lib/print/booklet';
import { buildAnswerRows, explanationEntries } from '@/lib/problem-paper/answers';
import type { PaperCover } from '@/lib/problem-paper/cover';
import { coverYearOf } from '@/lib/problem-paper/cover-text';
import { lookCompositionOf } from '@/lib/problem-paper/look-composition';
import { isLookFallbackFace, lookClassName, lookOf, type PaperDesign } from '@/lib/problem-paper/paper-look';
import type { PaperItemSnapshot, ProblemPaper } from '@/types/problem-bank';
import { ANSWER_KEY_COLUMNS, FitTableScope, renderAnswerKeyBlocks } from './AnswerKeyBlocks';
import { lookPageSlots } from './look/look-slots';
import { renderCoverSlots, type CoverSlotImages } from './PaperCoverPage';
import PaperPreviewScroll from './PaperPreviewScroll';

interface ProblemAnswerKeyViewProps {
  paper: ProblemPaper;
  items: PaperItemSnapshot[];
  /** 중철 제본(A3 가로 양면)으로 그린다 */
  booklet?: boolean;
  /** 중철 인쇄 창의 양면 넘김 방향 — 긴 쪽이면 뒷면을 돌려 찍는다 */
  bookletDuplex?: BookletDuplex;
  /** 표지 (없으면 null) — 문제지와 같은 표지에 ' - 답지' 꼬리 */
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
   * 보기 화면에서 고른 시험지 디자인. 안 주거나 `classic` 이면 **예전 그대로**다(머리·띠·격자 마크업이 글자 그대로).
   * `exam`·`school` 이면 그 디자인의 머리글·바닥글과 열 문항씩 표로 된 빠른 정답을 그린다.
   */
  design?: PaperDesign;
  /** 디자인 글꼴을 시간 안에 못 받아 대체 글꼴로 그리는가(`useLookFonts` 의 `fallback`) — 바뀌면 부르는 쪽이 다시 마운트한다 */
  fontFallback?: boolean;
}

/**
 * 답지 — **빠른 정답이 먼저**, 그 아래 해설.
 *
 * 차례가 규약이다(2026-09-20, 사용자 결정): 채점은 거의 언제나 번호와 답만 있으면 되고
 * 해설은 틀린 문항을 짚을 때에야 편다. 해설을 위에 두면 채점할 때마다 답을 찾아 몇 쪽을
 * 넘겨야 한다.
 *
 * 정답이 비어 있으면 빈칸이 아니라 **'미입력'** 이라고 찍는다 —
 * 빈칸으로 두면 인쇄물에서 "정답이 없는 문항"과 "인쇄가 빠진 것"을 구분할 수 없다.
 *
 * 주관식·서술형은 격자에 **'해설 참조'** 라고만 적고 답 글자는 아래 해설 구역에 둔다
 * (2026-10-10, 사용자 결정 — "그래야 빠른 정답은 보기 편하지"). 선지 기호는 원문자라 숫자가
 * 작아 격자에서 크게 찍는다(`.pb-answer-value--choice`).
 *
 * **늘 2단이다**(2026-12-02, 사용자 결정 — "답안도 무조건 2단으로"). 문제지의 단 수 설정과 상관없다.
 * 해설 구역에는 객관식 정답을 다시 적지 않고, 주관식 답 줄도 '정답' 꼬리표만 초록이다.
 *
 * 디자인(수능형·내신형)을 고르면 머리글·바닥글·빠른 정답 표가 그 디자인 것으로 바뀐다 — 차례와 2단은 그대로다.
 */
export default function ProblemAnswerKeyView({
  paper, items, booklet = false, bookletDuplex, cover = null, coverImages, coverTeacher, coverNotice, onLayout, design,
  fontFallback = false,
}: ProblemAnswerKeyViewProps) {
  const title = `${paper.title} - 답지`;
  const look = lookOf(design);
  const rows = useMemo(() => buildAnswerRows(items), [items]);
  const explanations = useMemo(() => explanationEntries(items), [items]);

  const blocks = useMemo(
    () => renderAnswerKeyBlocks(rows, explanations, { gridTitle: `빠른 정답 · 전체 ${items.length}문항`, look }),
    [rows, explanations, items.length, look],
  );

  const year = coverYearOf(paper.created_at);
  // 새 디자인의 머리글·바닥글 — 판 이름은 머리의 상자·칸이 맡으므로 제목에 ' - 답지' 를 붙이지 않는다.
  // 메모하는 까닭: 바닥글 함수가 렌더마다 새것이면 낱장이 전부 다시 그려진다
  const lookSlots = useMemo(
    () => (look
      ? lookPageSlots({ look, edition: 'key', title: paper.title, year, composition: lookCompositionOf(items) })
      : null),
    [look, paper.title, year, items],
  );

  const coverSlots = renderCoverSlots({
    cover, paperTitle: paper.title, suffix: ' - 답지',
    images: coverImages, notice: coverNotice, year, teacher: coverTeacher,
  });

  return (
    // 터치 화면에서는 가로 넘침을 이 상자 안에 — 페이지째 넓어지면 떠 있는 오류 신고 단추가 화면 밖으로 밀린다(코덱스 13R)
    <PaperPreviewScroll>
    {/* 표 배율 기억을 이 답지의 수명에 묶는다 — 측정용 사본이 적고 낱장이 읽는다(fit-wide-tables.ts) */}
    <FitTableScope fontFilter={look && fontFallback ? isLookFallbackFace : null}>
    {look && !fontFallback && <LookSheetsOn look={look} />}
    <A4Document
      blocks={blocks}
      onLayout={onLayout}
      booklet={booklet}
      bookletDuplex={bookletDuplex}
      {...coverSlots}
      columns={ANSWER_KEY_COLUMNS}
      className={look ? `pb-sheet ${lookClassName(look, fontFallback)}` : 'pb-sheet'}
      // 머리글 출처 줄은 기출 인쇄물 셋이 함께 뺐다(ProblemPaperView 참고).
      // '빠른 정답' 띠는 첫 격자 줄 블록에 있다 — 쪽 머리(전체 폭)에 두면 오른쪽 단 해설 위에도 걸린다
      firstPageHeader={lookSlots?.firstPageHeader ?? <ExamPrintHeader title={title} />}
      laterPageHeader={lookSlots?.laterPageHeader ?? <CompactPageHeader title={title} />}
      footer={lookSlots?.footer}
    />
    </FitTableScope>
    </PaperPreviewScroll>
  );
}
