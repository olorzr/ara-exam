/**
 * 경고 줄이기(순수 함수) — 같은 말을 두 번 하거나, 이미 정답 칸으로 알린 것을 되풀이하는 전사 메모를 조용히 한다.
 * 경고가 너무 많으면 선생님이 진짜 확인할 곳을 못 본다. 지우는 것은 **다른 경고가 같은 것을 이미 말할 때뿐**이다.
 */
import type { AutoIngestWarning } from './types';

/** 선지 수를 이미 말한 경고 */
const CHOICE_CODES: ReadonlySet<string> = new Set(['choices_unread', 'choice_count']);
/** 메모 **전체가** 선지 수 이야기(verify-structure 의 글)일 때만 — 뒤에 다른 말('<보기> 끝줄이 잘렸어요')이 붙었으면 남긴다 */
const CHOICE_NOTE_RE = /^(?:(?:객관식인데 선지를 하나도 읽지 못했어요|선지를 \d+개만 읽었어요)\.?(?:\s*원본과 맞춰 채워 주세요\.?)?|선지가 \d+개예요\.?(?:\s*이 시험지는 보통 \d+개라 빠졌을 수 있어요\.?)?)\s*$/u;
/** 메모 **전체가** 빠진 번호 이야기일 때만 — 뒤에 다른 말('5번 끝의 조건이 찢어졌어요')이 붙었으면 남긴다 */
const GAP_NOTE_RE = /^([\d,\s]+)번이 안 보여요\.?(?:\s*그 문항을 못 읽었는지 원본과 맞춰 봐 주세요\.?)?\s*$/u;
const numbersIn = (text: string): string[] => text.match(/\d+/g) ?? [];
/** 학생이 표시한 답을 못 읽었다는 메모 — 그 정답은 비어 있고 문항마다 따로 알린다 */
const MARK_NOTE_RE = /학생(?:이|의)|채점 표시/u;
/** 표시가 시험지 글을 가렸다는 말 — 낮추지 않는다 */
const HIDDEN_TEXT_RE = /가려|가리|겹쳐|안 보|조건|찢/u;

function echoes(w: AutoIngestWarning, all: readonly AutoIngestWarning[]): boolean {
  if (w.code !== 'ocr_note') return false;
  const gap = GAP_NOTE_RE.exec(w.message);
  if (gap) {
    // number_gap 이 **그 번호를** 말했을 때만 되풀이다 — 서술형 구역의 번호는 다른 자리다
    const said = new Set(all.filter((o) => o.code === 'number_gap').flatMap((o) => numbersIn(o.message.replace(/서술형 \d+/gu, ''))));
    return numbersIn(gap[1]).every((n) => said.has(n));
  }
  return w.target?.id !== undefined && CHOICE_NOTE_RE.test(w.message)
    && all.some((o) => CHOICE_CODES.has(o.code) && o.target?.id === w.target?.id);
}

/**
 * 되풀이하는 메모를 빼고, 학생 표시 메모는 '참고' 로 낮춘다.
 * @param warnings - 대상을 맞춘 경고
 * @returns 줄인 경고
 */
export function quietNotes(warnings: readonly AutoIngestWarning[]): AutoIngestWarning[] {
  return warnings.filter((w) => !echoes(w, warnings))
    .map((w) => (w.code === 'ocr_note' && MARK_NOTE_RE.test(w.message) && !HIDDEN_TEXT_RE.test(w.message) ? { ...w, level: 'info' as const } : w));
}
