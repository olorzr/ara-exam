import type { PaperItemSnapshot } from '@/types/problem-bank';

/**
 * 수능형·내신형 머리글과 안내에 적는 문항 구성 (순수 함수).
 *
 * 시안은 '오지선다형 20문항' 이지만 문제 은행 문제지는 선지가 넷인 문항·서술형이 섞인다. 사실과 다른 말을 찍지 않게
 * 담긴 문항을 보고 이름을 고른다.
 */

/** 문항 구성 */
export interface LookComposition {
  /** 전체 문항 수 */
  total: number;
  /** 객관식 문항 수 */
  objective: number;
  /** 주관식·서술형 문항 수 */
  written: number;
  /** 유형 이름 — 머리 표의 칸('오지선다형' · '선택형' · '선택·서답형' · '서답형') */
  kindLabel: string;
  /** 구성 한 줄 — 안내 상자('오지선다형 20문항' · '선택형 17 · 서답형 3') */
  summary: string;
}

/** 오지선다의 선지 수 */
const FIVE_CHOICES = 5;

const LABEL_FIVE = '오지선다형';
const LABEL_OBJECTIVE = '선택형';
const LABEL_WRITTEN = '서답형';

/** 객관식만일 때의 이름 — 전부 선지가 다섯이어야 '오지선다형' 이다 */
function objectiveLabel(items: readonly Pick<PaperItemSnapshot, 'question_type' | 'choices'>[]): string {
  const allFive = items.every((item) => item.question_type !== '객관식' || item.choices.length === FIVE_CHOICES);
  return allFive ? LABEL_FIVE : LABEL_OBJECTIVE;
}

/**
 * 담긴 문항의 구성.
 * @param items - 문제지 항목
 * @returns 문항 수와 머리글·안내에 적을 이름
 */
export function lookCompositionOf(
  items: readonly Pick<PaperItemSnapshot, 'question_type' | 'choices'>[],
): LookComposition {
  const total = items.length;
  const objective = items.filter((item) => item.question_type === '객관식').length;
  const written = total - objective;
  if (written === 0) {
    const kindLabel = objectiveLabel(items);
    return { total, objective, written, kindLabel, summary: `${kindLabel} ${total}문항` };
  }
  if (objective === 0) {
    return { total, objective, written, kindLabel: LABEL_WRITTEN, summary: `${LABEL_WRITTEN} ${total}문항` };
  }
  return {
    total, objective, written,
    kindLabel: `선택·${LABEL_WRITTEN}`,
    summary: `${LABEL_OBJECTIVE} ${objective} · ${LABEL_WRITTEN} ${written}`,
  };
}
