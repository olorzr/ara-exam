import type { BookEdition, BookLayoutInput } from './settings';

/**
 * 인쇄 모양 개정 번호 — 문제지 인쇄 CSS·블록 조립이 **쪽 수를 바꾸게** 고쳐지면 하나 올린다.
 *
 * 구성 지문은 책·장 설정만 보므로, 글자 크기나 지문 그리는 법이 바뀌어도 지문이 같아 옛 쪽 수가 '최신' 으로
 * 남고 책등이 **조용히** 틀린다. 이 번호가 지문에 들어가 있어 올리는 순간 모든 책이 다시 재라고 막힌다.
 *  - 2: 2026-10-26 칸선 없는 나란히 표(향찰·한시 두 칸) · 각주 작은 글씨(0.9.61, 코덱스 2R)
 *  - 3: 2026-11-06 긴 지문 문단이 남은 자리를 채우고 단·쪽을 넘어 이어진다(0.9.66)
 *  - 4: 2026-11-06 문항도 단위 사이에서 갈려 다음 단으로 이어진다(0.9.67)
 *  - 5: 2026-11-06 옛한글 글꼴을 문단·선지에만 걸고, 긴 글자열·빈칸·표 선지가 단 안에서 꺾인다(0.9.68·0.9.69, 코덱스 1R)
 *  - 6: 2026-11-15 발문 속 긴 줄바꿈 문단(〈보기〉 속 시·대화)도 줄 묶음 사이에서 다음 단으로 이어진다(stem-line-units.ts)
 *  - 7: 2026-11-22 겹친 상자(구역 안의 [A], 〈보기〉 안의 (가))도 문단마다 흘러간다(box-parts.ts 의 `inner`)
 *  - 8: 2026-11-22 교사용은 출처를 숨긴 문제지에도 출처 + 원래 번호를 찍는다(PaperPrintParts 의 `QuestionSource`)
 *  - 9: 2026-12-02 정답 및 해설 판이 늘 2단이고 해설이 문단마다 흐른다, 객관식 해설에 정답 줄을 안 찍는다(AnswerKeyBlocks)
 *
 *  - ⚠️⚠️ **10 은 건너뛴다.** 0.9.103 이 10 을 모든 판 지문에 써서 저장했다(0.9.104 에 9 로 되돌림).
 *    10 으로 올리면 그때 잰 옛 쪽 수가 '지금 지문' 과 똑같아 조용히 믿긴다(코덱스 6R, settings.test 가 막는다)
 *  - 11: 2026-12-05 옛 낱말을 예로 든 설명문 지문이 통째 옛한글 명조가 아니고, '원본 그대로' 지문 31개에 겉 틀이 생겼다
 *        (0.9.107, 코덱스 6R — 그 지문이 든 책은 쪽 수가 바뀔 수 있다)
 * ⚠️ **정답 및 해설 판에만 쪽 수가 바뀌는 변경은 이 번호가 아니라 `KEY_RENDER_REVISION` 을 올린다** — 이 번호는
 * 모든 판의 지문에 들어가, 올리면 학생용·교사용 책까지 표지 인쇄가 막힌다(2026-12-04 정지 게이트).
 */
export const BOOK_RENDER_REVISION = 11;

/**
 * 정답 및 해설 판(`key`)만의 인쇄 모양 개정 번호 — 답지(AnswerKeyBlocks·답지 CSS)만 쪽 수를 바꾸게 고쳐지면 올린다.
 * `key` 판 지문에만 덧붙는다(0 이면 붙이지 않아 예전 지문 그대로).
 *  - 1: 2026-12-04 빠른 정답 뒤 '해설' 띠 위 18px, 해설 문항 사이 9px → 16px, 단 경계에서는 두 여백을 안 센다(0.9.103)
 */
export const KEY_RENDER_REVISION = 1;

/**
 * 내지 구성 지문 — 장 차례·제목·단 수 등 쪽 수를 바꾸는 값을 FNV-1a 로 줄인 글자.
 *
 * 쪽 수는 내지 화면이 재서 저장하고 표지 화면이 그 값으로 책등을 그린다. 그 사이 장을 바꾸면 옛 쪽 수로 책등이
 * **조용히** 틀린다 — 그래서 쪽 수와 함께 이 지문을 저장하고, 표지 화면은 지금 지문과 다르면 다시 재라고 막는다.
 * @param input - 내지 배치를 바꾸는 값
 * @returns 8자리 16진수
 */
export function bookLayoutKey(input: BookLayoutInput): string {
  return keyWithRevisions(input, [
    BOOK_RENDER_REVISION,
    // 정답 및 해설 판만의 개정 — 그 판에만 맨 뒤에 붙는다(학생용·교사용 지문은 그대로)
    ...(input.edition === 'key' && KEY_RENDER_REVISION > 0 ? [KEY_RENDER_REVISION] : []),
  ]);
}

/**
 * 지금 배치와 **똑같은** 배치를 낸 옛 판의 개정 꼬리 — 그때 잰 쪽 수는 그대로 믿는다.
 * 0.9.103(2026-12-04)은 모든 판 지문 끝에 `[10]` 을 썼다. 학생용·교사용 배치는 그 뒤 그대로이고, 정답 및 해설 판의
 * 배치(여백·단 경계)도 그 배포에 다 있었다 — 0.9.104 는 개정 번호만 `9` + 판별 `1` 로 갈랐다.
 * ⚠️ 받아 주는 조건을 지금 번호에 묶는다 — 번호를 올리면(공용 11, 판별 2) 저절로 끊긴다(코덱스 7R).
 * @param edition - 판
 * @param shared - 공용 개정 번호(시험용 — 기본은 지금 값)
 * @param keyOnly - 정답 및 해설 판 개정 번호(시험용 — 기본은 지금 값)
 * @returns 받아 줄 개정 꼬리들
 */
export function sameLayoutTails(
  edition: BookEdition, shared: number = BOOK_RENDER_REVISION, keyOnly: number = KEY_RENDER_REVISION,
): number[][] {
  if (shared !== 9) return [];
  if (edition === 'key' && keyOnly !== 1) return [];
  return [[10]];
}

/**
 * 저장된 쪽 수를 믿어도 되는 지문들 — 지금 지문 + 같은 배치를 낸 옛 판의 지문.
 * @param input - 내지 배치를 바꾸는 값
 * @returns 지문 목록(첫째가 지금 지문)
 */
export function acceptedBookLayoutKeys(input: BookLayoutInput): string[] {
  return [bookLayoutKey(input), ...sameLayoutTails(input.edition).map((tail) => keyWithRevisions(input, tail))];
}

function keyWithRevisions(input: BookLayoutInput, revisions: readonly number[]): string {
  const text = JSON.stringify([
    input.edition, input.title.trim(), input.settings.columns, input.settings.chapterStart, input.settings.trimWorks,
    input.chapters.map((c) => (c.revision ? [c.paperId, c.title.trim(), c.revision] : [c.paperId, c.title.trim()])),
    // 목차는 맨 뒤에 덧붙였다 — 앞 칸의 차례를 바꾸지 않으려고(지문은 어차피 달라진다: 2026-10-26 기존 책은 다시 잰다)
    input.settings.toc,
    // 인쇄 모양 개정 — 맨 뒤에 덧붙였다(앞 칸 차례를 바꾸지 않으려고)
    ...revisions,
  ]);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}
