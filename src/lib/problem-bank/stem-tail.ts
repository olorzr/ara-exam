import { INVISIBLE_CLASS } from '@/lib/mini-mock/invisible';

/** 태그 이름의 끝 */
const NAME_END = '(?=[ \\t\\n\\f\\r/>])';
/** 배경색이 없는 속성 */
const PLAIN_ATTRS = '(?:(?!background)[^>])*';
/** 빈 문단 하나 — 안 보이는 글자·`&nbsp;`·줄바꿈·빈 꾸밈 태그뿐. 띄어쓰기가 든 밑줄·취소선, 네모(비어도 테두리가 찍힌다)와
 * 배경색 친 문단은 찍히는 칸이라 빈 문단이 아니다(blanks.ts, 코덱스 r117·r118) */
const BLANK_PARAGRAPH = `<p${NAME_END}${PLAIN_ATTRS}>(?:[${INVISIBLE_CLASS}]|&nbsp;|</?(?:br|strong|em|span)${NAME_END}${PLAIN_ATTRS}>|<u${NAME_END}[^>]*></u>|<s${NAME_END}[^>]*></s>)*</p>[${INVISIBLE_CLASS}]*`;
/** 글 끝(과 끝 상자 안쪽 끝)의 빈 문단들과 그 앞뒤 띄어쓰기 — sql/138 mini_mock_trim_stem 과 같은 식 */
const TRAILING_BLANK_RE = new RegExp(`[ \\t\\n\\f\\r]*(?:${BLANK_PARAGRAPH})*((?:</blockquote>)?)[${INVISIBLE_CLASS}]*(?:${BLANK_PARAGRAPH})*$`, 'iu');

/**
 * 끝의 빈 문단을 걷은 발문 — 편집기가 표·상자 뒤에 빈 문단을 붙이고 인쇄는 그것을 걷는다(html-trim.ts). 머리글을 찾기 전에 걷지
 * 않으면 `…</table><p></p>` 의 머리글을 놓친다(코덱스 r115). 인쇄기(paired-choices.ts)와 미니모의 판정이 **이 함수 하나**를 쓴다(코덱스 r116)
 * @param stem - 발문 HTML
 * @returns 끝의 빈 문단이 없는 발문
 */
export function trimStemTail(stem: string): string {
  return stem.replace(TRAILING_BLANK_RE, '$1');
}
