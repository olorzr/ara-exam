/**
 * 지문 머리글 다듬기(순수 함수) — 묶음을 합치기 **전에** 한다.
 *
 * 같은 지문의 머리글을 한 묶음은 '9~11', 다음 묶음은 '9~11]다음글을읽고알맞은답을고르시오.' 로 읽으면 공용 병합이 다른 지문으로 보고
 * 같은 지문이 초안에 둘 들어갔다(시험 운전 4건 중 2건, 2026-12-23). 닫는 꺾쇠 뒤의 안내 문장을 떼어 같은 이름이 되게 한다.
 */
import type { OcrWarning } from '@/lib/problem-ocr/warnings';
import { textOf } from './body-text';
import type { OwnerBatch } from './owner-checks';

/** 번호가 든 머리글의 닫는 꺾쇠부터 끝까지('9~11]다음 글을 …') */
const LABEL_TAIL_RE = /^\s*\[?([^\[\]]*\d[^\[\]]*)\]([\s\S]*)$/u;
const PART_RANGE_RE = /\([가-하]\)[~\-∼〜～,와과]\([가-하]\)/gu;
/** 늘 쓰는 안내 문장의 낱말 — **이 낱말만으로** 된 문장만 버린다('화자의 관점에서' 같은 조건이나 '(가) 봄' 같은 이름은 남긴다) */
const PLAIN_WORDS = [
  '다음', '아래', '윗', '위', '제시된', 'RANGE', '두', '세', '각', '글', '시조', '시', '작품', '자료', '대화', '지문', '소설', '희곡', '수필', '이야기', '내용', '담화',
  '읽고', '보고', '듣고', '물음', '질문', '문제', '답', '알맞은', '적절한', '가장', '것', '고르', '하시오', '하세요', '하라', '시오', '세요',
  '으로', '로', '이다', '입니다', '은', '는', '을', '를', '의', '이', '에', '와', '과', '[※*.:]',
];
const PLAIN_RE = new RegExp(`^(?:${PLAIN_WORDS.join('|')})+$`, 'u');

/** 버려도 되는 안내 문장인가 */
const isPlainInstruction = (tail: string): boolean => PLAIN_RE.test(tail.replace(PART_RANGE_RE, 'RANGE'));

/** 공용 병합이 조각을 이으며 다는 알림 — 사진 경로는 이은 글을 안 쓰고 주인 읽기를 쓴다(owner-checks 가 따로 본다) */
const JOIN_NOTE_RE = /^(?:이어지는 글의 앞부분이 겹쳐 보일 수 있어요|뒷부분이 이어질 수 있는 지문 \d+개가 있어요)/u;

/**
 * 머리글에서 번호 범위만 남긴다.
 * @param label - 읽은 머리글
 * @returns 꺾쇠 뒤 안내 문장을 뗀 머리글(번호가 없거나 꺾쇠가 없으면 그대로)
 */
export function photoLabel(label: string): string {
  const m = LABEL_TAIL_RE.exec(label);
  if (!m) return label.trim();
  const tail = m[2].replace(/\s+/g, '');
  return tail === '' || isPlainInstruction(tail) ? m[1].trim() : label.trim();
}

/** 안내 문장의 작품 수('두 작품'·'세 글') */
const COUNT_RE = /((?<!모)두|세|네|다섯|여섯|(?<!\d)[2-6])(?:개의|가지)?(?:작품|글|시|편|지문|자료|수(?!필|업|능|험))/u;
const COUNT_WORDS: Readonly<Record<string, string>> = { 2: '두', 3: '세', 4: '네', 5: '다섯', 6: '여섯' };

/**
 * 안내 문장이 말하는 작품 수.
 * @param label - 읽은 머리글
 * @returns 수를 적은 낱말, 없으면 null
 */
export function workCount(label: string): string | null {
  const said = COUNT_RE.exec(label.normalize('NFKC').replace(/\s+/g, ''))?.[1];
  return said === undefined ? null : COUNT_WORDS[said] ?? said;
}

const COUNTS: Readonly<Record<string, number>> = { 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6 };

/** 작품을 나누는 출전 줄인가 — 줄표만 앞세운 짧은 줄('— 어머니, 어머니')은 후렴일 수 있어, 작품명 괄호·읽은 제목·닫는 줄표가 있을 때만 */
const splitsWorks = (line: string, titles: readonly string[]): boolean =>
  isSourceLine(line) && (!DASH_RE.test(line) || TITLE_RE.test(line) || /.[-–—―]$/u.test(line) || titles.some((t) => titleKey(t) !== '' && line.replace(/\s+/g, '').includes(titleKey(t))));

/** 출전 줄로 나눈 본문 수 — 출전이 한 줄도 없으면 null */
function sourcedWorks(html: string, titles: readonly string[]): number | null {
  const lines = blockLines(html);
  const isSource = (line: string) => splitsWorks(line, titles);
  if (!lines.some(isSource)) return null;
  const parts = lines.reduce<string[]>((acc, line) => (isSource(line) ? [...acc, ''] : [...acc.slice(0, -1), acc[acc.length - 1] + line.replace(/\s+/g, '')]), ['']);
  return parts.filter((p) => p.length >= PART_MIN_CHARS).length;
}

/** 제목 자리를 가리키는 줄 */
const TITLE_MARK = '@@TITLE@@';
/** 제목 비교 글 — 지은이('진달래꽃 - 김소월')·괄호·띄어쓰기는 뺀다 */
const titleKey = (s: string): string => s.normalize('NFKC').replace(/(?!^)\s*[-–—(/,].*$/u, '').replace(/[\s「」『』〈〉《》<>'"‘’“”]/gu, '');

/** 제목 줄로 나눈 본문 수 — 작품 목록은 본문이 빠져도 차 있을 수 있어 세지 않는다(20·21R) */
function titledWorks(html: string, titles: readonly string[]): number {
  const keys = new Set(titles.map(titleKey).filter(Boolean));
  const lines = blockLines(html.replace(HEADING_RE, `<p>${TITLE_MARK}</p>`)).map((line) => (keys.has(titleKey(line)) ? TITLE_MARK : line));
  return lines.join('').replace(/\s+/g, '').split(TITLE_MARK).filter((t) => t.length >= PART_MIN_CHARS).length;
}

/**
 * 머리글이 말한 작품 수만큼 안 보이는가 — (가)·(나) 표시 뒤의 글로, 표시가 없는 지문은 출전·제목 줄로 나눠 센다.
 * @param label - 읽은 그대로의 머리글
 * @param body - 지문 본문
 * @param titles - 읽은 작품 제목들
 * @returns 모자라면 '두 작품 가운데 하나' 같은 말, 아니면 null
 */
export function missingCount(label: string, body: string, titles: readonly string[]): string | null {
  const said = workCount(label);
  if (said === null) return null;
  const text = bodyLines(body);
  const marks = [...new Set([...text.matchAll(/\(([가-하])\)/gu)].map((m) => `(${m[1]})`))];
  const filled = marks.filter((p) => hasPart(text, p)).length;
  // 작품 표시가 하나라도 있으면 그것만 센다 — 작품 목록은 출전만 읽어도 찬다. 표시 없는 지문은 출전 줄로, 출전도 없으면 제목 줄로 나눈 본문 수로
  const found = marks.length > 0 ? filled : sourcedWorks(body, titles) ?? titledWorks(body, titles);
  return found < COUNTS[said] ? `${said} 작품 가운데 일부` : null;
}

/**
 * 머리글이 가리키는 작품 범위들('(가)~(다)') — 물결표 모양·띄어쓰기는 같게.
 * @param label - 읽은 머리글
 * @returns 범위를 이은 글, 없으면 빈 글
 */
export function partRanges(label: string): string {
  return (label.normalize('NFKC').replace(/\s+/g, '').match(PART_RANGE_RE) ?? []).map((r) => r.replace(/\)[^(]\(/, ')~(')).join(',');
}

/** 작품명 괄호 · 지은이만 있는 줄 · 문장의 끝 */
const TITLE_RE = /[「『〈《<][^」』〉》>]{1,40}[」』〉》>]/u;
/** 줄표로 시작하는 줄은 지은이·작품명일 때만 — '— 그곳이 차마 꿈엔들 잊힐 리야.' 는 후렴이다(26R) */
const DASH_RE = /^[-–—―]/u;
const DASH_LINE_MAX = 14;
const BYLINE_RE = /^(?:출전|출처|[가-힣]{2,4}\s*[(（]\d{4}[)）]$)/u;
const SENTENCE_END_RE = /[다요까네라]["'”’]?[.?!…]/u;
const SOURCE_LINE_MAX = 80;

/** 출전 한 줄인가('- 김소월, 「진달래꽃」' · '출전: 김수영, 『거대한 뿌리』, 민음사, 1974.') — 작품 본문이 아니다 */
function isSourceLine(line: string): boolean {
  if (line.length > SOURCE_LINE_MAX || SENTENCE_END_RE.test(line)) return false;
  if (DASH_RE.test(line)) return TITLE_RE.test(line) || (!/[.。!?~]$/u.test(line) && (/[,，]/.test(line) || line.length <= DASH_LINE_MAX));
  return BYLINE_RE.test(line) || /[,，].*\d{4}[년)）.\s]*$/u.test(line) || (TITLE_RE.test(line) && (/[,，]/.test(line) || line.replace(TITLE_RE, '').trim().length <= 10));
}

/** 출전 줄은 버리되 같은 줄에 붙은 작품 표시('(나) 출전: …')는 남긴다 — 표시까지 버리면 빈 작품인 줄 모른다 */
function withoutSource(line: string): string {
  const mark = /^\(\s*[가-하]\s*\)/u.exec(line)?.[0] ?? '';
  return isSourceLine(line.slice(mark.length).trim()) ? mark : line;
}

/** 표시 뒤의 글이 이보다 짧으면 제목·지은이만 남은 것으로 본다(제목 줄은 빼고 센다 — 시조 한 수도 마흔 자가 넘는다) */
const PART_MIN_CHARS = 30;
const HEADING_RE = /<h([1-6])\b[^>]*>[\s\S]*?<\/h\1>/gi;

/** 본문에 함께 옮겨 적힌 안내문('다음 두 작품을 읽고 … 답을 고르시오.') — 작품 글로 세지 않는다 */
const INSTRUCTION_RE = /(?:다음|아래|윗글|물음|작품|\([가-하]\)).*(?:시오|세요|하라|고르라|바랍니다|(?:읽고|보고|참고|고려|맞게|대로).*것)\s*[.。]?\s*\)?$/u;

/** 낱말 풀이 각주('* 질화로: …'·'1) 해설피: …') — 작품 글로 세지 않는다(28R) */
const FOOTNOTE_RE = /^(?:[*†‡※]+\s*\S|(?:\(?\d{1,2}\)|주\s*\d*\))\s*[^:]{1,20}:)/u;

/** 본문 맨 앞의 안내문('다음 두 작품을 읽고 …') — 띄어쓰기를 걷은 글. 여러 줄로 나뉘어 있기도 하다(24·25R) */
const HEAD_NOTE_RE = /^[^가-힣(]*(?:다음(?!날|에|해|주|달|순간)|아래의?(?:글|시|작품|두|세)|제시된|\([가-하]\)[은는을를와과~,]).{0,40}?(?:읽고|보고|참고|바탕으로)/u;
const NOTE_END_RE = /(?:[.。]|시오|세요|것)\s*\)?$/u;
const NOTE_LINES_MAX = 4;

/** 맨 앞 안내문을 뗀 줄들 */
function withoutHeadNote(lines: string[]): string[] {
  const head = lines.slice(0, NOTE_LINES_MAX);
  if (!HEAD_NOTE_RE.test(head.join('').replace(/\s+/g, ''))) return lines;
  return lines.slice(Math.max(0, head.findIndex((line) => NOTE_END_RE.test(line))) + 1);
}

/** 줄마다의 보이는 글 — 그림은 글이 있는 것으로 친다, 제목 줄은 작품 표시만 남긴다 */
function blockLines(html: string): string[] {
  return withoutHeadNote(html.replace(HEADING_RE, (h) => (h.match(/\([가-하]\)/gu) ?? []).join('')).replace(/<(?:img|figure)\b[^>]*>/gi, '그림'.repeat(PART_MIN_CHARS))
    .split(/<\/?(?:p|div|br|li|tr|blockquote|h[1-6])\b[^>]*>/i).map((line) => textOf(line).normalize('NFKC').trim()).filter((line) => line !== '' && !INSTRUCTION_RE.test(line) && !FOOTNOTE_RE.test(line)));
}

/** 출전 줄을 뺀 본문 글 */
const bodyLines = (html: string): string => blockLines(html).map(withoutSource).join('').replace(/\s+/g, '');

/** 작품 표시 뒤에 본문이 있는가 */
const hasPart = (text: string, part: string): boolean =>
  text.split(part).slice(1).some((rest) => rest.split(/\([가-하]\)/u)[0].length >= PART_MIN_CHARS);

const PART_LETTERS = '가나다라마바사아자차카타파하';

/**
 * 머리글이 가리키는데 지문에 없는 작품 — '(가)~(다)' 인데 본문에 '(다)' 가 없거나 표시·제목만 있고 글이 없으면 한 작품을 통째로 놓쳤을 수 있다.
 * @param label - 읽은 그대로의 머리글
 * @param body - 지문 본문과 작품 표시를 이은 글
 * @returns 없는 표시들
 */
export function missingParts(label: string, body: string): string[] {
  const text = bodyLines(body);
  const said = label.normalize('NFKC').replace(/\s+/g, '');
  // 이름을 댄 작품 모두('(가), (나), (다)') + 물결표 사이의 작품
  const named = [...said.matchAll(/\(([가-하])\)/gu)].map((m) => m[1]);
  const between = [...said.matchAll(/\(([가-하])\)[~\-∼〜]\(([가-하])\)/gu)].flatMap((m) => {
    const [from, to] = [PART_LETTERS.indexOf(m[1]), PART_LETTERS.indexOf(m[2])];
    return from >= 0 && to > from ? [...PART_LETTERS.slice(from, to + 1)] : [];
  });
  return [...new Set([...named, ...between])].filter((c) => PART_LETTERS.includes(c)).sort().map((c) => `(${c})`).filter((p) => !hasPart(text, p));
}

/**
 * 머리글의 번호 범위 — 뒤에 이름·조건이 붙었어도 앞의 번호만.
 * @param label - 다듬은 머리글
 * @returns 번호 범위와 꼬리가 있는가
 */
export function labelRange(label: string): { range: string; tail: boolean } {
  const m = LABEL_TAIL_RE.exec(label);
  return m ? { range: m[1].trim(), tail: m[2].trim() !== '' } : { range: label.trim(), tail: false };
}

/**
 * 묶음의 지문 머리글을 모두 다듬는다(원본은 그대로).
 * @param batches - 묶음
 * @returns 다듬은 묶음
 */
export function withCleanLabels(batches: readonly OwnerBatch[]): OwnerBatch[] {
  return batches.map((b) => ({
    ...b,
    draft: { ...b.draft, items: b.draft.items.map((it) => (it.kind === 'passage' ? { ...it, label: it.label === null ? null : photoLabel(it.label) } : it)) },
  }));
}

/**
 * 조각 잇기 알림을 뺀다.
 * @param warnings - 공용 병합의 경고
 * @returns 남는 경고
 */
export function withoutJoinNotes(warnings: readonly OcrWarning[]): OcrWarning[] {
  return warnings.filter((w) => !JOIN_NOTE_RE.test(typeof w === 'string' ? w : w.message));
}

/** 한 경고에 머리글마다 보일 글자 수 · 다른 곳 앞에 보일 글자 수 */
const PAIR_CHARS = 100;
const PAIR_BEFORE = 30;

/**
 * 어긋난 두 머리글을 경고에 실을 만큼 — 길면 **처음 달라지는 곳** 둘레를 보인다(앞만 보이면 다른 곳이 잘렸다).
 * @param a - 머리글
 * @param b - 다른 읽기의 머리글
 * @returns 보일 두 글
 */
export function labelPair(a: string, b: string): [string, string] {
  const [x, y] = [[...a], [...b]];
  const same = x.findIndex((c, i) => c !== y[i]);
  const from = Math.max(x.length, y.length) <= PAIR_CHARS ? 0 : Math.max(0, (same < 0 ? x.length : same) - PAIR_BEFORE);
  const cut = (t: string[]) => `${from > 0 ? '…' : ''}${t.slice(from, from + PAIR_CHARS).join('')}${t.length > from + PAIR_CHARS ? '…' : ''}`;
  return [cut(x), cut(y)];
}
