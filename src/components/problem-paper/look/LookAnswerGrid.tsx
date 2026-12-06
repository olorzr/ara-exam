import type { ReactNode } from 'react';
import type { AnswerRow } from '@/lib/problem-paper/answers';

/** 표 하나에 담는 문항 수 — 시안 그대로 열 칸. 표 하나가 인쇄 블록 하나다(쪽·단이 갈려도 표는 안 쪼개진다) */
export const LOOK_GRID_COLUMNS = 10;

/** 주관식·서술형 칸에 찍는 글 — 칸이 좁아(한 단의 1/10) '해설 참조' 를 줄인다. 답은 아래 해설 구역에 있다 */
const REFERENCE_SHORT = '해설';

/** 칸에 찍을 글 */
function cellText(row: AnswerRow): string {
  return row.kind === 'reference' ? REFERENCE_SHORT : row.answer;
}

/** 칸의 모양 — 선지 기호 하나만 큰 글자, 복수 정답·글·미입력은 작은 글자 */
function cellClass(row: AnswerRow): string {
  const single = row.kind === 'choice' && [...row.answer].length === 1;
  return single ? 'pb-look-qt__answer' : `pb-look-qt__answer pb-look-qt__answer--small pb-look-qt__answer--${row.kind}`;
}

interface LookAnswerGridProps {
  /** 이 표에 담을 줄 — 열 개까지 */
  rows: readonly AnswerRow[];
}

/**
 * 수능형·내신형 답지의 빠른 정답 표 하나 — 번호 줄 + 정답 줄.
 *
 * 마지막 표가 열 칸에 못 미치면 빈 칸으로 채운다(칸 폭이 표마다 같게).
 */
export default function LookAnswerGrid({ rows }: LookAnswerGridProps) {
  const pad = Array.from({ length: Math.max(0, LOOK_GRID_COLUMNS - rows.length) }, (_, i) => i);
  return (
    <table className="pb-look-qt">
      <tbody>
        <tr>
          <th scope="row" className="pb-look-qt__side">번호</th>
          {rows.map((row) => <th key={row.number} scope="col">{row.number}</th>)}
          {pad.map((i) => <th key={`pad-${i}`} className="pb-look-qt__pad" aria-hidden="true" />)}
        </tr>
        <tr>
          <th scope="row" className="pb-look-qt__side">정답</th>
          {rows.map((row) => <td key={row.number} className={cellClass(row)}>{cellText(row)}</td>)}
          {pad.map((i) => <td key={`pad-${i}`} className="pb-look-qt__pad" aria-hidden="true" />)}
        </tr>
      </tbody>
    </table>
  );
}

/** '■ 빠른 정답 · 전체 N문항' 머리 */
function GridHead({ total }: { total: number }) {
  return (
    <div className="pb-look-key-head">
      <span className="pb-look-key-head__mark" aria-hidden="true">■</span>
      <span>빠른 정답</span>
      <span className="pb-look-key-head__note">전체 {total}문항</span>
    </div>
  );
}

/**
 * 빠른 정답 블록 — 머리 + 열 문항씩 표 하나가 블록 하나.
 *
 * 머리는 쪽 머리가 아니라 **첫 표와 같은 블록**이다(쪽 머리는 전체 폭이라 2단에서 오른쪽 단 해설 위에도 걸리고,
 * 따로 내보내면 단 끝에 머리만 혼자 남는다 — 기본 디자인의 `gridTitle` 과 같은 까닭).
 * 표 사이 띄움은 뒤 블록의 위 padding 이고 `data-gap-top` 이라 단 맨 위에서는 그리지도 세지도 않는다.
 * @param rows - `buildAnswerRows(items)`
 * @param keyPrefix - 블록 key 접두사
 * @returns 인쇄 블록
 */
export function lookGridBlocks(rows: readonly AnswerRow[], keyPrefix = ''): ReactNode[] {
  if (rows.length === 0) return [<GridHead key={`${keyPrefix}grid-head`} total={0} />];
  const out: ReactNode[] = [];
  for (let i = 0; i < rows.length; i += LOOK_GRID_COLUMNS) {
    const first = i === 0;
    out.push(
      <div
        key={`${keyPrefix}grid-${i}`}
        className={first ? 'pb-look-qgrid' : 'pb-look-qgrid pb-look-qgrid--next'}
        data-gap-top={first ? undefined : ''}
      >
        {first && <GridHead total={rows.length} />}
        <LookAnswerGrid rows={rows.slice(i, i + LOOK_GRID_COLUMNS)} />
      </div>,
    );
  }
  return out;
}
