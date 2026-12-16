import { isAuxiliaryBox } from '@/lib/box-labels';
import { createHost } from '@/lib/print/table-dom';
import { workTitleKey } from '@/lib/problem-bank/work-title';
import { sanitizeProblemHTML } from '@/lib/sanitize-problem';
import type { PaperItemSnapshot } from '@/types/problem-bank';
import { BLOCK_SELECTOR, foldWidth, looseParts, partsOf, plainOf } from './trim-parts';

/**
 * '묻는 작품만 인쇄'(trim-works.ts)가 빼려는 작품을 발문·선지·남기는 상자(〈보기〉·작품·등록 밖 구역)·상자 밖 문단이 **제목으로** 부르는가
 * (상자 밖 문단은 머리 안내문까지 본다 — 제목을 부르는 머리글도 인쇄되므로, 코덱스 r63).
 * 작품 태그가 `서시` 하나만 붙어도 선지가 `「광야」의 화자와 달리` 라고 하면 (나)를 빼면 안 된다(코덱스 r59).
 * 견주기는 작품명 비교 열쇠(`workTitleKey`)로 — 띄어쓰기·한자 괄호·옛 글자 차이를 무시한다.
 * 잘못 맞아도 지문 전체를 찍을 뿐이라(안전한 쪽) 부분 일치로 본다. 한 글자 제목은 낱말 속에 흔해 부분 일치로는 보지 않고,
 * 낫표·따옴표로 감싸 부른 것(`「길」`)만 같은 열쇠로 견준다(코덱스 r61).
 */

/** 이보다 짧은 열쇠는 견주지 않는다 */
const MIN_TITLE_KEY = 2;
/** 폭 없는 글자(공백 정규식에 안 드는 것) — 제목·견줄 글 양쪽에서 걷는다 */
const ZERO_WIDTH_RE = /[\u200B-\u200D\u2060\u00AD]/gu;
/** 여는 기호와 닫는 기호 — 종류마다 따로 짝짓는다(바깥 “ 과 안쪽 ‘ 을 한 쌍으로 먹으면 안쪽 ‘길’ 을 놓친다, 코덱스 r62) */
const QUOTE_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['「', '」'], ['『', '』'], ['〈', '〉'], ['《', '》'], ['“', '”'], ['‘', '’'], ['"', '"'], ["'", "'"],
  // 꺾쇠 — `&lt;길&gt;` 은 화면 글자로 `<길>`, 전각 `＜길＞`·반각 낫표 `｢길｣`·수학 꺾쇠 `⟨길⟩` 도 같은 자리다(코덱스 r68)
  ['<', '>'], ['＜', '＞'], ['｢', '｣'], ['⟨', '⟩'],
];
/** 감싼 짧은 글의 글자 수 — 한 글자 제목을 부른 자리 */
const QUOTED_TITLE_MAX = 20;
/** 감싼 구절의 글자 수 — 본문 인용은 제목보다 길다(여러 행을 `/` 로 이은 인용까지) */
const QUOTED_PASSAGE_MAX = 400;
/** 인용을 줄인 자리(`‘꽃은 … 피어난다’`·`(중략)`) — 사이의 글은 이어져 있다 */
const QUOTE_OMISSION_RE = /[…‥⋯~∼〜]|\.{2,}|·{2,}|[([]\s*(?:전략|중략|후략|생략)\s*[)\]]/u;
/** 인용 안의 행 가름(`‘산에는 / 꽃 피네’`) — 앞뒤 행은 이어져 있다 */
const QUOTE_LINE_RE = /\//u;
/** 짝 기호 전부 — 저장 제목의 바깥 기호를 걷는다(작품명 표준 표기 `WRAPPER_CHARS` 에 없는 `｢｣`·`⟨⟩` 도, 코덱스 r69) */
const QUOTE_CHARS = QUOTE_PAIRS.flat().join('');
/** 앞뒤에 붙은 짝 기호·띄어쓰기 */
const OUTER_QUOTES_RE = new RegExp(`^[${QUOTE_CHARS}\\s]+|[${QUOTE_CHARS}\\s]+$`, 'gu');

/**
 * 화면에 찍히는 글 — 정화한 DOM 의 글자
 * @param html - HTML
 * @returns 글자
 */
function textOfHtml(html: string): string {
  const host = createHost(sanitizeProblemHTML(html));
  return host ? host.textContent ?? '' : html.replace(/<[^>]*>/g, '');
}

/**
 * 제목·견줄 글 **양쪽에 같은** 작품명 열쇠 — 한자 괄호·줄표·띄어쓰기·옛 글자를 같은 규칙으로 접는다(코덱스 r60:
 * 저장 제목 `청산(靑山) 별곡` 은 열쇠가 `청산별곡` 인데 선지 글은 한자 괄호가 남아 못 맞췄다)
 * @param text - 제목이나 글
 * @returns 접은 열쇠
 */
function keyOf(text: string): string {
  // 바깥 짝 기호는 이 화면에서만 걷는다 — `normalizeWorkTitle` 은 DB 와 1:1 거울이라 기호 목록을 늘리지 않는다
  return workTitleKey(text.normalize('NFC').replace(ZERO_WIDTH_RE, '').replace(OUTER_QUOTES_RE, ''));
}

/**
 * 묶음의 발문·선지와 남기는 상자·상자 밖 문단(덩이마다)이 빼려는 작품의 제목을 부르는가.
 * @param group - 같은 지문에 딸린 문항 스냅샷들
 * @param titles - 빼려는 작품의 제목들
 * @param kept - 뺄 구역을 떼어 낸 지문 DOM
 * @returns 하나라도 부르면 true
 */
export function citesDroppedTitle(
  group: readonly PaperItemSnapshot[], titles: readonly string[], kept: Element,
): boolean {
  const keys = titles.map(keyOf).filter((key) => key.length > 0);
  if (keys.length === 0) return false;
  const texts = printedTexts(group, kept);
  const hay = texts.map(keyOf);
  const quoted = new Set(texts.flatMap(quotedKeys));
  return keys.some((key) => (
    [...key].length >= MIN_TITLE_KEY ? hay.some((text) => text.includes(key)) : quoted.has(key)
  ));
}

/**
 * 화면에 찍히는 글 — 문단·줄바꿈 자리를 띄운다. 그냥 이으면 `바탕으로<br>두 작품` 이 `바탕으로두 작품` 이 된다(코덱스 r140).
 * 덩이 글(`partsOf`)은 띄어쓰기를 걷어 `이 두 작품` 의 낱말 경계가 사라지므로 쓰지 않는다
 * @param html - HTML
 * @returns 띄어쓰기를 지킨 글
 */
function spacedTextOf(html: string): string {
  const host = createHost(sanitizeProblemHTML(html));
  if (!host) return textOfHtml(html);
  host.querySelectorAll(BLOCK_SELECTOR).forEach((el) => {
    el.insertAdjacentText('beforebegin', ' ');
    el.insertAdjacentText('afterend', ' ');
  });
  return (host.textContent ?? '').replace(ZERO_WIDTH_RE, '');
}

/** 작품 수를 부르는 말 → 필요한 작품 수. 여기 없는 `각`·`모든` 은 지문의 작품 전부다(코덱스 r140) */
const COUNT_WORDS: Readonly<Record<string, number>> = {
  두: 2, 세: 3, 네: 4, 다섯: 5, 2: 2, 3: 3, 4: 4, 5: 5, 여러: 2,
};
/** `두 작품`·`두 편의 시`·`세 글의`·`각 작품` — 낱말 속(`모두 화자`)·`세 글자` 는 아니다 */
const WORK_COUNT_RE = /(?<![가-힣\d])(두|세|네|다섯|[2-5]|각|여러|모든)\s*(?:(?:편|개|수)의\s*)?(?:작품|시조|소설|수필|가사|노래|지문|편(?!지)|[시글](?=$|[^가-힣]|[은는이가을를의에과와도]))/gu;

/**
 * 제목·구역 표시 없이 작품 **수**로 여러 작품을 부르는데(`두 작품의 공통점`) 그 문항에 달린 작품 태그가 그보다 적은가 —
 * 태그가 덜 붙은 것이라 어느 구역이 더 필요한지 모른다(코덱스 r139). 〈보기〉의 작품을 세는 말이어도 지문 전체를 찍을 뿐이다
 * @param item - 문항 스냅샷
 * @param asked - 그 문항이 묻는다고 적힌 작품 수
 * @param all - 지문의 작품 수
 * @returns 더 많은 작품을 부르면 true
 */
export function callsForMoreWorks(item: PaperItemSnapshot, asked: number, all: number): boolean {
  return [item.stem_html ?? '', ...(item.choices ?? [])].map(spacedTextOf).some((text) => (
    Array.from(foldWidth(text.normalize('NFC')).matchAll(WORK_COUNT_RE)).some((hit) => (COUNT_WORDS[hit[1]] ?? all) > asked)
  ));
}

/**
 * 구절을 견줄 열쇠 — 제목 열쇠에서 문장부호와 기호(㉠·* …)를 모두 걷는다. 줄 끝 마침표·본문에 박힌 표시를 인용이 빼거나 넣어도
 * 같은 구절이다(코덱스 r124)
 * @param text - 구절이나 본문 덩이
 * @returns 열쇠
 */
function phraseKeyOf(text: string): string {
  return keyOf(plainOf(text)).replace(/[\p{P}\p{S}]/gu, '');
}

/**
 * 인쇄에 남는 글 — 발문·선지·해설과, 남는 상자·상자 밖 문단의 덩이들
 * @param group - 같은 지문에 딸린 문항 스냅샷들
 * @param kept - 뺄 구역을 떼어 낸 지문 DOM
 * @returns 글들
 */
function printedTexts(group: readonly PaperItemSnapshot[], kept: Element): string[] {
  // 해설도 본다 — 교사용 인쇄에 해설이 찍힌다(코덱스 r71)
  const asked = group.flatMap((item) => [item.stem_html ?? '', ...(item.choices ?? []), item.explanation_html ?? ''])
    .map(textOfHtml);
  // 인쇄에 남는 모든 상자(〈보기〉·남긴 작품·등록 밖 (다) 감상문 …)의 본문을 덩이마다 본다(코덱스 r64 — 이름 상자만 보면
  //   남기는 (다) 학생 감상문의 「광야」를 놓쳤다). 남긴 작품 본문이 그 제목을 쓰면 지문 전체를 찍을 뿐이다(안전한 쪽)
  const notes = Array.from(kept.querySelectorAll('blockquote[data-box]')).flatMap((el) => partsOf(el));
  return [...asked, ...notes, ...looseParts(kept)];
}

/**
 * 짝 기호로 감쌌을 수 있는 글들 — 여는 기호마다 그 뒤 범위 안의 닫는 기호 **전부**와 짝지어 본다. 여닫는 모양이 같은 곧은 따옴표는
 * 어느 것이 여는 것인지 모르고(`"가자 "길"을 따라"`), 같은 기호가 겹치면 바깥과 안쪽이 다 인용이다(코덱스 r131~r133).
 * 전각은 먼저 접는다(r130). 인용이 아닌 사이의 글이 잡혀도 지문 전체를 찍을 뿐이다
 * @param text - 화면 글자
 * @param max - 감싼 글의 가장 긴 글자 수
 * @returns 감싼 글들(줄을 넘지 않는다)
 */
function quotesIn(text: string, max: number): string[] {
  const clean = foldWidth(text).normalize('NFC').replace(ZERO_WIDTH_RE, '');
  return QUOTE_PAIRS.flatMap(([open, close]) => {
    const found: string[] = [];
    for (let from = clean.indexOf(open); from >= 0; from = clean.indexOf(open, from + 1)) {
      const [reach] = clean.slice(from + 1, from + max + 2).split('\n');
      for (let to = reach.indexOf(close, 1); to >= 0; to = reach.indexOf(close, to + 1)) found.push(reach.slice(0, to));
    }
    return found;
  });
}

/**
 * 따옴표 안에서 견줄 구절들(전각은 이미 접혔다) — 전체, 줄인 자리 사이마다, 그 안의 행마다(이어진 두 행은 따로 있는 두 행과 다르다, 코덱스 r125·r126)
 * @param quote - 따옴표 안의 글
 * @returns 구절들
 */
function quoteSpans(quote: string): string[] {
  return [quote, ...quote.split(QUOTE_OMISSION_RE).flatMap((span) => [span, ...span.split(QUOTE_LINE_RE)])];
}

/**
 * 남기는 작품의 제 본문 덩이들 — 안에 든 〈보기〉 갈래와 이름 없는 상자는 본문이 아니다. 그 상자가 인용한 구절의 출처로 읽으면
 * 안 된다(코덱스 r125·r126)
 * @param work - 작품 구역 상자
 * @returns 덩이 글들
 */
function ownParts(work: Element): string[] {
  return partsOf(work, isAuxiliaryBox);
}

/**
 * 인쇄에 남는 글이 **빼려는 작품에만 있는 구절**을 따옴표로 인용하는가 — 작품 태그가 덜 붙은 것이다(발문이 (나)의 시구를 그대로
 * 묻는데 (나)를 뺐다, 코덱스 r122). 남기는 작품에도 있는 구절은 그 작품 것으로 본다. 잘못 맞아도 지문 전체를 찍을 뿐이다
 * @param group - 같은 지문에 딸린 문항 스냅샷들
 * @param dropped - 빼려는 구역 상자들
 * @param works - 남기는 등록 작품 구역 상자들
 * @param kept - 뺄 구역을 떼어 낸 지문 DOM
 * @returns 하나라도 인용하면 true
 */
export function quotesDroppedText(
  group: readonly PaperItemSnapshot[], dropped: readonly Element[], works: readonly Element[], kept: Element,
): boolean {
  // 행을 넘는 인용도 맞게 뺄 본문은 이어 붙인다 — 남기는 쪽은 덩이마다 본다(잘못 이어 '남긴 작품에도 있다' 고 읽지 않게)
  const droppedText = dropped.map((box) => partsOf(box).map(phraseKeyOf).join(''));
  const keptParts = works.flatMap(ownParts);
  // 줄을 넘는 인용(`‘산에는 꽃 피네<br>꽃은 …’`)도 짝짓게 상자마다·상자 밖 글을 이은 것도 함께 본다(코덱스 r123). 덩이마다도 보는 것은
  //   곧은 따옴표가 하나 모자란 줄이 이은 글 전체의 짝을 어긋나게 하지 않게 하려는 것이다
  const joined = [...Array.from(kept.querySelectorAll('blockquote[data-box]'), (el) => partsOf(el).join(' ')), looseParts(kept).join(' ')];
  const phrases = [...printedTexts(group, kept), ...joined]
    .flatMap((text) => quotesIn(text.replace(/\s+/gu, ' '), QUOTED_PASSAGE_MAX).flatMap(quoteSpans))
    // 겹친 인용을 가른 조각 끝에 남은 따옴표는 구절이 아니다 — 남기는 본문과는 글자 그대로 견준다
    .map((phrase) => phrase.replace(OUTER_QUOTES_RE, ''));
  // 뺄 본문은 문장부호까지 걷고 너그럽게, 남기는 본문은 문장부호까지 같아야 — `가자, 멀리 가자` 와 `가자! 멀리 가자` 는 다르다(코덱스 r125)
  return [...new Set(phrases)].some((phrase) => {
    const key = phraseKeyOf(phrase);
    return [...key].length >= MIN_TITLE_KEY && droppedText.some((body) => body.includes(key))
      && !keptParts.some((part) => part.includes(plainOf(phrase)));
  });
}

/**
 * 낫표·따옴표로 감싼 글마다의 열쇠 — 기호 종류마다 따로 짝짓는다
 * @param text - 화면 글자
 * @returns 열쇠들
 */
function quotedKeys(text: string): string[] {
  return quotesIn(text, QUOTED_TITLE_MAX).map(keyOf);
}
