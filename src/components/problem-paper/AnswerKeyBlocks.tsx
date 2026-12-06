import { useMemo, type ReactNode } from 'react';
import type { AnswerRow, ExplanationEntry } from '@/lib/problem-paper/answers';
import { explanationParts } from '@/lib/problem-paper/explanation-parts';
import type { PaperLook } from '@/lib/problem-paper/paper-look';
import FitTablesHtml from './FitTablesHtml';
import { lookGridBlocks } from './look/LookAnswerGrid';
export { FitTableScope } from './FitTablesHtml';

/** 한 줄에 담을 문항 수 — 줄 하나가 인쇄 블록 하나다(쪽이 갈려도 줄은 안 쪼개진다) */
const ITEMS_PER_ROW = 5;

/**
 * 답지의 단 수 — 문제지·책의 단 수 설정과 상관없이 **늘 2단**(2026-12-02, 사용자 결정 "답안도 무조건 2단으로").
 * 문제지 답지와 책의 정답 및 해설 판이 이 값을 같이 쓴다.
 */
export const ANSWER_KEY_COLUMNS = 2;

/** 답지 블록을 짓는 선택 */
export interface AnswerKeyBlockOptions {
  /** 블록 key 접두사(한 문서에 답지 여러 벌이 이어질 때 — 책의 장마다) */
  keyPrefix?: string;
  /**
   * 빠른 정답 격자 위의 띠 제목('빠른 정답 · 전체 N문항'). 있으면 **첫 격자 줄과 같은 블록**에 싣는다 —
   * 쪽 머리(전체 폭)에 두면 2단에서 오른쪽 단에 온 해설 위에도 그 띠가 걸린다.
   */
  gridTitle?: string;
  /**
   * 수능형·내신형 디자인(문제지 보기 화면에서 고른다). **안 주면 블록이 예전과 글자 그대로 같다** — 책의 정답 및 해설 판은
   * 이 인자를 모른다. 주면 빠른 정답이 열 문항씩 표(번호 줄·정답 줄)가 되고 `gridTitle` 대신 제 머리를 단다.
   * 해설 블록의 마크업은 그대로다(모양만 `.pb-look` 범위의 CSS 가 바꾼다).
   */
  look?: PaperLook;
}

/**
 * 기호가 둘 이상인 정답(`①, ③`·`① 또는 ②`) — 한 단 폭의 좁은 칸에서 큰 기호로 찍으면 기호마다 줄을 바꿔 그 줄만
 * 세 배로 높아진다. 조금 작게 찍어 한두 줄에 든다.
 */
function isMultiChoice(row: AnswerRow): boolean {
  return row.kind === 'choice' && [...row.answer].length > 1;
}

/** 빠른 정답 띠 */
function GridBand({ title }: { title: string }) {
  return (
    <div className="section-bar section-bar--mint mb-2">
      <span>{title}</span>
    </div>
  );
}

/** 빠른 정답 격자 — 5개씩 한 줄이 블록 하나, 첫 줄에 띠 */
function gridBlocks(rows: readonly AnswerRow[], keyPrefix: string, gridTitle?: string): ReactNode[] {
  const out: ReactNode[] = [];
  if (rows.length === 0 && gridTitle) out.push(<GridBand key={`${keyPrefix}grid-band`} title={gridTitle} />);
  for (let i = 0; i < rows.length; i += ITEMS_PER_ROW) {
    const chunk = rows.slice(i, i + ITEMS_PER_ROW);
    const band = Math.floor(i / ITEMS_PER_ROW) % 2 === 1;
    out.push(
      <div key={`${keyPrefix}row-${i}`}>
        {i === 0 && gridTitle && <GridBand title={gridTitle} />}
        {/* 줄무늬는 nth-child 가 아니라 줄 인덱스로 준다 — 쪽이 갈리면 nth-child 는 리셋된다.
            `--narrow` 는 2단 한 단 폭에 5칸을 앉히는 모양 — O,X·단답형 답지는 이 수정자 없이 1단 그대로다 */}
        <div className={`pb-answer-row pb-answer-row--narrow${band ? ' pb-answer-row--band' : ''}`}>
          {chunk.map((row) => (
            <div key={row.number} className="pb-answer-cell">
              <span className="pb-answer-num">{row.number}</span>
              <span className={`pb-answer-value pb-answer-value--${row.kind}${isMultiChoice(row) ? ' pb-answer-value--multi' : ''}`}>
                {row.answer}
              </span>
            </div>
          ))}
        </div>
      </div>,
    );
  }
  return out;
}

/** 표가 든 조각인가 — 그런 조각만 그린 뒤 표 폭을 잰다 */
const HAS_TABLE = /<table\b/i;

/** 해설 한 조각의 몸 — 정화는 `explanationEntries` 가 했다(여기서 또 하지 않는다). 넓은 표는 단 폭에 맞춰 줄인다 */
function PartHtml({ html }: { html: string }) {
  const inner = useMemo(() => ({ __html: html }), [html]);
  if (HAS_TABLE.test(html)) return <FitTablesHtml html={html} />;
  return <div dangerouslySetInnerHTML={inner} />;
}

/**
 * 해설 한 문항 — 머리(번호 · 정답 줄 · 첫 문단)가 블록 하나, 나머지 문단은 문단마다 블록 하나.
 *
 * 2단 한 단은 좁아 해설 한 덩어리가 길다(AI 해설 중앙값 다섯 문단). 통째로 두면 단 끝에 안 들어갈 때마다 다음 단으로
 * 밀려 큰 빈자리가 남는다. 이어지는 조각은 번호 칸만큼 들여 같은 자리에서 이어 읽힌다.
 */
function entryBlocks(entry: ExplanationEntry, keyPrefix: string, band: ReactNode, afterGrid = false): ReactNode[] {
  const parts = explanationParts(entry.explanation_html);
  const [first, ...rest] = parts;
  const key = `${keyPrefix}exp-${entry.number}`;
  const head = (
    // ⚠️ '해설' 띠는 **첫 해설과 같은 블록**이다. 따로 내보내면 쪽·단 끝에 띠만 혼자 남을 수 있다.
    // 빠른 정답 격자 바로 뒤면 띠 위를 띄운다 — margin 이 아니라 래퍼의 padding(쪽 나눔이 래퍼 높이를 잰다).
    // `data-gap-top`: 이 블록이 단 맨 위에 오면 그 여백은 그리지도 세지도 않는다(print-a4.css · paginate 의 gapTop)
    <div
      key={key}
      className={afterGrid ? 'pb-key-band--after-grid' : undefined}
      data-gap-top={afterGrid ? '' : undefined}
    >
      {band}
      <div
        className={`pb-key-exp${rest.length > 0 ? ' pb-key-exp--continues' : ''}`}
        data-gap-bottom={rest.length > 0 ? undefined : ''}
      >
        <span className="pb-answer-num">{entry.number}</span>
        <div className="pb-key-exp__body">
          {/* '정답' 꼬리표만 색을 단다. 선지 기호만 조금 크게 — 꼬리표는 본문 크기(2026-12-02 사용자:
              "정답까지 커버리니까 극혐, 정답은 다른 것과 크기 맞춰 줘") */}
          <div className="pb-key-exp__answer">
            <span className="pb-key-exp__answer-label">정답</span>
            <span className={`pb-key-exp__answer-value pb-key-exp__answer-value--${entry.kind}`}>{entry.answer}</span>
          </div>
          {first !== undefined && <PartHtml html={first} />}
        </div>
      </div>
    </div>
  );
  return [
    head,
    ...rest.map((html, i) => (
      <div
        key={`${key}-${i + 1}`}
        className={`pb-key-exp pb-key-exp--part${i < rest.length - 1 ? ' pb-key-exp--continues' : ''}`}
        // 문항 해설이 끝나는 조각의 아래 여백(다음 문항과 띄움)은 단 끝이면 그리지도 세지도 않는다(paginate 의 gapBottom)
        data-gap-bottom={i < rest.length - 1 ? undefined : ''}
      >
        <div className="pb-key-exp__body">
          <PartHtml html={html} />
        </div>
      </div>
    )),
  ];
}

/**
 * 답지 블록 — 빠른 정답 격자(5개씩 한 줄) 다음에 해설·주관식 정답. 답지는 **늘 2단**이다(2026-12-02, 사용자 결정).
 *
 * 문제지 답지(`ProblemAnswerKeyView`)와 책의 '정답 및 해설' 판이 **같은 함수**를 쓴다 — 두 벌로 두면 한쪽만 고쳐져
 * 같은 문항이 두 인쇄물에서 다르게 찍힌다.
 * @param rows - `buildAnswerRows(items)`
 * @param explanations - `explanationEntries(items)`
 * @param options - key 접두사 · 빠른 정답 띠 제목 · 디자인
 * @returns 인쇄 블록
 */
export function renderAnswerKeyBlocks(
  rows: readonly AnswerRow[],
  explanations: readonly ExplanationEntry[],
  options: AnswerKeyBlockOptions = {},
): ReactNode[] {
  const { keyPrefix = '', gridTitle, look } = options;
  const out = look ? lookGridBlocks(rows, keyPrefix) : gridBlocks(rows, keyPrefix, gridTitle);

  // ⚠️ 실을 것이 하나도 없으면 제목 줄도 내지 않는다 — 기출은 해설이 안 달린 문항이 흔해서,
  //    빈 '해설' 띠만 찍히면 "해설이 인쇄에서 빠졌나" 로 읽힌다.
  //    주관식 답이 들었으면 제목에 그것도 밝힌다 — 격자의 '해설 참조' 가 여기를 가리킨다
  const hasSubjective = explanations.some((e) => e.question_type !== '객관식');
  const bandTitle = hasSubjective ? '해설 · 주관식 정답' : '해설';
  explanations.forEach((entry, i) => {
    const band = i === 0 ? (
      <div className="section-bar section-bar--mint">
        <span>{bandTitle}</span>
      </div>
    ) : null;
    out.push(...entryBlocks(entry, keyPrefix, band, i === 0 && rows.length > 0));
  });

  return out;
}
