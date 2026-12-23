/**
 * 본문 HTML 다듬기 — 초안 검사(checks)와 확인 화면의 고치기(content-edits)가 같이 쓴다. 브라우저에서 가져와도 된다.
 */
import { normalizeBoxAttributes } from '@/lib/box-labels';
import { reconcileFigurePlaceholders } from '@/lib/problem-bank/figure-placeholders';
import { sanitizeInlineHTML, sanitizeProblemHTML } from '@/lib/sanitize-problem';

/** 견줄 때 푸는 글자 참조 */
const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'" };

/**
 * 태그를 걷은 글(빈칸을 접는다) — 정화 전후 글자가 사라졌는지 견준다.
 * @param html - HTML
 * @returns 글
 */
export function textOf(html: string): string {
  return html.replace(/<[^>]*>/g, ' ')
    .replace(/&(nbsp|amp|lt|gt|quot|#39|#x27);/g, (_m, e: string) => ENTITIES[e] ?? ' ')
    .replace(/[\u115f\u1160\u200b-\u200f\u2060\u3164\ufeff\uffa0]/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * 선생님이 고친 본문을 은행 모양으로 — 정화하고 그림 자리를 그림 수에 맞춘다.
 * @param html - 고친 본문
 * @param figures - 그 지문·문항의 그림 수
 * @param needsText - 글이 꼭 있어야 하는가(못 읽은 본문을 채울 때 — 그림만으로는 채운 것이 아니다)
 * @returns 다듬은 본문, 글도 그림도 없으면 null
 */
export function cleanEditedBody(html: string, figures: number, needsText = false): string | null {
  const clean = reconcileFigurePlaceholders(sanitizeProblemHTML(normalizeBoxAttributes(html)), figures);
  return textOf(clean) || (figures > 0 && !needsText) ? clean : null;
}

/**
 * 선생님이 고친 선지를 은행 모양으로.
 * @param choices - 고친 선지(차례대로)
 * @returns 다듬은 선지, 하나라도 비었으면 null
 */
export function cleanEditedChoices(choices: readonly string[]): string[] | null {
  const clean = choices.map((c) => sanitizeInlineHTML(c).trim());
  return clean.every((c) => textOf(c)) ? clean : null;
}
