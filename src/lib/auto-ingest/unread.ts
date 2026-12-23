/**
 * 못 읽은 자리 글 — 본문·선지가 비면 초안 모양을 지키려고 이 글을 넣고 넣기를 막는다. 선생님이 그 자리를 고치면 막힘이 풀린다
 * (`draft-edits.ts` 가 화면·서버에서 같은 함수로 푼다). 순수 상수라 브라우저에서 가져와도 된다.
 */
import { textOf } from './body-text';
import type { AutoIngestDraft, AutoIngestWarning } from './types';

/** 못 읽은 본문 자리 글 */
export const UNREAD_HTML = '<p>(읽지 못했어요 — 시험지를 보고 적어 주세요)</p>';
/** 못 읽은 선지 자리 글 */
export const UNREAD_CHOICE = '(읽지 못함)';

const bare = (html: string): string => textOf(html).replace(/\s+/g, '');
const holds = (html: string, placeholder: string): boolean => bare(html).includes(bare(placeholder));

/**
 * 못 읽은 본문 자리 글이 아직 들어 있는가 — 굵게·밑줄만 입혀도 안내문은 안내문이다.
 * @param html - 본문
 * @returns 들어 있으면 true
 */
export function isUnreadBody(html: string): boolean {
  return holds(html, UNREAD_HTML);
}

/**
 * 못 읽은 선지 자리 글이 아직 들어 있는가.
 * @param html - 선지
 * @returns 들어 있으면 true
 */
export function isUnreadChoice(html: string): boolean {
  return holds(html, UNREAD_CHOICE);
}

/** 본문이 비어 막는 코드 · 선지가 비어 막는 코드 — 넣기를 막는 경고는 이 넷뿐이다(원장님 결정 2026-12-23) */
const BODY_CODES: ReadonlySet<string> = new Set(['body_unread', 'body_too_long']);
const CHOICE_CODES: ReadonlySet<string> = new Set(['choice_unread', 'choices_unread']);

/**
 * 옛 판(0.9.117)이 막는 수준으로 저장한 경고를 확인으로 낮춘다 — 이제 막는 까닭은 못 읽은 자리 넷뿐이다.
 * @param warnings - 초안 경고
 * @returns 낮춘 경고(바꿀 것이 없으면 같은 배열)
 */
export function softenOldBlocks(warnings: AutoIngestWarning[]): AutoIngestWarning[] {
  const old = (w: AutoIngestWarning) => w.level === 'block' && !BODY_CODES.has(w.code) && !CHOICE_CODES.has(w.code);
  return warnings.some(old) ? warnings.map((w) => (old(w) ? { ...w, level: 'warn' as const } : w)) : warnings;
}

/**
 * 고쳐서 풀린 막는 경고를 뺀다 — 못 읽은 자리 글이 없어졌으면 풀린 것이다.
 * @param draft - 고친 초안
 * @returns 남는 경고(바뀐 것이 없으면 같은 배열)
 */
export function dropResolvedUnread(draft: AutoIngestDraft): AutoIngestWarning[] {
  const html = new Map([...draft.passages, ...draft.problems].map((x) => [x.id, x.html]));
  const choices = new Map(draft.problems.map((q) => [q.id, q.choices]));
  const open = (w: AutoIngestWarning): boolean => {
    const id = w.target?.id;
    if (w.level !== 'block' || id === undefined) return true;
    if (BODY_CODES.has(w.code)) return isUnreadBody(html.get(id) ?? '');
    if (CHOICE_CODES.has(w.code)) return choices.get(id)?.some(isUnreadChoice) === true;
    return true;
  };
  const left = draft.warnings.filter(open);
  return left.length === draft.warnings.length ? draft.warnings : left;
}
