/**
 * 문제지 OMR 카드 — 모양 검사 · 고를 수 있는 카드 · 문항 수에 맞는 추천 (순수 함수).
 *
 * 원장님(2026-12-05): "문제은행에서 선생님들이 만든 문제는 다 OMR 이 가능한데, 문제 수에 맞게 OMR 용지를
 * 추천해 주면 좋겠어(지금 있는 것 기준으로)". 카드는 관리자센터 `public.omr_templates` 의 행이고, 고른 카드는
 * 문제지 설정에 스냅샷(`PaperOmrCard`)으로 굳는다(sql/122). 발신 라우트가 그 id 를 성적 등록에 실어 보내면
 * 관리자센터 `register_problem_paper_exam`(mig639)이 시험에 붙이고 스캔이 그 카드로 읽는다.
 */

import { omrLayoutUsable } from './omr-layout-usable';

/** 문제지에 굳힌 카드 — 인쇄 안내·장 수·성적 등록이 이 값을 쓴다 */
export interface PaperOmrCard {
  /** 관리자센터 양식 id(uuid, 소문자) */
  id: string;
  /** 인쇄 안내와 보기 화면에 찍는 이름 */
  name: string;
  /** 카드 한 장의 객관식 칸 수 */
  perSheet: number;
}

/** 목록에 보이는 카드 하나 */
export interface OmrCardOption extends PaperOmrCard {
  /** 추천 후보인가 — 90A 같은 기성 용지는 직접 고를 수만 있다 */
  advisable: boolean;
}

/** 카드가 없는 옛 문제지·카드를 못 읽었을 때의 용지 */
export const LEGACY_OMR_CARD_NAME = '90A';
/** 기성 90A 양식의 code — 추천은 안 하지만 목록에는 남긴다(종이를 다 쓸 때까지) */
export const LEGACY_OMR_CODE = 'MC90A';
/** 고를 수 있는 보기 칸 수 — 문제지 객관식은 ①~⑤ 다 */
const REQUIRED_OPTIONS = 5;
/** 이름·칸 수 상한 — sql/122 `paper_omr_card_normalized` 와 같은 값 */
const NAME_MAX = 60;
const PER_SHEET_MAX = 200;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * 저장된 카드 값을 믿을 수 있는 모양으로 — 맞지 않으면 null.
 *
 * ⚠️ sql/122 `exam.paper_omr_card_normalized` 와 **1:1 거울**이다(id 소문자 uuid · 이름 앞뒤 공백 걷고 1~60자 ·
 *    칸 수 1~200 정수). 한쪽만 바꾸면 화면이 믿은 카드를 DB 가 버리거나 그 반대가 된다.
 * @param raw - settings.omrCard (모양을 믿을 수 없다)
 */
export function normalizeOmrCard(raw: unknown): PaperOmrCard | null {
  if (!isRecord(raw)) return null;
  const { id, name, perSheet } = raw;
  if (typeof id !== 'string' || typeof name !== 'string' || typeof perSheet !== 'number') return null;
  const lowered = id.toLowerCase();
  if (!UUID_RE.test(lowered)) return null;
  // SQL btrim 은 띄어쓰기(U+0020)만 걷는다 — String.trim 은 탭·줄바꿈·NBSP 까지 걷어 거울이 갈린다
  const trimmed = name.replace(/^ +| +$/g, '');
  if (trimmed.length < 1 || [...trimmed].length > NAME_MAX) return null;
  if (!Number.isInteger(perSheet) || perSheet < 1 || perSheet > PER_SHEET_MAX) return null;
  return { id: lowered, name: trimmed, perSheet };
}

/** `public.omr_templates` 에서 읽는 칸 */
export interface OmrTemplateRow {
  id: string;
  code: string | null;
  name: string;
  sort_order: number | null;
  layout: unknown;
  layout_version: number | null;
  generated_spec: unknown;
  file_url: string | null;
}

/**
 * 스캔에 쓸 수 있는 양식이면 한 장의 칸 수, 아니면 null — 좌표 판정은 mig639 거울(`omrLayoutUsable`)이라
 * 여기서 고른 카드를 성적 등록이 '못 쓰는 양식' 으로 거절하지 않는다(코덱스 1R).
 * 성적 등록 라우트도 이 값으로 문제지에 굳힌 칸 수가 지금 양식과 같은지 본다(코덱스 3R).
 * @param row - 양식 행
 */
export function omrTemplateCapacity(row: OmrTemplateRow): number | null {
  if ((row.layout_version ?? 0) < 1 || !omrLayoutUsable(row.layout) || !isRecord(row.layout)) return null;
  const answers = row.layout.answer_grid;
  const questions = isRecord(answers) ? answers.questions : null;
  if (typeof questions !== 'number' || !Number.isInteger(questions) || questions > PER_SHEET_MAX) return null;
  return questions;
}

/**
 * 추천 후보 — 생성기가 만든 객관식 전용·출결번호 카드(신입생 테스트용·주관식 카드·옛 업체 양식은 뺀다).
 * 인쇄된 칸 수(`mc`)가 인식 좌표의 칸 수와 같아야 한다 — 생성 카드는 mig601 이 좌표를 잠가 어긋날 수 없지만,
 * 어긋나면 학생 종이에 없는 칸을 스캐너가 찾는다(코덱스 7R, 잠금이 풀린 경우의 방어)
 */
function advisableSpec(spec: unknown, perSheet: number): boolean {
  if (!isRecord(spec)) return false;
  return spec.kind === 'omr-card' && spec.subjective === 0 && spec.studentNumber === true
    && spec.options === REQUIRED_OPTIONS && spec.mc === perSheet;
}

/**
 * 인식 좌표의 보기 칸도 정확히 다섯인가 — 생성 정보는 다섯이어도 관리자센터 보정에서 여섯으로 바뀌면 스캐너는 여섯째
 * 칸을 찾는다(코덱스 3R). 좌표 검사(`omrLayoutUsable`)는 다섯 이상이라 추천 후보만 따로 좁힌다
 */
function fiveChoiceLayout(layout: unknown): boolean {
  if (!isRecord(layout) || !isRecord(layout.answer_grid)) return false;
  return layout.answer_grid.options === REQUIRED_OPTIONS;
}

/**
 * 양식 행 → 고를 수 있는 카드(관리자센터 차례 그대로).
 *
 * 추천 후보 카드와 기성 90A(`MC90A`, 직접 고르기 전용)만 남긴다. 신입생 테스트용(출결번호 칸 없음 — 스캔해도
 * 학생을 못 찾는다)·객관식+주관식 카드(주관식은 검수 화면에서 채점한다)·옛 레벨테스트 양식은 목록에도 없다.
 * @param rows - 양식 행
 */
export function toOmrCardOptions(rows: readonly OmrTemplateRow[]): OmrCardOption[] {
  const sorted = [...rows].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name, 'ko'));
  const options: OmrCardOption[] = [];
  for (const row of sorted) {
    const perSheet = omrTemplateCapacity(row);
    if (perSheet === null) continue;
    // 90A 는 생성 정보가 어떻든 '직접 고르기 전용' 이다 — 코드가 먼저다(코덱스 1R)
    const legacy = row.code === LEGACY_OMR_CODE;
    const advisable = !legacy && advisableSpec(row.generated_spec, perSheet) && fiveChoiceLayout(row.layout);
    if (!advisable && !legacy) continue;
    const card = normalizeOmrCard({ id: row.id, name: row.name, perSheet });
    if (card) options.push({ ...card, advisable });
  }
  return options;
}

/** 추천 결과 */
export interface OmrCardAdvice {
  card: OmrCardOption;
  sheets: number;
}

/**
 * 객관식 마지막 번호에 맞는 카드 — 장 수가 가장 적고, 그중 칸이 가장 작은 카드.
 *
 * 기준은 **버블로 채점하는 마지막 번호**다(문제지 번호 = 답안지 칸 번호, 스캔 쪽 `lastBubbledQuestion` 과 같다).
 * 28번까지면 '객관식 30' 한 장, 120번이면 '객관식 60' 두 장. 객관식이 없거나 후보가 없으면 null.
 * @param options - `toOmrCardOptions` 결과
 * @param lastObjectiveNo - `buildOmrAnswerKey(...).lastObjectiveNo`
 */
export function adviseOmrCard(options: readonly OmrCardOption[], lastObjectiveNo: number): OmrCardAdvice | null {
  if (!Number.isInteger(lastObjectiveNo) || lastObjectiveNo < 1) return null;
  let best: OmrCardAdvice | null = null;
  for (const card of options) {
    if (!card.advisable) continue;
    const sheets = Math.ceil(lastObjectiveNo / card.perSheet);
    if (!best || sheets < best.sheets || (sheets === best.sheets && card.perSheet < best.card.perSheet)) {
      best = { card, sheets };
    }
  }
  return best;
}

/**
 * 이 카드로 몇 장 쓰는가.
 * @param perSheet - 카드 한 장의 칸 수
 * @param lastObjectiveNo - 객관식 마지막 번호
 */
export function omrCardSheets(perSheet: number, lastObjectiveNo: number): number {
  if (!Number.isInteger(lastObjectiveNo) || lastObjectiveNo < 1 || perSheet < 1) return 0;
  return Math.ceil(lastObjectiveNo / perSheet);
}

/**
 * 추천 근거 한 줄 — "객관식이 28번까지라 '객관식 30' 한 장이면 돼요".
 * @param advice - `adviseOmrCard` 결과
 * @param lastObjectiveNo - 객관식 마지막 번호
 */
export function describeOmrAdvice(advice: OmrCardAdvice, lastObjectiveNo: number): string {
  const amount = advice.sheets === 1 ? '한 장이면 돼요' : `${advice.sheets}장이 필요해요`;
  return `객관식이 ${lastObjectiveNo}번까지라 '${advice.card.name}' ${amount}`;
}

/**
 * 카드 스냅샷만 떼어 낸다(목록 칸 `advisable` 은 저장하지 않는다).
 * @param option - 고른 카드
 */
export function toPaperOmrCard(option: PaperOmrCard): PaperOmrCard {
  return { id: option.id, name: option.name, perSheet: option.perSheet };
}
