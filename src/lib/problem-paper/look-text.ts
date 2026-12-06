import type { LookComposition } from './look-composition';

/**
 * 수능형·내신형 디자인의 머리글·바닥글·안내에 찍는 글 (순수 함수).
 *
 * 그리는 부품(`components/problem-paper/look/`)은 모양만 맡고, 무엇을 찍을지는 여기서 정한다 — 같은 글이 머리글과
 * 바닥글에 따로 적혀 한쪽만 바뀌는 일을 막는다.
 */

/** 인쇄 판 — 학생용 문제지 · 교사용 · 답지 */
export type LookEdition = 'student' | 'teacher' | 'key';

/** 학원 이름 */
export const LOOK_ACADEMY_NAME = '아라국어논술';

/** 인쇄물 이름표 — 머리글 윗줄과 바닥글 왼쪽 */
export const LOOK_BANK_NAME = `${LOOK_ACADEMY_NAME} 문제은행`;

/** 판 이름 — 학생용은 따로 적지 않는다 */
export const LOOK_EDITION_LABELS: Record<Exclude<LookEdition, 'student'>, string> = {
  teacher: '교사용',
  key: '답지',
};

/** 판 아래 한 줄 — 무엇이 실렸는지와 학생에게 나눠 주지 말라는 말 */
export const LOOK_EDITION_NOTES: Record<Exclude<LookEdition, 'student'>, string> = {
  teacher: '정답 및 해설 수록 · 학생 배포 금지',
  key: '빠른 정답 · 해설 수록 · 학생 배포 금지',
};

/**
 * 바닥글 왼쪽·둘째 쪽 머리의 이름표 — 교사용·답지는 판 이름을 붙인다.
 * @param edition - 인쇄 판
 * @returns `아라국어논술 문제은행 · 교사용` 꼴
 */
export function lookBrandLine(edition: LookEdition): string {
  return edition === 'student' ? LOOK_BANK_NAME : `${LOOK_BANK_NAME} · ${LOOK_EDITION_LABELS[edition]}`;
}

/**
 * 수능형 첫 쪽 머리의 윗줄 — 학년도를 모르면 이름표만.
 * @param year - `coverYearOf` 의 값('2026' 또는 빈 글자)
 * @returns `2026학년도 아라국어논술 문제은행`
 */
export function lookOrgLine(year: string): string {
  return year ? `${year}학년도 ${LOOK_BANK_NAME}` : LOOK_BANK_NAME;
}

/**
 * 쪽 수 한 줄 — 바닥글 오른쪽.
 * @param page - 이 쪽 번호
 * @param total - 전체 쪽 수
 * @returns `4쪽 중 1쪽`
 */
export function lookPageCountText(page: number, total: number): string {
  return `${total}쪽 중 ${page}쪽`;
}

/** 내신형 쪽 아래의 '계속' 글 */
export const LOOK_CONTINUE_TEXT = '<다음 면에 계속>';

/**
 * 내신형 쪽 아래의 '계속' 글 — 마지막 쪽만 비운다.
 *
 * ⚠️ 시안의 '<뒷면에 계속>'(홀수 쪽)은 쓰지 않는다 — 다음 쪽이 종이 뒷면인지는 인쇄 창의 양면·단면, 중철, 앞표지,
 *    문서 앞에 찍히는 안내에 달렸고 화면은 그것을 다 알 수 없다. 늘 맞는 글 하나로 둔다(코덱스 1~3R). 판마다 같은 글이라
 *    인쇄 직전에 바닥글이 바뀌어 새 글꼴 조각을 청할 일도 없다
 * @param page - 이 쪽 번호(1부터)
 * @param total - 전체 쪽 수
 * @returns 찍을 글 또는 빈 글자
 */
export function lookContinueText(page: number, total: number): string {
  return page >= total ? '' : LOOK_CONTINUE_TEXT;
}

/** OMR 채점 문제지의 답안지 안내에 쓰는 값 */
export interface LookOmrInfo {
  /** 카드 이름(예: MC90A) */
  cardName: string;
  /** 학생이 받을 답안지 장 수 */
  sheets: number;
  /** 답안지 한 장의 문항 칸 수 */
  perSheet: number;
}

/** OMR 답안지에 표시하라는 문장 — 장 수가 둘 이상이면 몇 장인지 밝힌다 */
function omrMarkSentence(omr: LookOmrInfo): string {
  const sheets = omr.sheets > 1 ? ` ${omr.sheets}장` : '';
  return `객관식 답은 OMR 답안지(${omr.cardName})${sheets}에 표시하시오.`;
}

/** 답이 여러 개인 문항 안내 */
const OMR_MULTI_SENTENCE = '답이 여러 개인 문항은 해당 번호를 모두 표시하시오.';

/** 답안지가 여러 장일 때의 안내 — 장마다 1번 칸부터 다시 쓴다 */
function omrNextSheetSentence(omr: LookOmrInfo): string {
  return `${omr.perSheet}문항마다 새 답안지의 1번 칸부터 표시하시오.`;
}

/** OMR 안내 줄 — 안내 상자 두 벌이 같은 문장을 쓴다 */
function omrLines(omr: LookOmrInfo, lead = ''): string[] {
  const lines = [`${lead}${omrMarkSentence(omr)} ${OMR_MULTI_SENTENCE}`];
  if (omr.sheets > 1) lines.push(omrNextSheetSentence(omr));
  return lines;
}

/**
 * 수능형 유의 사항 — 배점 줄은 싣지 않는다(2026-12-05 원장 결정). OMR 문제지면 그 자리에 답안지 안내.
 * @param omr - OMR 채점 문제지의 답안지 정보 (아니면 null)
 * @returns 줄마다 한 문장 묶음(말머리 기호 없이)
 */
export function examNoticeLines(omr?: LookOmrInfo | null): string[] {
  const lines = ['문제지의 해당란에 성명과 수험 번호를 쓰시오.'];
  if (omr) lines.push(...omrLines(omr));
  return lines;
}

/** 답하는 방법 — 구성에 따라 '고르시오'·'쓰시오' */
function answerVerb(composition: LookComposition): string {
  if (composition.written === 0) return '답을 고르시오.';
  if (composition.objective === 0) return '답을 쓰시오.';
  return '답을 고르거나 쓰시오.';
}

/**
 * 내신형 안내 상자의 ※ 줄.
 *
 * 첫 줄의 면 수는 **재기 전에는 모른다** — 그때는 면 수 없이 같은 한 줄을 찍는다(줄 수가 바뀌지 않게).
 * @param composition - 문항 구성
 * @param pageCount - 내용이 있는 쪽 수 (아직 모르면 null)
 * @param omr - OMR 채점 문제지의 답안지 정보 (아니면 null)
 * @returns 줄마다 한 문장 묶음(※ 없이)
 */
export function schoolNoticeLines(
  composition: LookComposition,
  pageCount: number | null,
  omr?: LookOmrInfo | null,
): string[] {
  const where = pageCount ? `문제지 ${pageCount}면에` : '문제지에';
  const check = `${where} ${composition.total}개의 문항이 있는지 확인하시오.`;
  if (omr && composition.objective > 0) return [check, ...omrLines(omr, '이름을 쓴 뒤 ')];
  return [check, `이름을 쓴 뒤 ${answerVerb(composition)}`];
}

/**
 * 내신형 머리 표의 문항 범위 칸.
 * @param total - 전체 문항 수
 * @returns `[1번~20번, 20문항]` — 한 문항이면 범위 없이 문항 수만
 */
export function lookRangeParts(total: number): string[] {
  return total > 1 ? [`1번~${total}번`, `${total}문항`] : [`${total}문항`];
}

/**
 * 내용이 있는 쪽 수 — 블록이 놓인 가장 뒤 쪽까지 센다. 중철의 채움 빈 쪽은 블록이 없어 세지 않는다
 * (내신형 안내의 '문제지 P면에' 가 쓴다).
 * @param blockPages - 블록마다 놓인 쪽(0부터, 어느 쪽에도 없으면 -1) — `A4LayoutInfo.blockPages`
 * @returns 쪽 수. 놓인 블록이 없으면 null
 */
export function lookContentPages(blockPages: readonly number[]): number | null {
  const last = blockPages.reduce((max, page) => Math.max(max, page), -1);
  return last < 0 ? null : last + 1;
}
