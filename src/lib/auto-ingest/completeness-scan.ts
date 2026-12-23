/**
 * 완성도 근거 세기 — 묶음 응답 **원문**에서, 파서·병합·초안이 버리거나 자를 수 있는 것을 미리 센다(순수 함수, 코덱스 15R).
 *
 * 공용 파서는 잘리거나 짝이 안 맞는 값을 조용히 다듬는다(선지 600자 자르기, 같은 ref 의 뒤엣것 버리기, 묶음 60항목 상한).
 * 다듬은 결과만 보면 무엇이 빠졌는지 모르므로, 같은 원문을 여기서 따로 읽어 '이만큼은 읽었다' 를 남기고 `completeness.ts` 가
 * 파서 결과·완성된 초안과 견준다. 보내지 않은 쪽의 항목은 세지 않고 `unseen` 에 따로 적는다 — 그런 항목은 늘 막는다(코덱스 22·24R). 그림 근거는 파서가 사진 경로에서
 * 항목마다 싣는다(`OcrItem.figure_need`, 코덱스 16R).
 */
import { OCR_CHOICE_MAX } from '@/lib/problem-ocr/constants';
import { codePointLength, int, isRecord, QUESTION_TYPES } from '@/lib/problem-ocr/parse-values';
import type { QuestionType } from '@/types/problem-bank';
import { inEssaySection, problemSlotLabel, slotKeyOf } from './problem-slot';
import { DRAFT_LIMITS } from './types';

/** 한 읽기가 본 문항 하나 */
export interface SlotEvidence {
  /** 자리 열쇠('3' · '서술형 3') */
  slot: string;
  /** 화면 이름('3번' · '서술형 3번') */
  label: string;
  page: number;
  /** 선지 칸 수(빈 칸 포함 — 사진 경로는 못 읽은 칸도 칸으로 낸다) */
  choiceCount: number;
  /** 글자가 있는 선지 칸 수 */
  filledChoices: number;
  /** 상한을 넘어 잘릴 선지가 있다 */
  choiceCut: boolean;
}

/** 보내지 않은 쪽을 적은 항목 — 파서가 버린다. 그 쪽을 본 묶음이 같은 자리를 읽지 않았으면 막는다(코덱스 22R) */
export interface UnseenItem {
  /** 문항 자리 열쇠(번호를 못 읽었거나 지문이면 null — 맞춰 볼 수 없어 늘 막는다) */
  slot: string | null;
  /** 화면 이름 */
  label: string;
}

/** 묶음 하나의 근거 */
export interface BatchEvidence {
  pages: number[];
  /** 번호를 읽은 문항(같은 묶음의 같은 자리도 그대로) */
  problems: SlotEvidence[];
  /** 보낸 쪽의 지문·문항 항목 수(글자까지 똑같은 항목은 하나로) — 파서 결과가 이보다 적으면 무언가 버려졌다 */
  rawItems: number;
  /** 보내지 않은 쪽을 적은 항목(코덱스 22R) */
  unseen: UnseenItem[];
}

/**
 * 빈 근거(응답을 못 읽었을 때).
 * @param pages - 묶음이 본 쪽
 * @returns 빈 근거
 */
export function emptyEvidence(pages: readonly number[]): BatchEvidence {
  return { pages: [...pages], problems: [], rawItems: 0, unseen: [] };
}

function textField(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

/**
 * 문항 원문 하나의 자리 근거(번호를 못 읽었으면 null — 번호 없는 문항은 초안 만들기가 막는다).
 * @param raw - 원문 항목
 * @param page - 항목 쪽
 * @returns 근거
 */
export function slotEvidence(raw: Record<string, unknown>, page: number): SlotEvidence | null {
  const number = int(raw.number);
  if (number === null || number < 1 || number > DRAFT_LIMITS.number) return null;
  const rawType = textField(raw.question_type).trim() as QuestionType;
  const type: QuestionType = QUESTION_TYPES.includes(rawType) ? rawType : '객관식';
  const essay = inEssaySection(type, raw.essay_section === true);
  const choices = Array.isArray(raw.choices) ? raw.choices : [];
  const texts = choices.map((c) => textField(c).trim());
  return {
    slot: slotKeyOf(essay, number),
    label: problemSlotLabel(type, number, raw.essay_section === true),
    page,
    choiceCount: choices.length,
    filledChoices: texts.filter(Boolean).length,
    choiceCut: texts.some((t) => codePointLength(t) > OCR_CHOICE_MAX),
  };
}

/** 보내지 않은 쪽을 적은 항목의 근거 */
function unseenItem(item: Record<string, unknown>, page: number | null): UnseenItem {
  const where = page === null ? '쪽을 모르는' : `${page}쪽`;
  const slot = item.kind === 'problem' ? slotEvidence(item, page ?? 0) : null;
  return slot ? { slot: slot.slot, label: slot.label } : { slot: null, label: `${where} ${item.kind === 'passage' ? '지문' : '번호 없는 문항'}` };
}

/**
 * 묶음 응답 원문의 근거를 센다.
 * @param raw - 모델 응답 원문(JSON 글)
 * @param pages - 이 묶음이 본 쪽
 * @returns 근거(모양이 깨졌으면 빈 근거 — 그때는 파서도 묶음을 버린다)
 */
export function scanBatchEvidence(raw: string, pages: readonly number[]): BatchEvidence {
  const out = emptyEvidence(pages);
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return out; }
  if (!isRecord(parsed) || !Array.isArray(parsed.items)) return out;
  const pageSet = new Set(pages);
  const distinct = new Set<string>();
  for (const item of parsed.items) {
    if (!isRecord(item) || (item.kind !== 'passage' && item.kind !== 'problem')) continue;
    const page = int(item.page);
    if (page === null || !pageSet.has(page)) { out.unseen.push(unseenItem(item, page)); continue; }
    distinct.add(JSON.stringify(item));
    const slot = item.kind === 'problem' ? slotEvidence(item, page) : null;
    if (slot) out.problems.push(slot);
  }
  out.rawItems = distinct.size;
  return out;
}
