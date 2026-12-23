import type { AutoIngestWarning } from './types';

/** 관문이 낸 것이 아닌 것 — 테스트가 교정을 안 돌려 늘 붙는 알림과 합치기의 메모 */
const NOT_GATE: ReadonlySet<string> = new Set(['proof_unavailable', 'ocr_note']);

/**
 * 선생님이 봐야 하는 경고(참고 빼고) — 관문 테스트가 '조용히 지나가지 않았는가' 를 본다. 막는지는 보지 않는다(원장님 결정 2026-12-23).
 * @param warnings - 경고
 * @returns 관문이 낸 확인·막음 단계만
 */
export function spotWarnings(warnings: readonly AutoIngestWarning[]): AutoIngestWarning[] {
  return warnings.filter((w) => w.level !== 'info' && !NOT_GATE.has(w.code));
}
