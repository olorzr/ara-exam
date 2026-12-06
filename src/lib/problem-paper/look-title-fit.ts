import { estimateTextEm } from './choice-layout';
import type { PaperLook } from './paper-look';

/**
 * 수능형·내신형 머리글의 제목 크기 (순수 함수).
 *
 * 시안의 제목은 다섯 글자 안팎('소리의 길이')이라 아주 크다(수능형 48px · 자간 12px). 실제 문제지 제목은 서른 글자도
 * 흔해서 그대로면 여러 줄로 꺾이거나 칸을 넘는다. 화면을 재지 않고 글자 폭을 어림해 **들어가는 가장 큰 단계**를 고른다.
 */

/** 제목 한 줄의 모양 */
export interface LookTitleFit {
  /** 글자 크기(px) */
  fontPx: number;
  /** 자간(px) */
  letterSpacingPx: number;
  /**
   * 넓은 제목인가.
   * - 수능형: 양 귀퉁이 상자(교시 · 점수/교사용/답지)와 겹칠 폭이라 제목을 그 아래로 내린다
   * - 내신형: 가장 작은 단계로도 한 줄에 안 들어 칸 안에서 줄을 바꾼다
   */
  wide: boolean;
}

/** 단계 — [글자 크기, 자간]. 앞에서부터 들어가는 첫 단계를 쓴다 */
const TITLE_STEPS: Record<PaperLook, readonly (readonly [number, number])[]> = {
  exam: [[48, 12], [40, 8], [34, 6], [28, 4], [24, 2], [20, 1]],
  school: [[19, 3], [17, 2], [15, 1], [13, 0]],
};

/**
 * 제목이 들어가야 하는 폭(px).
 * 수능형은 본문 폭(679.7px)에서 양옆 숨을 뺀 값, 내신형은 머리 표의 제목 칸(약 237.7px)에서 안쪽 여백을 뺀 값이다.
 */
const TITLE_FIT_WIDTH_PX: Record<PaperLook, number> = { exam: 640, school: 222 };

/**
 * 수능형에서 이 폭을 넘으면 귀퉁이 상자와 겹친다 — 가운데 정렬한 제목의 오른쪽 끝이 점수 상자(왼쪽 끝 ≈ 546px)에 닿는
 * 폭이 약 410px 이다.
 */
const EXAM_CORNER_CLEAR_PX = 400;

/** 어림의 안전 계수 — 굵은 글자·글꼴 차이 */
const TITLE_WIDTH_SAFETY = 1.06;

/**
 * 제목 한 줄의 폭(px) 어림.
 * @param title - 제목
 * @param fontPx - 글자 크기
 * @param letterSpacingPx - 자간 (글자마다 뒤에 붙는다)
 * @returns 폭
 */
export function lookTitleWidthPx(title: string, fontPx: number, letterSpacingPx: number): number {
  const text = title.trim();
  return estimateTextEm(text) * fontPx * TITLE_WIDTH_SAFETY + letterSpacingPx * [...text].length;
}

/**
 * 제목에 맞는 크기 단계를 고른다.
 * @param look - 디자인
 * @param title - 문제지 제목
 * @returns 글자 크기·자간·넓은 제목 여부
 */
export function fitLookTitle(look: PaperLook, title: string): LookTitleFit {
  const steps = TITLE_STEPS[look];
  const fits = steps.find(([font, spacing]) => lookTitleWidthPx(title, font, spacing) <= TITLE_FIT_WIDTH_PX[look]);
  const [fontPx, letterSpacingPx] = fits ?? steps[steps.length - 1];
  if (look === 'school') return { fontPx, letterSpacingPx, wide: !fits };
  return { fontPx, letterSpacingPx, wide: lookTitleWidthPx(title, fontPx, letterSpacingPx) > EXAM_CORNER_CLEAR_PX };
}
