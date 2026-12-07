import type { PaperSettings } from '@/types/problem-bank';
import { normalizeOmrCard } from '@/lib/problem-paper/omr-card-advice';

/**
 * 문제지 인쇄 설정 (순수 함수).
 *
 * DB 의 `create_problem_paper` RPC 가 저장 직전에 **같은 화이트리스트로 재조립**한다.
 * 여기서만 걸러도 RPC 직접 호출을 막지 못하고, RPC 에서만 걸러도 화면이 잘못된 값을
 * 들고 있게 되므로 양쪽 다 필요하다.
 */

/**
 * 기본값 — 2단이 A4 를 가장 덜 쓴다.
 * `showScore` 는 더 이상 쓰지 않는다(배점을 인쇄하지 않는다). RPC 화이트리스트가
 * 이 키를 계속 조립하므로 자리만 남기고 false 로 둔다.
 * `showSource` 는 **기본 표시**다(2026-09-19, 사용자 결정) — 문항마다 출처를 찍는 것이
 * 보통이고 숨기는 쪽이 선택이다. 키 이름은 저장된 문제지·RPC 화이트리스트가 쓰는
 * `showSource` 그대로 두고, 툴바가 '출처 숨기기' 로 뒤집어 보여 준다.
 */
export const DEFAULT_PAPER_SETTINGS: PaperSettings = {
  columns: 2,
  showScore: false,
  showSource: true,
  omr: false,
};

/**
 * 저장된 jsonb 를 화면이 믿을 수 있는 설정으로 바꾼다.
 * @param raw - DB 에서 읽은 값 (모양을 믿을 수 없다)
 * @returns 기본값으로 채운 설정
 */
export function normalizePaperSettings(raw: unknown): PaperSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...DEFAULT_PAPER_SETTINGS };
  const value = raw as Record<string, unknown>;
  const omr = value.omr === true;
  // sql/122 와 1:1 — OMR 문제지이고 모양이 맞을 때만 카드를 둔다. 없으면 키도 없다(옛 문제지 모양 그대로)
  const omrCard = omr ? normalizeOmrCard(value.omrCard) : null;
  return {
    columns: value.columns === 1 ? 1 : 2,
    // 옛 문제지에 true 로 저장돼 있어도 인쇄에는 쓰지 않는다(렌더러가 보지 않는다)
    showScore: value.showScore === true,
    // 저장된 불리언이 이긴다 — 기본이 '표시' 로 바뀌었어도 출처 없이 만든 옛 문제지는
    // 그대로 출처 없이 인쇄돼야 한다. 없거나 이상한 값일 때만 기본으로 채운다
    showSource: typeof value.showSource === 'boolean'
      ? value.showSource
      : DEFAULT_PAPER_SETTINGS.showSource,
    // 불리언 true 일 때만 켠다 — RPC(sql/54)의 `jsonb_typeof(...) = 'boolean'` 과 1:1 거울.
    // 옛 문제지(키 없음)가 OMR 문제지로 읽히면 성적 등록 단추가 뜨고 인쇄물에 답안지 안내가 붙는다
    omr,
    ...(omrCard ? { omrCard } : {}),
  };
}

/**
 * 지문이 길면 2단 칸(≈328px)에서 읽기 어렵다 — 1단을 권한다.
 *
 * 강제하지 않고 **권하기만** 하는 이유: 선생님이 종이 수를 우선할 수 있고,
 * 인쇄 엔진이 지문을 문단 단위로 쪼개 흘려 주므로 2단에서도 내용이 잘리지는 않는다.
 * @param longestPassageChars - 가장 긴 지문의 글자 수
 * @returns 1단을 권하면 true
 */
export function suggestsSingleColumn(longestPassageChars: number): boolean {
  return longestPassageChars >= SINGLE_COLUMN_HINT_CHARS;
}

/** 이 글자 수를 넘는 지문이 있으면 1단을 권한다(개념지의 300자 기준보다 넉넉하다) */
export const SINGLE_COLUMN_HINT_CHARS = 900;
