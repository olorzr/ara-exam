import { fitLookTitle } from '@/lib/problem-paper/look-title-fit';
import {
  LOOK_EDITION_LABELS, LOOK_EDITION_NOTES, lookBrandLine, lookOrgLine, type LookEdition,
} from '@/lib/problem-paper/look-text';

/** 수험번호 한 묶음의 칸 수 — 시안 그대로 네 칸 · 줄표 · 네 칸 */
const ID_GROUP_CELLS = 4;

/** 수험번호 칸 한 묶음 */
function IdCells({ group }: { group: string }) {
  return Array.from({ length: ID_GROUP_CELLS }, (_, i) => (
    <span key={`${group}${i}`} className="pb-look-xh__id-cell" />
  ));
}

interface ExamLookHeaderProps {
  /** 문제지 제목 — 판 이름은 붙이지 않는다(오른쪽 상자가 맡는다) */
  title: string;
  edition: LookEdition;
  /** 학년도('2026' 또는 빈 글자) */
  year: string;
  /** 전체 문항 수 — 점수 칸의 분모 */
  totalCount: number;
}

/**
 * 수능형 첫 쪽 머리 — 교시 · 이름표 · 큰 제목 · (학생용) 성명·수험번호와 점수 칸 · 겹줄.
 *
 * 교사용·답지는 점수 칸 자리에 판 이름 상자를 두고 성명 줄 대신 '학생 배포 금지' 한 줄을 찍는다.
 * ⚠️ `<header>`·`<p>` 로 감싸지 말 것 — print-a4.css 가 `header` 를 숨기고, `.pb-sheet p` 여백 규칙이 끼어든다.
 *    모양은 전부 제 클래스(styles/paper-look-exam.css)다 — Tailwind 유틸리티는 `.pb-sheet` 규칙에 진다.
 */
export default function ExamLookHeader({ title, edition, year, totalCount }: ExamLookHeaderProps) {
  const fit = fitLookTitle('exam', title);
  const student = edition === 'student';
  return (
    <div className={`pb-look-xh pb-look-xh--${edition}${fit.wide ? ' pb-look-xh--wide' : ''}`}>
      <span className="pb-look-xh__period">제 1 교시</span>
      {student ? (
        <span className="pb-look-xh__score">
          <span className="pb-look-xh__score-label">점수</span>
          <span className="pb-look-xh__score-value">/ {totalCount}개</span>
        </span>
      ) : (
        <span className="pb-look-xh__edition">{LOOK_EDITION_LABELS[edition]}</span>
      )}
      <div className="pb-look-xh__org">{lookOrgLine(year)}</div>
      {/* 글자 사이를 벌리면 마지막 글자 뒤에도 그만큼 붙어 제목이 왼쪽으로 쏠린다 — 같은 값을 앞에 채워 가운데로 */}
      <h2
        className="pb-look-xh__title"
        style={{ fontSize: fit.fontPx, letterSpacing: fit.letterSpacingPx, paddingLeft: fit.letterSpacingPx }}
      >
        <span className="pb-look-title-text">{title}</span>
      </h2>
      {student ? (
        <div className="pb-look-xh__ids">
          <span className="pb-look-xh__box">
            <span className="pb-look-xh__box-label pb-look-xh__box-label--name">성명</span>
            <span className="pb-look-xh__name-blank" />
          </span>
          <span className="pb-look-xh__box">
            <span className="pb-look-xh__box-label">수험번호</span>
            <IdCells group="a" />
            <span className="pb-look-xh__id-dash">–</span>
            <IdCells group="b" />
          </span>
        </div>
      ) : (
        <div className="pb-look-xh__sub">{LOOK_EDITION_NOTES[edition]}</div>
      )}
      <div className="pb-look-xh__rule" />
    </div>
  );
}

interface ExamLookRunningHeaderProps {
  title: string;
  edition: LookEdition;
}

/**
 * 수능형 둘째 쪽부터의 머리 — 제목(왼쪽) · 이름표(오른쪽) · 겹줄.
 */
export function ExamLookRunningHeader({ title, edition }: ExamLookRunningHeaderProps) {
  return (
    <div className="pb-look-xr">
      <div className="pb-look-xr__row">
        <span className="pb-look-xr__title"><span className="pb-look-title-text">{title}</span></span>
        <span className="pb-look-xr__org">{lookBrandLine(edition)}</span>
      </div>
      <div className="pb-look-xr__rule" />
    </div>
  );
}
