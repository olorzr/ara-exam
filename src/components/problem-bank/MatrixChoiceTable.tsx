import { choiceGlyph } from '@/lib/problem-bank/choices';
import { filledChoiceGlyph } from '@/lib/problem-paper/paper-look';
import { sanitizeInlineHTML } from '@/lib/sanitize-problem';
import { yetHangulClass } from '@/lib/yet-hangul';

export default function MatrixChoiceTable({
  headers, rows, answerIndices, filled = false,
}: {
  headers: readonly string[];
  rows: readonly (readonly string[])[];
  answerIndices: readonly number[];
  /** 수능형·내신형 교사용 — 정답 줄의 번호를 채운 기호(❸)로. 안 주면 예전 그대로 */
  filled?: boolean;
}) {
  return (
    <table className="pb-q__paired-choices">
      <thead><tr><th aria-label="선지 번호" />{headers.map((header) => <th key={header} className={yetHangulClass(header)}>{header}</th>)}</tr></thead>
      <tbody>
        {rows.map((row, index) => {
          const isAnswer = answerIndices.includes(index);
          return (
            <tr key={index} className={isAnswer ? 'pb-q__choice--answer' : ''}>
              <td className="pb-q__choice-glyph">{filled && isAnswer ? filledChoiceGlyph(index) : choiceGlyph(index)}</td>
              {row.map((cell, cellIndex) => (
                <td key={cellIndex}>
                  <span className={yetHangulClass(cell)} dangerouslySetInnerHTML={{ __html: sanitizeInlineHTML(cell) }} />
                  {isAnswer && cellIndex === row.length - 1 && (
                    <span className="pb-q__choice-answer-mark">정답</span>
                  )}
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
