import type { A4FooterRenderer } from '@/components/print';
import type { PaperLook } from '@/lib/problem-paper/paper-look';
import { lookBrandLine, lookContinueText, lookPageCountText, type LookEdition } from '@/lib/problem-paper/look-text';

interface LookFooterProps {
  edition: LookEdition;
  page: number;
  total: number;
}

/**
 * 수능형 바닥글 — 이름표 · 상자 안 쪽 번호 · 'N쪽 중 n쪽'.
 *
 * ⚠️ 높이가 쪽마다 같아야 한다(엔진이 `(1, 1)` 로 한 번 잰다) — 세 칸 모두 한 줄로 고정한다(CSS `nowrap`).
 */
export function ExamLookFooter({ edition, page, total }: LookFooterProps) {
  return (
    <div className="pb-look-xf">
      <span className="pb-look-xf__brand">{lookBrandLine(edition)}</span>
      <span className="pb-look-xf__page">{page}</span>
      <span className="pb-look-xf__count">{lookPageCountText(page, total)}</span>
    </div>
  );
}

/** 글이 없는 띠에 넣는 줄 바꿈 없는 공백 — 비우면 띠 높이가 줄어 쪽마다 바닥글 높이가 달라진다 */
const EMPTY_LINE = '\u00a0';

/**
 * 내신형 바닥글 — 쪽 테두리를 닫는 띠(옆선·아랫변) + 바닥 줄(`- n -` · 'N쪽 중 n쪽').
 *
 * 학생용 띠에는 '<다음 면에 계속>' 을 찍고 마지막 쪽은 비운다. 교사용·답지는 글 없는 얇은 띠다.
 * ⚠️ 띠 높이는 판마다 고정이다 — 글이 없어도 같은 한 줄을 차지한다. 바닥 줄 아래에는 아무것도 두지 않는다
 *    (중철이 쪽 아래 40px 을 자른다).
 */
export function SchoolLookFooter({ edition, page, total }: LookFooterProps) {
  const student = edition === 'student';
  return (
    <div className="pb-look-sf">
      <div className={`pb-look-sf__close${student ? '' : ' pb-look-sf__close--plain'}`}>
        {student ? lookContinueText(page, total) || EMPTY_LINE : null}
      </div>
      <div className="pb-look-sf__line">
        <span className="pb-look-sf__brand">{lookBrandLine(edition)}</span>
        <span className="pb-look-sf__page">- {page} -</span>
        <span className="pb-look-sf__count">{lookPageCountText(page, total)}</span>
      </div>
    </div>
  );
}

/**
 * 인쇄 엔진(`A4Document` 의 `footer`)에 넘길 바닥글 함수.
 * @param look - 디자인
 * @param edition - 인쇄 판
 * @returns 쪽 번호·전체 쪽 수를 받아 바닥글을 그리는 함수
 */
export function lookFooterRenderer(look: PaperLook, edition: LookEdition): A4FooterRenderer {
  const render: A4FooterRenderer = look === 'exam'
    ? (page, total) => <ExamLookFooter edition={edition} page={page} total={total} />
    : (page, total) => <SchoolLookFooter edition={edition} page={page} total={total} />;
  return render;
}
