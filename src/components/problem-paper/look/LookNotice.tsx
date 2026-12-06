import type { LookComposition } from '@/lib/problem-paper/look-composition';
import type { PaperLook } from '@/lib/problem-paper/paper-look';
import { examNoticeLines, schoolNoticeLines, type LookOmrInfo } from '@/lib/problem-paper/look-text';

interface LookNoticeProps {
  look: PaperLook;
  /** 문항 구성 — 내신형 안내 상자의 윗줄 */
  composition: LookComposition;
  /** 내용이 있는 쪽 수 — 재기 전에는 null(면 수 없이 같은 한 줄을 찍는다) */
  pageCount: number | null;
  /** OMR 채점 문제지의 답안지 정보 */
  omr?: LookOmrInfo | null;
}

/** 말머리 기호 — 수능형 ◦ · 내신형 ※ */
const BULLETS: Record<PaperLook, string> = { exam: '◦', school: '※' };

/**
 * 학생용 문제지 맨 앞의 안내 — 수능형은 유의 사항 줄, 내신형은 문항 구성 표 + ※ 줄.
 *
 * 쪽 머리가 아니라 **첫 블록**이다(첫 단 위에만 놓인다 — 쪽 머리는 전체 폭이라 2단에서 오른쪽 단 위에도 걸린다).
 * ⚠️ 아래 띄움은 바깥 래퍼의 padding 이다 — 인쇄 엔진이 래퍼 높이를 재므로 margin 은 접혀 빠진다.
 */
export default function LookNotice({ look, composition, pageCount, omr }: LookNoticeProps) {
  const lines = look === 'exam' ? examNoticeLines(omr) : schoolNoticeLines(composition, pageCount, omr);
  return (
    <div className={`pb-look-notice pb-look-notice--${look}`}>
      <div className="pb-look-notice__inner">
        {look === 'school' && (
          <div className="pb-look-notice__row">
            <span className="pb-look-notice__head">문항 구성</span>
            <span className="pb-look-notice__cell">{composition.summary}</span>
            <span className="pb-look-notice__cell">총 문항 수 {composition.total}문항</span>
          </div>
        )}
        <div className="pb-look-notice__lines">
          {lines.map((line) => (
            <div key={line} className="pb-look-notice__line">
              <span className="pb-look-notice__bullet">{BULLETS[look]}</span>
              <span>{line}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
