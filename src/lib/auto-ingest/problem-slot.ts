/**
 * 문항 자리 — 서술형(서답형) 구역은 은행·적재기가 번호를 따로 센다.
 * 그래서 같은 시험에 객관식 1번과 서술형 1번이 함께 있을 수 있고, 문항을 가리킬 때는 (구역, 번호)를 쓴다.
 * 열쇠 글자는 sql/145 auto_ingest_slot_key 의 answerSources 열쇠('서술형 N' / 'N')와 같다.
 *
 * 구역은 **유형과 따로** 든다(코덱스 12R): 서답형 구역이 번호를 1부터 다시 세면 그 구역의 단답형(주관식) 1번이 객관식 1번과
 * 같은 자리가 되어 한쪽이 빠졌다. 문항의 `essaySection`(전사의 `essay_section`)이 참이면 유형과 상관없이 서술형 구역이고,
 * 칸이 없으면(옛 초안·옛 응답) 예전처럼 유형이 서술형일 때만 — 구역이 하나뿐인 보통 시험의 열쇠는 그대로다.
 */
import type { DraftQuestionType } from './types';

/** 서술형 구역의 머리 글자 */
export const ESSAY_SECTION = '서술형';

/**
 * 서술형(서답형) 구역의 문항인가.
 * @param type - 문항 유형
 * @param essaySection - 인쇄된 구역 표시(없으면 유형으로 정한다)
 * @returns 서술형 구역이면 true
 */
export function inEssaySection(type: string, essaySection: boolean | undefined): boolean {
  return type === ESSAY_SECTION || essaySection === true;
}

/**
 * 구역 표시로 자리 열쇠를 만든다.
 * @param essay - 서술형 구역인가
 * @param number - 문항 번호
 * @returns 자리 열쇠
 */
export function slotKeyOf(essay: boolean, number: number): string {
  return essay ? `${ESSAY_SECTION} ${number}` : String(number);
}

/**
 * 문항 자리 열쇠.
 * @param type - 문항 유형
 * @param number - 문항 번호
 * @param essaySection - 인쇄된 구역 표시(옛 초안은 undefined — 일부러 필수 인자로 둬 부르는 곳이 빠뜨리지 않게)
 * @returns 서술형 구역이면 '서술형 N', 아니면 'N'
 */
export function problemSlotKey(type: DraftQuestionType, number: number, essaySection: boolean | undefined): string {
  return slotKeyOf(inEssaySection(type, essaySection), number);
}

/**
 * 사람이 읽는 문항 이름.
 * @param type - 문항 유형
 * @param number - 문항 번호
 * @param essaySection - 인쇄된 구역 표시
 * @returns '서술형 N번' / 'N번'
 */
export function problemSlotLabel(type: DraftQuestionType, number: number, essaySection: boolean | undefined): string {
  return `${problemSlotKey(type, number, essaySection)}번`;
}
