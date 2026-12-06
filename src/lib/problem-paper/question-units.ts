import { createHost } from '@/lib/print/table-dom';
import { markBlanks } from '@/lib/problem-bank/blanks';
import { unplacedFigures } from '@/lib/problem-bank/figure-render';
import { markFootnotes } from '@/lib/problem-bank/footnotes';
import { hasTabulatedChoices, matrixChoices, pairedChoices } from '@/lib/problem-bank/paired-choices';
import { sanitizeProblemHTML } from '@/lib/sanitize-problem';
import { markYetHangul } from '@/lib/yet-hangul';
import type { PaperItemSnapshot } from '@/types/problem-bank';
import { correctChoiceIndices } from './answers';
import { isInlineNode, splitPassagePieces, type BoxPart, type PassagePiece } from './box-parts';
import { choiceGroupLayout, type ChoiceGroupLayout } from './choice-layout';
import { stripTrailingEmptyParagraphs } from './html-trim';
import type { PaperLook } from './paper-look';
import { splitLongLinePieces, type StemLinePiece } from './stem-line-units';

/**
 * 문항을 '단위' 로 나눈다 — 단 끝에서 자를 수 있는 자리는 단위 사이뿐이다.
 *
 * 원장님(2026-11-06): "문제를 다음 다단으로 넘기는 걸 만들어야 할 것 같음." 문항이 통째로 넘어가 앞 단이 절반 비고,
 * 한 단보다 큰 문항은 70% 로 줄어 찍혔다. 평가원 시험지처럼 〈보기〉가 단 바닥에, 선지가 다음 단 머리에 오면 된다.
 *
 * 한 선지·한 문단 안은 자르지 않는다 — 단, 6줄 넘는 줄바꿈 문단(〈보기〉 속 시·대화)은 단위를 만들 때 두 줄 묶음으로
 * 미리 나눠 둔다(`splitLongLinePieces`, 2026-11-15). 답 빈칸·교사용 답은 바로 앞 단위에 붙어 간다(`questionCuts`).
 */

/** 문항의 한 단위 — 차례는 늘 머리 · 발문 조각 · 그림 · 선지 · 빈칸 · 답이다 */
export type QuestionUnit =
  /**
   * 번호와 나란히 서는 발문 첫 조각 — 늘 0번. `joined` 는 같은 문단의 다음 줄 묶음이 바로 뒤에 온다는 표시다
   * (`splitLongLinePieces` — 묶음 사이에 간격이 없어야 쪼개지지 않은 모양이 예전 그대로다)
   */
  | { kind: 'head'; html: string; box?: BoxPart; inner?: BoxPart; joined?: true }
  /** 발문의 나머지 조각. 〈보기〉 상자는 지문처럼 자식 단위로 터뜨리고, 긴 줄바꿈 문단은 줄 묶음으로 나눈다 */
  | { kind: 'stem'; html: string; box?: BoxPart; inner?: BoxPart; joined?: true }
  /** 자리표시자 없이 발문 끝에 붙는 그림 */
  | { kind: 'figure'; path: string }
  | { kind: 'choice'; index: number }
  /**
   * 한 줄·세 칸으로 놓는 짧은 선지 전부 — 통째로 한 단위(수능형·내신형 디자인에서만, choice-layout.ts).
   * 배치를 **단위에 싣는다** — 그리는 쪽이 다시 판정하면 재는 쪽과 갈릴 수 있다
   */
  | { kind: 'choice-group'; layout: ChoiceGroupLayout }
  /** 짝(㉮㉯)·행렬 표 선지 — 통째 */
  | { kind: 'choices-table' }
  /** 주관식·서술형 답 쓰는 빈칸 (학생용만) */
  | { kind: 'blank' }
  /** 교사용 답(+짧은 해설) */
  | { kind: 'answer' };

/** 조각이 맡는 단위 범위 — `to` 는 배타 */
export interface QuestionRange {
  from: number;
  to: number;
}

/** 선지를 어떤 모양으로 그리는가 — 단위 만들기와 그리기가 **같은 판정**을 쓴다 */
export interface QuestionChoiceLayout {
  objective: boolean;
  paired: ReturnType<typeof pairedChoices>;
  matrix: ReturnType<typeof matrixChoices>;
  /** 선지가 이미 발문의 표 안에 있다 — 따로 그리지 않는다 */
  tabulated: boolean;
}

/**
 * 선지 모양 판정.
 * @param snapshot - 문항 스냅샷
 * @returns 객관식 여부와 표 선지
 */
export function questionChoiceLayout(snapshot: PaperItemSnapshot): QuestionChoiceLayout {
  const objective = snapshot.question_type === '객관식' && snapshot.choices.length > 0;
  const paired = objective ? pairedChoices(snapshot.stem_html, snapshot.choices) : null;
  const matrix = objective && !paired ? matrixChoices(snapshot.stem_html, snapshot.choices) : null;
  const tabulated = objective && !paired && !matrix ? hasTabulatedChoices(snapshot.stem_html, snapshot.choices) : false;
  return { objective, paired, matrix, tabulated };
}

/**
 * 저장된 발문을 그릴 수 있는 HTML 로 — 정화하고 끝 빈 문단을 걷고 각주·옛한글·빈칸을 표시한다.
 * 문제지와 문제 은행 화면이 **이 함수 하나**를 쓴다. 갈리면 같은 문항이 두 곳에서 다른 글꼴로 나온다.
 * ⚠️ 차례를 바꾸지 말 것 — 각주 표시가 새로 만든 문단에도 옛한글 표시가 붙어야 한다.
 * @param raw - 저장된 발문 HTML
 * @returns 그릴 수 있는 HTML (다시 정화하지 않는다 — 표시 class 가 사라진다)
 */
export function displayStemHtml(raw: string): string {
  return markBlanks(markYetHangul(markFootnotes(stripTrailingEmptyParagraphs(sanitizeProblemHTML(raw)))));
}

/**
 * 인쇄할 발문 HTML — 표 선지의 머리를 뗀 뒤 `displayStemHtml` 을 거친다.
 * @param snapshot - 문항 스냅샷
 * @param layout - 선지 모양
 * @returns 그릴 수 있는 HTML
 */
export function questionStemHtml(snapshot: PaperItemSnapshot, layout: QuestionChoiceLayout): string {
  return displayStemHtml(layout.paired?.stemHtml ?? layout.matrix?.stemHtml ?? snapshot.stem_html);
}

/**
 * 발문을 조각으로.
 *
 * ⚠️ 쪼개기는 최상위 **요소**만 본다. 최상위에 날글자나 줄 안 요소가 있으면 통째로 한 조각으로 둔다(옛 손입력
 *    발문) — 날글자는 조용히 사라지고, `<strong>…</strong><u>…</u>` 는 한 줄이 조각마다 여러 줄로 갈린다.
 */
function stemPieces(html: string, figures: readonly string[]): PassagePiece[] {
  const host = createHost(html);
  if (!host) return html ? [{ html }] : [];
  const inline = Array.from(host.childNodes)
    .some((node) => isInlineNode(node) && (node.nodeType !== Node.TEXT_NODE || (node.textContent ?? '').trim() !== ''));
  return inline ? [{ html }] : splitPassagePieces(html, figures, { keepMissingFigures: true });
}

/** 발문 조각의 상자·이어짐 표시 — 없는 칸은 싣지 않는다(단위 모양을 견주는 테스트가 키 유무를 본다) */
function pieceMarks(piece: StemLinePiece | undefined): { box?: BoxPart; inner?: BoxPart; joined?: true } {
  return {
    ...(piece?.box ? { box: piece.box } : {}),
    ...(piece?.inner ? { inner: piece.inner } : {}),
    ...(piece?.joined ? { joined: true as const } : {}),
  };
}

/**
 * 단위를 만들 때 보는 디자인 — **`look` 이 없으면 단위가 예전과 글자 그대로 같다**(기본 디자인·책 내지).
 * 수능형·내신형에서는 짧은 선지를 한 줄·세 칸으로 묶는데, 들어가는지는 단 폭과 번호 칸 폭에 달렸다.
 */
export interface QuestionUnitOptions {
  look?: PaperLook;
  /** 문제지 단 수 (기본 2) */
  columns?: 1 | 2;
  /** 문항 번호 — 들여쓰기가 번호 자릿수를 따라간다 (기본 1) */
  number?: number;
}

/** 묶어 놓을 수 있는 선지면 그 배치 — 디자인이 없으면 늘 null */
function groupLayoutOf(
  snapshot: PaperItemSnapshot, showAnswers: boolean, options: QuestionUnitOptions,
): ChoiceGroupLayout | null {
  if (!options.look) return null;
  return choiceGroupLayout(snapshot.choices, {
    look: options.look,
    columns: options.columns ?? 2,
    number: options.number ?? 1,
    answerIndices: showAnswers
      ? correctChoiceIndices(snapshot.question_type, snapshot.answer, snapshot.choices.length)
      : [],
  });
}

/** 선지 자리의 단위들 */
function answerAreaUnits(
  snapshot: PaperItemSnapshot, layout: QuestionChoiceLayout, showAnswers: boolean, options: QuestionUnitOptions,
): QuestionUnit[] {
  if (layout.paired || layout.matrix) return [{ kind: 'choices-table' }];
  if (layout.tabulated) return [];
  if (layout.objective) {
    const group = groupLayoutOf(snapshot, showAnswers, options);
    if (group) return [{ kind: 'choice-group', layout: group }];
    return snapshot.choices.map((_, index) => ({ kind: 'choice', index }));
  }
  return showAnswers ? [] : [{ kind: 'blank' }];
}

/**
 * 문항의 단위들.
 * @param snapshot - 문항 스냅샷
 * @param showAnswers - 교사용인가
 * @param options - 디자인(수능형·내신형)과 그때의 단 수·번호. 안 주면 예전 단위 그대로
 * @returns 차례대로의 단위 (첫 칸은 늘 머리)
 */
export function questionUnits(
  snapshot: PaperItemSnapshot, showAnswers: boolean, options: QuestionUnitOptions = {},
): QuestionUnit[] {
  const layout = questionChoiceLayout(snapshot);
  const html = questionStemHtml(snapshot, layout);
  const [head, ...rest] = splitLongLinePieces(stemPieces(html, snapshot.figure_paths));
  return [
    { kind: 'head', html: head?.html ?? '', ...pieceMarks(head) },
    ...rest.map((piece): QuestionUnit => ({ kind: 'stem', html: piece.html, ...pieceMarks(piece) })),
    ...unplacedFigures(html, snapshot.figure_paths).map(({ path }): QuestionUnit => ({ kind: 'figure', path })),
    ...answerAreaUnits(snapshot, layout, showAnswers, options),
    ...(showAnswers ? [{ kind: 'answer' } as const] : []),
  ];
}

/**
 * 범위 안에서 자를 수 있는 경계 — 뒤 조각이 시작하는 단위 번호들.
 *
 * 첫 조각에는 머리 말고 단위 하나가 더 있어야 한다(번호와 발문만 단 바닥에 남기지 않는다). 빈칸·답은 바로 앞
 * 단위에 붙여 둔다 — 빈칸만 다음 단으로 가면 어느 문항의 빈칸인지 알 수 없다.
 * ⚠️ 재는 쪽과 자르는 쪽이 **이 함수 하나**를 써야 후보 번호가 같은 경계를 가리킨다.
 * @param units - 문항의 단위들
 * @param range - 지금 조각의 범위
 * @returns 오름차순 단위 번호들
 */
export function questionCuts(units: readonly QuestionUnit[], range: QuestionRange): number[] {
  const first = range.from + (range.from === 0 ? 2 : 1);
  const cuts: number[] = [];
  for (let k = first; k < range.to; k += 1) {
    if (units[k].kind !== 'blank' && units[k].kind !== 'answer') cuts.push(k);
  }
  return cuts;
}

/**
 * 문항이 **빈 단에도 안 들어갈 때만** 쓰는 경계 — 선지 묶음(수능형·내신형)이 든 문항의 머리 바로 뒤.
 *
 * 머리 뒤에 바로 묶음이 오면(교사용이면 그 뒤 답) `questionCuts` 가 자를 자리를 하나도 못 내 문항이 통째로 줄어 찍혔다
 * (코덱스 13R). 머리 뒤에 발문 조각이 하나 더 있고 그 뒤가 묶음이어도, 묶음 앞 하나뿐인 후보로는 두 조각이 다 안 들어
 * 문항이 통째로 줄었다(코덱스 마지막 라운드 14 — 머리 550 · 묶음 앞 990 에 단 800/950). 평소에는 번호와 발문만 단 바닥에
 * 남기지 않으려 쓰지 않고, 문항이 단보다 클 때만 실제 배치로 검증해 쓴다(`lastResortCuts` — 후보 차례의 맨 나중).
 * 묶음은 디자인에서만 생기므로 기본 디자인은 늘 빈 목록이다.
 * @param units - 문항의 단위들
 * @param range - 지금 조각의 범위
 * @returns 단위 번호들(없으면 빈 배열)
 */
export function questionLastResortCuts(units: readonly QuestionUnit[], range: QuestionRange): number[] {
  const k = range.from + 1;
  if (range.from !== 0 || k >= range.to || units[k].kind === 'blank' || units[k].kind === 'answer') return [];
  return units.slice(k, range.to).some((unit) => unit.kind === 'choice-group') ? [k] : [];
}
