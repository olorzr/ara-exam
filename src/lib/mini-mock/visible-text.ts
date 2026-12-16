import { INVISIBLE_CLASS } from './invisible';

/** 태그·엔티티 — 걷고 남은 글자로 '보이는 글' 을 판정한다(sql/138 mini_mock_html_visible 과 같은 식) */
const TAG_OR_ENTITY_RE = /<[^>]*>|&[A-Za-z][A-Za-z0-9]*;?|&#[0-9]+;?|&#[xX][0-9A-Fa-f]+;?/g;
/** 안 보이는 글자만으로 된 글(sql/138 mini_mock_html_visible 의 글자 목록) */
const INVISIBLE_ONLY_RE = new RegExp(`^[${INVISIBLE_CLASS}]*$`, 'u');

/**
 * HTML 조각이 인쇄하면 보이는 글자를 담았나(sql/138 mini_mock_html_visible)
 * @param html - HTML 조각
 * @returns 보이는 글자가 있으면 true
 */
export function hasVisibleText(html: string): boolean {
  return !INVISIBLE_ONLY_RE.test(html.replace(TAG_OR_ENTITY_RE, ''));
}
