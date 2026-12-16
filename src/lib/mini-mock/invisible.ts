/**
 * 안 보이는 글자 목록 — sql/138 `mini_mock_html_visible` 과 **글자 하나까지 같은 명시 목록**이다. `\s`·`[[:space:]]` 같은
 * 정규식 방언의 공백 묶음은 쓰지 않는다(JS `\s` 는 U+FEFF 를 품고 Postgres `[[:space:]]` 는 로캘에 달려, 두 판정이 갈렸다 — 코덱스 15R)
 */
export const INVISIBLE_CLASS =
  '\\t\\n\\v\\f\\r \\u00a0\\u00ad\\u034f\\u061c\\u115f\\u1160\\u1680\\u17b4\\u17b5\\u180b-\\u180f\\u2000-\\u200f\\u2028-\\u202f\\u205f-\\u206f\\u2800\\u3000\\u3164\\ufe00-\\ufe0f\\ufeff\\uffa0';

/**
 * 안 보이는 글자 중 HTML 이 띄어쓰기로 접지 **않는** 것(세로 탭·nbsp·폭 없는 글자 …) — 선지에 있으면 인쇄 간격을 글로 견줄 수
 * 없어 그 문항을 받지 않는다(choice-key.ts, sql/138 mini_mock_choice_key 와 같은 목록, 코덱스 r50)
 */
export const ODD_SPACE_CLASS = INVISIBLE_CLASS.replace('\\t\\n\\v\\f\\r ', '\\v');
