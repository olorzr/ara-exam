import type { LookComposition } from '@/lib/problem-paper/look-composition';
import { fitLookTitle } from '@/lib/problem-paper/look-title-fit';
import {
  LOOK_ACADEMY_NAME, LOOK_EDITION_LABELS, lookBrandLine, lookRangeParts, type LookEdition,
} from '@/lib/problem-paper/look-text';

/** 과목 칸 — 국어 학원이라 고정이다 */
const SUBJECT = '국어';

/** 교사용·답지의 '수록' 칸 */
const CONTENTS: Record<Exclude<LookEdition, 'student'>, string> = {
  teacher: '정답 및 해설',
  key: '빠른 정답 · 해설',
};

/** 인쇄하는 날 — 기본 디자인 머리(`ExamPrintHeader`)와 같은 꼴(`2026. 12. 05.`) */
function todayText(): string {
  return new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

interface SchoolLookHeaderProps {
  /** 문제지 제목 — 판 이름은 붙이지 않는다('구분' 칸이 맡는다) */
  title: string;
  edition: LookEdition;
  /** 문항 구성 — 유형 칸과 문항 범위 */
  composition: LookComposition;
  /** 날짜 글자 — 테스트가 못박는다. 안 주면 오늘 */
  today?: string;
}

/**
 * 내신형 첫 쪽 머리 — 학교 시험지의 표 머리(로고 · 제목 · 과목 · 이름 · 유형 · 날짜 · 점수).
 *
 * 쪽 테두리의 **윗변과 옆선**을 이 래퍼가 그린다(본문은 옆선만, 바닥글이 아랫변 — styles/paper-look-school.css).
 * 본문 폭을 바꾸지 않으려고 래퍼를 좌우로 16px 내민다. 교사용·답지는 이름·점수 칸이 '구분'·'수록' 이 된다.
 * ⚠️ `<header>`·`<p>`·Tailwind 유틸리티 금지(수능형 머리와 같은 까닭).
 */
export default function SchoolLookHeader({ title, edition, composition, today }: SchoolLookHeaderProps) {
  const fit = fitLookTitle('school', title);
  const student = edition === 'student';
  const range = lookRangeParts(composition.total);
  const nameHead = student ? '이름' : '구분';
  return (
    <div className={`pb-look-sh pb-look-sh--${edition}`}>
      <div className="pb-look-sh__grid">
        <div className="pb-look-sh__cell pb-look-sh__logo">
          {/* 인쇄에서 지연 로딩으로 로고가 빠지지 않도록 next/image 대신 img 를 쓴다 */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt={LOOK_ACADEMY_NAME} width={50} height={50} />
        </div>
        {/* 제목 탐색에 들게 기본·수능형처럼 h2 — 모양은 칸 그대로(코덱스 마지막 라운드 3) */}
        <h2
          className={`pb-look-sh__cell pb-look-sh__title${fit.wide ? ' pb-look-sh__title--wide' : ''}`}
          style={{ fontSize: fit.fontPx, letterSpacing: fit.letterSpacingPx }}
        >
          <span className="pb-look-title-text">{title}</span>
        </h2>
        {/* 위 두 제목은 값이 날짜 칸 뒤 아랫줄에 있어 낭독이 짝을 잃는다 — 제목은 낭독에서 빼고 값 칸에 이름을 붙인다 */}
        <div className="pb-look-sh__cell pb-look-sh__cell--head" aria-hidden="true">과목</div>
        <div className="pb-look-sh__cell pb-look-sh__cell--head" aria-hidden="true">{nameHead}</div>
        <div className="pb-look-sh__cell pb-look-sh__cell--head">{composition.kindLabel}</div>
        <div className="pb-look-sh__cell pb-look-sh__cell--end pb-look-sh__range">
          {range.map((part) => <span key={part}>{part}</span>)}
        </div>

        <div className="pb-look-sh__cell pb-look-sh__date">
          <span>{today ?? todayText()}</span>
          <span>{LOOK_ACADEMY_NAME}</span>
        </div>
        <div className="pb-look-sh__cell"><span className="pb-look-sh__sr">과목 </span>{SUBJECT}</div>
        <div className="pb-look-sh__cell">
          <span className="pb-look-sh__sr">{nameHead} </span>
          {/* 색만으로 알리지 않는다 — 판 이름을 글자로 찍는다 */}
          {student ? null : <strong className="pb-look-sh__edition">{LOOK_EDITION_LABELS[edition]}</strong>}
        </div>
        <div className="pb-look-sh__cell pb-look-sh__cell--head">{student ? '점수' : '수록'}</div>
        <div className="pb-look-sh__cell pb-look-sh__cell--end">
          {student ? `/ ${composition.total}개` : CONTENTS[edition]}
        </div>
      </div>
    </div>
  );
}

interface SchoolLookRunningHeaderProps {
  title: string;
  edition: LookEdition;
}

/**
 * 내신형 둘째 쪽부터의 머리 — 쪽 테두리 윗변 안에 제목(왼쪽) · 이름표(오른쪽) 한 줄.
 */
export function SchoolLookRunningHeader({ title, edition }: SchoolLookRunningHeaderProps) {
  return (
    <div className="pb-look-sr">
      <div className="pb-look-sr__row">
        <span className="pb-look-sr__title"><span className="pb-look-title-text">{title}</span></span>
        <span className="pb-look-sr__org">{lookBrandLine(edition)}</span>
      </div>
    </div>
  );
}
