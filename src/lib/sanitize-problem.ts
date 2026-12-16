import DOMPurify from 'isomorphic-dompurify';
import { isBoxLabel } from './box-labels';
import { FORBID_ATTR, FORBID_TAGS, SAFE_URI_REGEXP } from './sanitize-html';
import { withProfile, type SanitizeProfile } from './sanitize-profile';

/**
 * 기출 문항·지문 HTML 전용 화이트리스트.
 *
 * 개념지(sanitize-html.ts)와 따로 두는 이유:
 *  - 문항에는 `<blockquote data-box="보기">` 상자가 필요하다(개념지엔 없는 개념).
 *  - 개념지의 `data-concept`(개념어 표시)는 문항에 들어오면 안 된다.
 *
 * ⚠️ 이 HTML 의 출처는 **AI 가 읽어 낸 결과**다. 저장 경로뿐 아니라 파서에서 곧바로,
 *    그리고 로드·렌더 진입에서도 정화한다(개념지와 같은 다층 방어).
 *
 * ⚠️ `img` 는 **허용하지 않는다.** 그림·표 이미지는 Storage 경로를 DB 컬럼에 두고
 *    React 가 서명 URL 로 그린다. 본문 HTML 에 URL 이 들어오면 정화 규칙이 URL 스킴까지
 *    책임져야 하고, 서명 URL 은 만료돼 저장해 둘 수도 없다.
 *
 * 대신 **URL 없는 자리표시자** `<figure data-figure="1">` 만 허용한다. 그림이 본문의
 * 어느 자리에 있었는지를 `<img>` 없이 남기는 방법이다(figure-placeholders.ts).
 * 값은 한 자리 숫자뿐이라 여기서 새는 것이 없다.
 */
/** 문항 프로필의 허용 태그 — 참고자료 프로필(sanitize-reference.ts)이 이 위에 얹는다 */
export const PROBLEM_ALLOWED_TAGS: readonly string[] = [
  'h3', 'h4',
  'p', 'br', 'hr',
  'strong', 'em', 'u', 's', 'code',
  'ul', 'ol', 'li', 'blockquote',
  // 내용 없는 자리표시자로만 쓴다 — figcaption 은 허용하지 않는다
  'figure',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'span',
];

/** 선지처럼 블록이 없어야 하는 조각의 허용 태그(sanitizeInlineHTML) — 미니 모의고사 선지 판정(sql/138)이 같은 목록을 쓴다 */
export const INLINE_ALLOWED_TAGS: readonly string[] = ['strong', 'em', 'u', 's', 'code', 'span', 'br'];

/** 칸선 없는 나란히 표의 `data-layout` 값 — 인쇄·편집기 CSS 선택자와 짝이다 */
export const VERSE_LAYOUT = 'verse';

/** 문항 프로필의 허용 속성 */
export const PROBLEM_ALLOWED_ATTR: readonly string[] = ['colspan', 'rowspan', 'data-box', 'data-figure', 'data-layout', 'style'];

/** inline style 은 개념지와 같은 좁은 집합만 — 표 셀 정렬·색이 전부다 */
export const PROBLEM_ALLOWED_CSS_PROPS: ReadonlySet<string> = new Set([
  'text-align',
  'background-color',
  'border-top-color',
  'border-bottom-color',
  'border-left-color',
  'border-right-color',
]);

/**
 * 문항 프로필의 data-* 값 검증기 — 참고자료 프로필이 이것을 복사해 늘린다.
 * 허용 말머리는 box-labels.ts 가 단일 출처다(인쇄 CSS 선택자와 짝이다).
 * ⚠️ 여기서 걸린 값은 **되돌릴 수 없이** 사라진다 — 시험지 표기('(가)')를 살리려면
 *    파서가 정화 **전에** normalizeBoxAttributes 로 다듬어야 한다
 */
export const PROBLEM_DATA_ATTRS: ReadonlyMap<string, (value: string, tagName: string) => boolean> =
  new Map<string, (value: string, tagName: string) => boolean>([
    ['data-box', isBoxLabel],
    // 그림 자리표시자의 순번. `figure_paths` 의 1-based 자리이고 한 자리뿐이다
    ['data-figure', (value) => /^[1-9]$/.test(value)],
    // 원문과 풀이를 칸선 없이 나란히 놓는 표(`<table data-layout="verse">`, 2026-10-26).
    // 공백·탭으로 줄을 맞춘 글은 HTML 이 접어 버려 두 칸이 한 줄로 뭉개진다 — 줄 맞춤은 표로만 한다
    ['data-layout', (value, tagName) => tagName === 'table' && value === VERSE_LAYOUT],
  ]);

const PROBLEM_PROFILE: SanitizeProfile = {
  allowedCss: PROBLEM_ALLOWED_CSS_PROPS,
  allowedDataAttrs: PROBLEM_DATA_ATTRS,
};

const PROBLEM_SANITIZE_CONFIG = {
  ALLOWED_TAGS: [...PROBLEM_ALLOWED_TAGS],
  ALLOWED_ATTR: [...PROBLEM_ALLOWED_ATTR],
  ALLOW_DATA_ATTR: false,
  ALLOWED_URI_REGEXP: SAFE_URI_REGEXP,
  FORBID_TAGS,
  FORBID_ATTR,
  KEEP_CONTENT: true,
  RETURN_TRUSTED_TYPE: false,
};

/**
 * 문항·지문 HTML 을 안전하게 정화한다.
 * @param dirty - 신뢰할 수 없는 HTML (AI 출력 · 편집기 저장값 · DB 로드값)
 * @returns 화이트리스트 밖 태그·속성·CSS 가 제거된 HTML
 */
export function sanitizeProblemHTML(dirty: string): string {
  if (!dirty) return '';
  return withProfile(PROBLEM_PROFILE, () => DOMPurify.sanitize(dirty, PROBLEM_SANITIZE_CONFIG));
}

/**
 * 선지 한 줄처럼 **블록 태그가 없어야 하는** 짧은 조각을 정화한다.
 * 인쇄에서 선지는 한 칸 안에 들어가야 해서 `<p>`·`<table>` 이 섞이면 레이아웃이 깨진다.
 * @param dirty - 신뢰할 수 없는 인라인 HTML
 * @returns 인라인 태그만 남긴 HTML
 */
export function sanitizeInlineHTML(dirty: string): string {
  if (!dirty) return '';
  return withProfile(PROBLEM_PROFILE, () =>
    DOMPurify.sanitize(dirty, {
      ...PROBLEM_SANITIZE_CONFIG,
      ALLOWED_TAGS: [...INLINE_ALLOWED_TAGS],
      ALLOWED_ATTR: ['style'],
    }),
  );
}
