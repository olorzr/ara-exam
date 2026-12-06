import { getColumnWidth } from '@/lib/print/constants';
import { LOOK_METRICS, lookIndentPx, type PaperLook } from './paper-look';

/**
 * 수능형·내신형 디자인의 선지 배치 (순수 함수).
 *
 * 시안은 짧은 선지를 **한 줄**(`① ㄱ  ② ㄴ …`)이나 **세 칸**(수능형)으로 놓는다. 화면을 재지 않고 글자 폭을
 * **넉넉하게 어림해** 들어갈 때만 그렇게 놓고, 조금이라도 애매하면 세로로 둔다 — 틀려서 넘치는 것보다
 * 세로 한 줄씩이 낫다(`.a4-col` 은 넘친 글을 자르지 않아 옆 단을 덮는다).
 *
 * 판정은 문항 단위를 만들 때 한 번 하고 **단위에 싣는다**(`question-units.ts` 의 `choice-group`) —
 * 그리는 쪽이 다시 판정하면 재는 쪽과 그리는 쪽이 갈릴 수 있다.
 */

/** 한 단위로 묶어 놓는 선지 배치 — 한 줄 · 세 칸 */
export type ChoiceGroupLayout = 'row' | 'grid';

/** 배치를 정할 때 보는 것 */
export interface ChoiceLayoutContext {
  look: PaperLook;
  /** 문제지 단 수 — 단 폭이 기준 폭이다 */
  columns: 1 | 2;
  /** 문항 번호 — 들여쓰기가 번호 칸 폭을 따라간다 */
  number: number;
  /** 교사용의 정답 선지 자리 — '정답' 꼬리표 폭까지 센다 */
  answerIndices?: readonly number[];
}

/** 세 칸 배치의 칸 수 — CSS `repeat(3, …)` 와 같은 값 */
export const CHOICE_GRID_COLUMNS = 3;

/** 세 칸 배치를 쓰는 선지 수 — 다섯(①②③ / ④⑤)·여섯. 넷이면 ④ 하나만 둘째 줄에 남아 어색하다 */
const GRID_CHOICE_COUNTS = [5, 6];

/**
 * 한 줄 배치의 선지 사이 최소 틈(px) — CSS `.pb-q__choices--row` 의 `column-gap` 과 같은 값.
 * 글 폭을 넉넉히 어림하므로 실제 틈은 이보다 넓다(한글 선지면 10px 남짓부터).
 * 시안의 교사용 1번(`① 1개 … ❸ 3개 [정답] …` 다섯이 한 줄, 틈 약 14px)이 엔진의 단 폭(시안보다 11px 좁다)에서도
 * 한 줄에 놓이는 값이다 — 14px 로 잡았을 때는 '정답' 꼬리표 하나 때문에 교사용만 세 칸·세로로 내려갔다.
 */
export const CHOICE_ROW_GAP_PX = 8;

/** 선지가 이 수 이하면 양 끝으로 벌리지 않고 넓은 틈으로 붙여 놓는다 — CSS `:not(:has(> :nth-child(4)))` 와 같은 경계 */
export const CHOICE_ROW_FEW_MAX = 3;

/** 선지가 셋 이하인 한 줄 배치의 틈(px) — CSS 의 그 규칙 `column-gap` 과 같은 값. 판정도 이 틈으로 잰다(코덱스 3R) */
export const CHOICE_ROW_FEW_GAP_PX = 32;

/** 세 칸 배치의 칸 사이 틈(px) — CSS `column-gap` 과 같은 값 */
export const CHOICE_GRID_GAP_PX = 8;

/** 교사용 '정답' 꼬리표가 차지하는 폭(px) — 10px 두 글자 + 자간 + 안쪽 여백·테두리·왼쪽 틈 */
const ANSWER_TAG_PX = 36;

/**
 * 네모 강조(`<code>`) 하나가 글 폭에 더하는 몫(px) — 테두리 1px × 2 + 좌우 안쪽 여백 2px × 2(problem-paper.css `.pb-sheet code`).
 * 글자만 세면 네모가 많은 선지를 좁게 어림한다(코덱스 1R).
 */
const CODE_BOX_PX = 6;

/** 어림의 안전 계수 — 굵은 글자·글꼴 차이·서브픽셀을 덮는다 */
const WIDTH_SAFETY = 1.08;

/** 세로로 둬야 하는 선지 — 줄바꿈·그림·표·블록 요소가 들었다 */
const BLOCKY_CHOICE = /<(?:br|img|table|p|div|ul|ol|li|blockquote|figure|h[1-6]|hr)\b|data-figure/i;

/**
 * 글자 폭(em) 어림 — 넓게 잡는다. 두 디자인의 실제 글꼴(나눔명조·나눔고딕 + 대체 글꼴)에서 문제 은행의 짧은 선지에
 * 나오는 글자 1,617자를 크롬으로 재서(2026-12-05), 값 × `WIDTH_SAFETY` 가 잰 폭보다 좁은 글자가 없게 맞췄다.
 * 처음엔 ASCII 기호를 모두 0.45 로 잡았는데 나눔명조의 `-` 가 0.64em 이라 `-이-` 다섯이 한 줄로 판정된 뒤 꺾였다.
 */
const EM = {
  wide: 1,
  upper: 0.78,
  wideUpper: 1,
  lower: 0.58,
  wideLower: 0.9,
  digit: 0.62,
  space: 0.34,
  narrowPunct: 0.4,
  punct: 0.45,
  signPunct: 0.68,
} as const;

/** 좁은 ASCII 문장부호 — 잰 폭 0.30~0.42em */
const NARROW_PUNCT = ".,:;'!|`";
/** 괄호·빗금·따옴표 — 잰 폭 0.37~0.43em */
const BRACKET_PUNCT = '()[]{}/\\"';
/** 한 글자 폭에 가까운 ASCII 기호 */
const WIDE_PUNCT = '%@&';
/** 폭이 넓은 영문자 */
const WIDE_UPPER = 'MW';
const WIDE_LOWER = 'mw';
/** ASCII 밖인데 좁은 글자 — 가운뎃점·굽은 따옴표·한 점 줄임표(잰 폭 0.29~0.33em) */
const NARROW_SYMBOLS = new Set([0xb7, 0x2018, 0x2019, 0x201c, 0x201d, 0x2024, 0x2027]);

/** 흔한 HTML 엔티티 — 폭을 셀 글자로 바꾼다 */
const ENTITIES: Record<string, string> = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
};

/**
 * 선지 HTML 을 폭을 셀 글자로 — 태그를 걷고 엔티티를 한 글자로 바꾼다.
 * @param html - 선지 HTML
 * @returns 평문
 */
export function choicePlainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, name: string) => {
      const known = ENTITIES[name.toLowerCase()];
      if (known) return known;
      // 숫자 엔티티·모르는 이름은 넓은 글자 하나로 센다(넉넉하게)
      return name.startsWith('#') ? '가' : match;
    })
    .trim();
}

/** ASCII 글자 하나의 폭(em) */
function asciiEm(char: string, code: number): number {
  if (code >= 0x30 && code <= 0x39) return EM.digit;
  if (code >= 0x41 && code <= 0x5a) return WIDE_UPPER.includes(char) ? EM.wideUpper : EM.upper;
  if (code >= 0x61 && code <= 0x7a) return WIDE_LOWER.includes(char) ? EM.wideLower : EM.lower;
  if (NARROW_PUNCT.includes(char)) return EM.narrowPunct;
  if (BRACKET_PUNCT.includes(char)) return EM.punct;
  if (WIDE_PUNCT.includes(char)) return EM.wide;
  // 나머지 기호(- + = # < > ? ~ $ * ^ _)는 0.55~0.72em 이다
  return EM.signPunct;
}

/** 글자 하나의 폭(em) */
function charEm(char: string): number {
  const code = char.codePointAt(0) ?? 0;
  if (code === 0x20 || code === 0xa0 || code === 0x09) return EM.space;
  if (code < 0x80) return asciiEm(char, code);
  if (NARROW_SYMBOLS.has(code)) return EM.punct;
  // 한글·한자·전각·원문자·화살표·도형·옛한글 자모, 그리고 줄표(—)·곱셈표(×)·장음 부호(ː)·발음 기호 — 한 글자 폭으로 센다
  return EM.wide;
}

/**
 * 글의 폭(em) 어림 — 글자마다 넓게 잡은 값을 더한다.
 * @param text - 평문
 * @returns em 단위 폭
 */
export function estimateTextEm(text: string): number {
  let total = 0;
  for (const char of text) total += charEm(char);
  return total;
}

/** 선지 하나가 한 줄로 차지하는 폭(px) — 기호 칸 + 글 + 네모 테두리·여백 + (정답이면) 꼬리표 */
function choiceWidthPx(html: string, look: PaperLook, isAnswer: boolean): number {
  const { choiceFontPx, glyphCellPx } = LOOK_METRICS[look];
  const text = estimateTextEm(choicePlainText(html)) * choiceFontPx * WIDTH_SAFETY;
  const boxes = (html.match(/<code\b/gi) ?? []).length * CODE_BOX_PX;
  return glyphCellPx + text + boxes + (isAnswer ? ANSWER_TAG_PX : 0);
}

/**
 * 선지를 한 줄·세 칸으로 놓을 수 있는가.
 *
 * - **한 줄**: 모든 선지 폭 + 최소 틈이 선지 자리(단 폭 − 들여쓰기)에 든다
 * - **세 칸**(수능형, 선지 다섯·여섯): 선지 하나하나가 칸 폭에 든다
 * - 그 밖(긴 선지·그림·표·줄바꿈이 든 선지·선지 하나)은 `null` — 예전처럼 세로로, 선지마다 단위 하나
 * @param choices - 선지 HTML (저장된 차례)
 * @param context - 디자인·단 수·번호·정답 자리
 * @returns 묶음 배치 또는 null(세로)
 */
export function choiceGroupLayout(
  choices: readonly string[],
  context: ChoiceLayoutContext,
): ChoiceGroupLayout | null {
  if (choices.length < 2) return null;
  if (choices.some((choice) => BLOCKY_CHOICE.test(choice))) return null;

  const { look, columns, number, answerIndices = [] } = context;
  const available = getColumnWidth(columns) - lookIndentPx(look, number);
  const widths = choices.map((choice, i) => choiceWidthPx(choice, look, answerIndices.includes(i)));

  const rowGap = choices.length <= CHOICE_ROW_FEW_MAX ? CHOICE_ROW_FEW_GAP_PX : CHOICE_ROW_GAP_PX;
  const rowNeed = widths.reduce((sum, width) => sum + width, 0) + rowGap * (choices.length - 1);
  if (rowNeed <= available) return 'row';

  if (!LOOK_METRICS[look].allowsGrid || !GRID_CHOICE_COUNTS.includes(choices.length)) return null;
  const cell = (available - CHOICE_GRID_GAP_PX * (CHOICE_GRID_COLUMNS - 1)) / CHOICE_GRID_COLUMNS;
  return widths.every((width) => width <= cell) ? 'grid' : null;
}
