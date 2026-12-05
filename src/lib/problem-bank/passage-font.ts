import { wrapBareText } from '@/lib/problem-paper/bare-text';
import { sanitizeProblemHTML } from '@/lib/sanitize-problem';
import { isYetHangulText, mayHaveYetHangulHtml } from '@/lib/yet-hangul';
import { joinWorkTitles } from './work-title';

/**
 * 검수 편집기의 지문을 통째로 옛한글 명조로 그리는가 — 화면·인쇄와 같은 판정을 **정화한 글**로 한다.
 *
 * 편집기 값은 정화 전 HTML 이다. 그대로 판정하면 정화기가 지우는 글자(`<svg><text>`)는 세고, 정화기가 남기는 글자는
 * 다르게 세어 화면·인쇄와 글꼴이 갈렸다(코덱스 9·10R). 날값에 옛 자모·참조가 하나도 없으면 바로 끝낸다(`mayHaveYetHangulHtml`)
 * (치는 동안 매번 정화하지 않게). 인쇄처럼 맨 위 날글자를 문단으로 감싼 뒤 센다(`wrapBareText`) — 감싸지 않으면 맨 위
 * `<u>ᄒᆞᆫ</u>은` 을 인쇄는 한 낱말, 화면은 두 낱말로 세어 글꼴이 갈렸다(코덱스 16R).
 * @param html - 편집기의 지문 HTML(정화 전)
 * @param workTitles - 작품명들(빈 이름은 빼고 잇는다)
 * @returns 통째로 명조면 true
 */
export function isYetHangulPassage(html: string, workTitles: readonly string[]): boolean {
  if (!mayHaveYetHangulHtml(html)) return false;
  return isYetHangulText(wrapBareText(sanitizeProblemHTML(html)), joinWorkTitles(workTitles.map((t) => t.trim()).filter(Boolean)));
}
