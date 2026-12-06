import type { ReactNode } from 'react';
import type { A4FooterRenderer } from '@/components/print';
import type { LookComposition } from '@/lib/problem-paper/look-composition';
import type { PaperLook } from '@/lib/problem-paper/paper-look';
import type { LookEdition } from '@/lib/problem-paper/look-text';
import ExamLookHeader, { ExamLookRunningHeader } from './ExamLookHeader';
import { lookFooterRenderer } from './LookFooter';
import SchoolLookHeader, { SchoolLookRunningHeader } from './SchoolLookHeader';

/** 머리글·바닥글을 고르는 데 필요한 것 */
export interface LookSlotsInput {
  look: PaperLook;
  edition: LookEdition;
  /** 문제지 제목 — 판 이름(' - 교사용')을 붙이지 않은 것 */
  title: string;
  /** 학년도('2026' 또는 빈 글자) — 수능형 첫 쪽 머리 */
  year: string;
  /** 문항 구성 — 점수 분모 · 내신형 머리 표 */
  composition: LookComposition;
}

/** 인쇄 엔진(`A4Document`)에 그대로 펼쳐 넘기는 세 자리 */
export interface LookSlots {
  firstPageHeader: ReactNode;
  laterPageHeader: ReactNode;
  footer: A4FooterRenderer;
}

/**
 * 고른 디자인의 첫 쪽 머리 · 둘째 쪽부터의 머리 · 바닥글.
 *
 * 문제지 보기(`ProblemPaperView`)와 답지(`ProblemAnswerKeyView`)가 같이 쓴다 — 뷰는 `{...lookPageSlots(…)}` 한 줄이면 된다.
 * ⚠️ 부르는 쪽에서 메모할 것 — 바닥글 함수가 렌더마다 새것이면 낱장이 전부 다시 그려진다.
 * @param input - 디자인 · 판 · 제목 · 학년도 · 문항 구성
 * @returns `A4Document` 의 `firstPageHeader`·`laterPageHeader`·`footer`
 */
export function lookPageSlots({
  look, edition, title, year, composition,
}: LookSlotsInput): LookSlots {
  const footer = lookFooterRenderer(look, edition);
  if (look === 'exam') {
    return {
      firstPageHeader: <ExamLookHeader title={title} edition={edition} year={year} totalCount={composition.total} />,
      laterPageHeader: <ExamLookRunningHeader title={title} edition={edition} />,
      footer,
    };
  }
  return {
    firstPageHeader: <SchoolLookHeader title={title} edition={edition} composition={composition} />,
    laterPageHeader: <SchoolLookRunningHeader title={title} edition={edition} />,
    footer,
  };
}
