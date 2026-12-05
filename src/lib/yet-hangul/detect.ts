/**
 * 옛한글(중세국어) 글자 감지 (순수 함수).
 *
 * 저장 형태는 유니코드 **첫가끝 조합형 자모**다(초성 U+1100~ · 중성 U+1160~ · 종성 U+11A8~,
 * 확장 A/B 포함). 현대 한글은 완성형 음절(U+AC00~U+D7A3)로 저장되므로 조합형 자모가
 * 글에 섞여 있다는 것은 곧 옛한글이라는 뜻이다.
 *
 * 이 감지는 **글꼴을 고르는 데** 쓰인다(정화기를 넓히지 않으려고 렌더 시점에 판단한다).
 */

/** 첫가끝 조합형 자모 세 블록 */
const CONJOINING_JAMO_RE = /[\u1100-\u11FF\uA960-\uA97F\uD7B0-\uD7FF]/;

/**
 * 방점(성조 부호) — 거성 U+302E · 상성 U+302F.
 * ⚠️ 문자 클래스에 넣지 않는다. 결합 문자라 `no-misleading-character-class` 에 걸린다.
 */
const TONE_MARK_RE = /\u302E|\u302F/;

/** 한양 PUA — 아래아한글이 옛한글을 저장하는 사용자 정의 영역 */
const HANYANG_PUA_RE = /[\uE0BC-\uF8F7]/;

/** 한양 PUA 를 한꺼번에 바꿀 때 쓰는 판(전역 플래그는 `test` 와 섞으면 상태가 남는다) */
const HANYANG_PUA_ALL_RE = /[\uE0BC-\uF8F7]/g;

/**
 * PDF 글자 레이어가 담지 못한 옛한글 음절의 **자리 표시**.
 * 한양 PUA 코드는 모델이 읽을 수 없으므로 자리만 알리고 글자는 이미지에서 읽게 한다.
 * 프롬프트([prompt-rules.ts])가 이 값을 그대로 설명한다.
 */
export const YET_HANGUL_MARKER = '〔옛〕';

/**
 * `globals.css` 안전망 `@font-face` 의 `unicode-range` 와 **글자 그대로** 같아야 한다.
 * 한쪽만 바꾸면 글꼴이 안 걸리는 글자가 생기므로 `detect.test.ts` 가 CSS 를 읽어 대조한다.
 */
export const YET_HANGUL_UNICODE_RANGE =
  'U+1100-11FF, U+A960-A97F, U+D7B0-D7FF, U+302E-302F, U+3165-318E, U+E0BC-F8F7';

/**
 * 이 글에 옛한글이 있는가.
 *
 * ⚠️ 낱자(호환 자모 `ㆍ`·`ㅿ`)만 있는 글은 **false** 다. '아래아의 소실' 을 묻는 문법 문항이
 *    통째로 옛한글 글꼴로 바뀌면 안 된다 — 낱자 하나는 안전망 글꼴이 알아서 그린다.
 *
 * ⚠️ **자모로 갈린 현대 글자(NFD)도 false 다**(코덱스 리뷰 3R). `'한글'.normalize('NFD')` 는
 *    조합형 자모로만 이뤄져 있어 옛한글과 글자 범위가 같다 — 그대로 두면 맥에서 복사해 온
 *    현대 글이 옛한글로 판정돼 **대조 검증을 빠져나간다**. NFC 로 접으면 현대 글자는 완성형으로
 *    합쳐지고 옛한글은 합칠 완성형이 없어 그대로 남는다. 접는 값이 비싸므로 **자모가 보일 때만**
 *    접는다(대부분의 글은 첫 검사에서 끝난다).
 * @param text - 본문 HTML 또는 평문 (태그는 ASCII 라 그대로 넣어도 된다)
 * @returns 옛 자모·방점·한양 PUA 가 하나라도 있으면 true
 */
export function hasYetHangul(text: string): boolean {
  if (!text) return false;
  if (TONE_MARK_RE.test(text) || HANYANG_PUA_RE.test(text)) return true;
  if (!CONJOINING_JAMO_RE.test(text)) return false;
  return CONJOINING_JAMO_RE.test(text.normalize('NFC'));
}

/** 한글이 든 낱말인가 — 현대 완성형·첫가끝 자모·한양 PUA */
const HANGUL_WORD_RE = /[\uAC00-\uD7A3\u1100-\u11FF\uA960-\uA97F\uD7B0-\uD7FF\uE0BC-\uF8F7]/;

/** 글자 참조(`&#x1112;`·`&#4370;`, 쌍반점 없는 꼴도) — DOM 이 없을 때만 손으로 푼다 */
const CHAR_REF_RE = /&#(x[0-9a-f]+|[0-9]+);?/gi;
/** 그 밖의 이름 있는 참조(`&nbsp;`·`&lt;`) — DOM 이 없을 때만 낱말 경계로 본다 */
const NAMED_REF_RE = /&[a-z][a-z0-9]*;/gi;
/** 태그 하나 — 따옴표 안의 `>` 는 태그 끝이 아니다(`title=">ᄒᆞᆫ"`, 코덱스 5R) */
const TAG_BODY = `(?:[^>"']|"[^"]*"|'[^']*')*`;
/** 줄·칸을 가르는 태그 — 이 자리만 낱말 경계다. 꾸밈 태그(`<u>`·`<strong>`·`<span>`)는 낱말 안에 든다 */
const BLOCK_TAG_RE = new RegExp(`<\\/?(?:p|br|li|ul|ol|td|th|tr|table|thead|tbody|div|blockquote|h[1-6]|hr|figure)\\b${TAG_BODY}>`, 'gi');
/** 아무 태그 — DOM 이 없을 때 지운다 */
const ANY_TAG_RE = new RegExp(`<${TAG_BODY}>`, 'g');
/** 줄·칸 요소 — DOM 으로 읽을 때 앞뒤에 띄어쓰기를 끼운다(`BLOCK_TAG_RE` 와 같은 목록) */
const BLOCK_SELECTOR = 'p, br, li, ul, ol, td, th, tr, table, thead, tbody, div, blockquote, h1, h2, h3, h4, h5, h6, hr, figure';

/**
 * DOM 없이 어림한 평문(SSR) — 꾸밈 태그는 지우고 참조는 손으로 푼다.
 * @param html - 본문 HTML
 * @returns 평문
 */
function roughPlain(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(BLOCK_TAG_RE, ' ')
    .replace(ANY_TAG_RE, '')
    .replace(CHAR_REF_RE, (whole: string, code: string) => {
      const n = code[0] === 'x' || code[0] === 'X' ? parseInt(code.slice(1), 16) : parseInt(code, 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10FFFF ? String.fromCodePoint(n) : ' ';
    })
    .replace(NAMED_REF_RE, ' ');
}

/**
 * 판정용 평문 — 화면에 보이는 글자 그대로. 줄·칸 태그 자리만 띄어쓰기다.
 * ⚠️ 꾸밈 태그는 띄어쓰기로 바꾸지 않는다 — 밑줄 하나로 낱말 수가 늘어 같은 글의 판정이 바뀌었다(코덱스 2R).
 * ⚠️ 참조·주석·속성은 브라우저가 읽는 대로 본다(`DOMParser` — 그림을 불러오지 않는 빈 문서). 손으로 풀면 `&rdquo;`·
 *    쌍반점 없는 `&nbsp` 가 화면과 다르게 세였고, 주석 속 옛 글자가 명조를 켰다(코덱스 3·4R).
 * @param html - 본문 HTML
 * @returns 평문
 */
function plainForShare(html: string): string {
  if (typeof DOMParser === 'undefined') return roughPlain(html);
  // 먼저 읽고 나서 줄·칸 자리에 띄어쓰기를 끼운다 — 글자로 태그를 바꾸면 속성값 속 `>` 에서 어긋나 속성의 옛 글자가 본문이 됐다(코덱스 5R)
  const body = new DOMParser().parseFromString(html, 'text/html').body;
  // 맨 위 요소도 낱말 경계다 — 인쇄 쪼개기는 맨 위 요소마다 블록을 따로 찍는다(`<span>…ᄒᆞᆫ</span><span>현대어…</span>`, 코덱스 15R)
  for (const el of [...Array.from(body.querySelectorAll(BLOCK_SELECTOR)), ...Array.from(body.children)]) {
    el.before(' ');
    el.after(' ');
  }
  return body.textContent ?? '';
}

/** 옛 글자가 있을 수 없는 HTML 인가 — 자모·방점·PUA 도 참조도 없다(대부분의 글이 여기서 끝난다) */
function surelyModern(html: string): boolean {
  return !hasYetHangul(html) && !html.includes('&');
}

/**
 * 정화 전 HTML 이 옛한글을 품을 **수** 있는가 — 날글자에 옛 자모·방점·PUA·참조가 하나라도 있으면 true.
 * 정화는 요소를 통째로 지울 뿐 글자를 더하거나 붙은 자모를 떼지 않으므로, 이것이 false 면 정화한 글에도 옛한글이 없다.
 * ⚠️ `hasYetHangulHtml` 로 대신하지 말 것 — 정화기가 지우는 `<svg><text>` 의 자모와 합쳐 현대 글자로 읽고 false 를 냈다(코덱스 12R).
 * @param html - 정화 전 HTML
 * @returns 옛한글일 수 있으면 true
 */
export function mayHaveYetHangulHtml(html: string): boolean {
  return !surelyModern(html);
}

/**
 * HTML 에 옛한글이 있는가 — 글자 참조(`&#x1112;`)로 적힌 옛 자모까지 푼 뒤 본다.
 * 편집기·화면·인쇄가 같은 답을 내야 해서 둔다(코덱스 2R — 편집기만 날 HTML 을 봐 글꼴을 못 걸었다).
 * @param html - 본문 HTML
 * @returns 옛 자모·방점·한양 PUA 가 있으면 true
 */
export function hasYetHangulHtml(html: string): boolean {
  return !surelyModern(html) && hasYetHangul(plainForShare(html));
}

/**
 * 작품이 등록되지 않은 지문을 통째로 명조로 그릴 옛 낱말 비율.
 * 2026-12-05 운영 지문 751개(옛한글 있음)를 재 보니 작품 없는 설명문은 많아야 11%, 작품 없는 중세 국어 원문
 * 발췌(「세종어제훈민정음」·「삼강행실도」)는 17~33% 였다.
 */
export const YET_HANGUL_WORD_SHARE = 0.15;

/**
 * 한글 낱말 가운데 옛 글자가 든 낱말의 비율.
 * @param text - 본문 HTML 또는 평문
 * @returns 0~1. 한글 낱말이 없으면 0
 */
export function yetHangulWordShare(text: string): number {
  if (surelyModern(text)) return 0;
  const words = plainForShare(text).split(/\s+/).filter((w) => HANGUL_WORD_RE.test(w));
  if (words.length === 0) return 0;
  return words.filter(hasYetHangul).length / words.length;
}

/**
 * 이 지문을 **통째로** 옛한글 명조로 그리는가 — 아니면 옛 글자에만 글꼴을 건다(`markYetHangulRuns`).
 *
 * 원장님(2026-12-05 신고, 2022 고2 3월 학평 11번): 높임 표현 설명문에 ‘-(ᄋᆞ/으)시-’ 같은 예가 몇 개 섞였다고
 * 지문 전체가 옛한글 명조로 찍혀 '굵게 설정된 보기' 처럼 보였다.
 * 작품이 등록된 지문(고전 시가·고전 산문 — 현대어 풀이나 현대 시가 함께 실려도)은 예전처럼 통째로 명조다.
 * ⚠️ 음절 비율로 가르지 말 것 — 중세 국어 원문도 현대 완성형으로 적히는 음절(나·랏·말)이 대부분이라
 *    「용비어천가」가 8% 남짓으로 나와 설명문과 섞인다. 작품 유무 + 낱말 비율로 가른다.
 * @param text - 본문 HTML 또는 평문
 * @param title - 지문의 작품명(없으면 빈 글자) — 스냅샷·목록 행의 `title`
 * @returns 옛한글이 있고, 작품이 있거나 옛 낱말 비율이 `YET_HANGUL_WORD_SHARE` 이상이면 true
 */
export function isYetHangulText(text: string, title: string): boolean {
  if (!hasYetHangulHtml(text)) return false;
  return title.trim() !== '' || yetHangulWordShare(text) >= YET_HANGUL_WORD_SHARE;
}

/**
 * 한양 PUA 글자 수 — '옮길 수 있는 글자' 를 셀 때 이만큼을 뺀다.
 *
 * 그 자리는 모델에게 `〔옛〕` 자리 표시로만 넘어가므로 **참고 텍스트로서는 빈 자리**다
 * (pdfText 의 `hasUsableText`, 코덱스 리뷰 2R).
 * @param text - 평문
 * @returns 한양 PUA 글자 수
 */
export function hanyangPuaCount(text: string): number {
  return (text.match(HANYANG_PUA_ALL_RE) ?? []).length;
}

/**
 * 한양 PUA 글자를 자리 표시로 바꾼다.
 *
 * 그대로 보내면 모델에게는 뜻 없는 코드라 '참고 텍스트가 이미지보다 정확하다' 는 규칙이
 * 거짓이 된다. 자리만 알려 주고 그 글자는 이미지에서 읽게 한다.
 * @param text - PDF 에서 뽑은 평문
 * @returns PUA 글자가 `〔옛〕` 으로 바뀐 평문
 */
export function markHanyangPua(text: string): string {
  return text.replace(HANYANG_PUA_ALL_RE, YET_HANGUL_MARKER);
}
