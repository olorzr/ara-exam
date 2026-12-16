import { backgroundOf } from './choice-background';
import { bareText } from './choice-table';
import { ODD_SPACE_CLASS } from './invisible';

/** 선지를 조각으로 — 태그 · 태그가 아닌 글 · 짝 없는 `<` (sql/138 mini_mock_choice_key 와 같은 식) */
const KEY_TOKEN_RE = /<[^>]*>|[^<]+|</g;
/** 줄바꿈 태그의 문법 — `<br>`·`<br/>`·`<br 속성…>` 만(sql/138 mini_mock_choice_key 와 같은 식, 코덱스 r51 — 단어 경계 `\b` 는
 *  SQL 의 `\y` 와 한글 앞에서 갈렸다) */
export const KEY_BREAK_RE = /^<br(?:[ \t\n\f\r][^>]*|\/)?>$/i;
/** `br` 로 시작하는 태그 — 위 문법 밖이면(닫는 `</br>` 은 브라우저가 줄바꿈으로 읽는다, `<br한/>` …) 견줄 수 없다(코덱스 r51) */
export const KEY_BR_TAG_RE = /^<\/?br/i;
const KEY_MARK_RE = /^<(\/?)(u|strong|em|s|code)(?:[ \t\n\f\r][^>]*)?>$/i;
/** 태그 이름 — 여닫는 차례를 볼 때(선지에 드는 태그는 u·strong·em·s·code·span·br 뿐이다, sql/138 mini_mock_inline_plain) */
const KEY_TAG_NAME_RE = /^<(\/?)([a-z][a-z0-9]*)/i;
/** 아는 엔티티 — `&amp;` 는 맨 나중(`&amp;lt;` 가 `<` 가 되지 않게) */
const KEY_ENTITIES: readonly (readonly [string, string])[] = [
  ['&lt;', '<'], ['&gt;', '>'], ['&quot;', '"'], ['&#39;', "'"], ['&apos;', "'"], ['&amp;', '&'],
];
/** HTML 이 한 칸으로 접는 띄어쓰기 묶음 */
const KEY_SPACE_RE = /[\t\n\f\r ]+/g;
/** 견줄 수 없는 선지 — 띄어쓰기로 안 접히는 안 보이는 글자(nbsp 엔티티 포함)·아는 엔티티 밖의 `&` (sql/138 과 같은 식) */
const UNCLEAR_CHAR_RE = new RegExp(`[${ODD_SPACE_CLASS}]|&(?!(?:lt|gt|quot|apos|amp|#39);)`, 'u');
/** 스스로 닫는 줄바꿈 밖의 태그(`<u/>` — 브라우저는 여는 태그로 읽는다) */
const SELF_CLOSING_RE = /\/>$/;
/** 꾸밈 이름 차례 — 겹친 꾸밈을 늘 같은 글로 적는다 */
const MARK_ORDER = ['code', 'em', 's', 'strong', 'u'] as const;
/** 모르는 엔티티(또는 엔티티가 아닌 `&`) — sql/138 mini_mock_choices_filled 의 같은 정규식 */
const UNKNOWN_ENTITY_RE = /&(?!(?:nbsp|lt|gt|quot|apos|amp|#160|#x[aA]0|#39);)/;

/** 견줄 글의 한 칸 — 같은 꾸밈의 글 묶음, 또는 줄바꿈(`marks === null`) */
interface KeyRun {
  marks: string | null;
  text: string;
}

/**
 * 글 조각의 화면 글 — 엔티티를 풀고 안 보이는 글자 묶음을 한 칸으로 접는다
 * @param token - 태그가 아닌 글
 * @returns 화면 글
 */
function decodeText(token: string): string {
  let text = token;
  for (const [entity, plain] of KEY_ENTITIES) text = text.split(entity).join(plain);
  return text.replace(KEY_SPACE_RE, ' ');
}

/**
 * 줄 끝의 칸을 걷는다 — 걷어 빈 칸이 되면 그 묶음을 뺀다
 * @param runs - 지금까지의 칸들
 */
function trimLineEnd(runs: KeyRun[]): void {
  const last = runs[runs.length - 1];
  if (!last || last.marks === null || !last.text.endsWith(' ')) return;
  last.text = last.text.slice(0, -1);
  if (last.text === '') runs.pop();
}

/**
 * 선지를 견줄 글 — 인쇄된 두 선지가 같아 보이면 같은 글이 된다(코덱스 r47·r48·r49). **견줄 수 없는 선지는 null** 이다(코덱스 r50 —
 * 견주는 규칙을 넓히는 대신 그런 문항을 받지 않는다): 띄어쓰기로 안 접히는 안 보이는 글자(nbsp·폭 없는 글자 — 인쇄 간격이 글자와
 * 따로 논다), 아는 엔티티 밖의 `&`(nbsp 엔티티 포함), 스스로 닫는 꾸밈 태그(`<u/>`), 꾸밈이 열린 채 `<br>` 을 넘는 선지(표 선지는
 * `<br>` 에서 칸이 갈려 다음 칸의 꾸밈이 풀린다). 글자마다 붙은 꾸밈(u·strong·em·s·code —
 * 이름은 대소문자 무시, 겹친 차례·쪼갠 태그·빈 태그와 상관없이 집합으로 — 배경색은 `bg`, 코덱스 r55)과 함께 적고, 실제 줄바꿈 `<br>` 은 글이 아닌 표시로
 * 남긴다(엔티티로 적은 `&lt;br&gt;` 는 글자 그대로 찍혀 다르다). 그 밖의 태그는 걷고, 아는 엔티티를 풀고, 안 보이는 글자 묶음은
 * 한 칸으로 접고(HTML 띄어쓰기만 남는다), 브라우저처럼 이어진 칸은 첫 칸만 남기고 줄 앞뒤 칸·앞뒤 줄바꿈을 걷는다. 띄어쓰기를 아예 걷지 않는다 —
 * 띄어쓰기 문항은 선지가 띄어쓰기만 다르다(sql/138 mini_mock_choice_key)
 * @param choice - 선지 HTML
 * @returns 견줄 글(견줄 수 없으면 null)
 */
export function choiceKey(choice: string): string | null {
  if (UNCLEAR_CHAR_RE.test(choice)) return null;
  const open = new Map<string, number>(MARK_ORDER.map((m) => [m, 0]));
  const runs: KeyRun[] = [];
  let lastSpace = true;
  // 네모(code)는 요소마다 테두리를 그린다 — 몇째 네모인지 적어 `<code>가</code><code>나</code>` 와 `<code>가나</code>` 를 가른다(코덱스 r52)
  let codeBox = 0;
  let codeFilled = false;
  // 여닫는 차례가 어긋난 태그(`<span><code>가</span>나</code>`)는 브라우저가 고쳐 네모를 나눠 그린다 — 견줄 수 없다(코덱스 r53)
  const stack: string[] = [];
  // 열린 태그마다 배경색이 있는가(stack 과 같은 차례) — 배경색만 다른 선지는 다르게 찍힌다(코덱스 r55, choice-background.ts)
  const bgStack: boolean[] = [];
  for (const token of choice.match(KEY_TOKEN_RE) ?? []) {
    if (badTag(token, stack)) return null;
    if (!trackBackground(token, bgStack)) return null;
    if (KEY_BREAK_RE.test(token)) {
      if ([...open.values()].some((count) => count > 0) || bgStack.includes(true)) return null;
      trimLineEnd(runs);
      if (runs.length > 0) runs.push({ marks: null, text: '' });
      lastSpace = true;
      continue;
    }
    const mark = KEY_MARK_RE.exec(token);
    if (mark) {
      const name = mark[2].toLowerCase();
      const count = open.get(name) ?? 0;
      if (name === 'code' && !mark[1]) {
        // 겹친 네모(테두리 둘)와 빈 네모(글 없이 테두리만)는 견줄 수 없다
        if (count > 0) return null;
        codeBox += 1;
        codeFilled = false;
      }
      if (name === 'code' && mark[1] && count === 1 && !codeFilled) return null;
      open.set(name, mark[1] ? Math.max(count - 1, 0) : count + 1);
      continue;
    }
    if (token.length > 1 && token.startsWith('<')) continue;
    let text = decodeText(token);
    if (lastSpace && text.startsWith(' ')) text = text.slice(1);
    if (text === '') continue;
    lastSpace = text.endsWith(' ');
    // 띄어쓰기뿐인 네모는 줄 끝 칸 걷기에 사라진다 — 보이는 글자가 있어야 채운 네모다(코덱스 r53)
    if ((open.get('code') ?? 0) > 0 && text.trim() !== '') codeFilled = true;
    const marks = [...MARK_ORDER.filter((m) => (open.get(m) ?? 0) > 0)
      .map((m) => (m === 'code' ? `code:${codeBox}` : m)), ...(bgStack.includes(true) ? ['bg'] : [])].join(',');
    const last = runs[runs.length - 1];
    if (last && last.marks === marks) last.text += text;
    else runs.push({ marks, text });
  }
  // 끝까지 열린 태그(`가<code> `)는 닫는 태그의 빈 네모 검사를 건너뛴다 — 견줄 수 없다(코덱스 r54)
  if (stack.length > 0) return null;
  trimLineEnd(runs);
  while (runs.length > 0 && runs[runs.length - 1].marks === null) runs.pop();
  // 같은 글자를 조합형·완성형으로 적어도 같게 찍힌다 — 묶음마다 NFC 로 맞춘다(코덱스 r52 — `cafe\u0301` 와 `caf\u00e9`)
  return runs.map((run) => (run.marks === null ? '{br}'
    : `{${run.marks}}${run.text.normalize('NFC').replace(/\\/g, '\\\\').replace(/\{/g, '\\{')}`)).join('');
}

/**
 * 태그의 배경색을 쌓는다 — 여는 태그는 배경 유무를 올리고 닫는 태그는 내린다(badTag 가 차례를 이미 확인했다)
 * @param token - 조각(태그가 아니거나 줄바꿈이면 그냥 지난다)
 * @param bgStack - 열린 태그마다 배경색이 있는가(고친다)
 * @returns 견줄 수 있으면 true(배경 값을 견줄 수 없으면 false)
 */
function trackBackground(token: string, bgStack: boolean[]): boolean {
  if (KEY_BREAK_RE.test(token)) return true;
  const tag = KEY_TAG_NAME_RE.exec(token);
  if (!tag) return true;
  if (tag[1]) {
    bgStack.pop();
    return true;
  }
  const bg = backgroundOf(token);
  if (bg === null) return false;
  bgStack.push(bg === 'bg');
  return true;
}

/**
 * 견줄 수 없게 만드는 태그인가 — `br` 문법 밖의 br 태그(`</br>`·`<br한/>`), 스스로 닫는 꾸밈 태그(`<u/>`), 여닫는 차례가 어긋난 태그
 * @param token - 조각
 * @param stack - 열린 태그 이름들(고친다)
 * @returns 견줄 수 없으면 true
 */
function badTag(token: string, stack: string[]): boolean {
  if (KEY_BREAK_RE.test(token)) return false;
  if (KEY_BR_TAG_RE.test(token)) return true;
  if (token.startsWith('<') && SELF_CLOSING_RE.test(token)) return true;
  return !nestOk(token, stack);
}

/**
 * 태그의 여닫는 차례를 쌓는다 — 여는 태그는 올리고, 닫는 태그는 맨 위와 같아야 내린다(sql/138 mini_mock_choice_key 와 같은 식)
 * @param token - 태그 조각(태그가 아니면 그냥 지난다)
 * @param stack - 열린 태그 이름들(고친다)
 * @returns 차례가 맞으면 true(짝 없는 닫는 태그·어긋난 차례는 false)
 */
function nestOk(token: string, stack: string[]): boolean {
  const tag = KEY_TAG_NAME_RE.exec(token);
  if (!tag) return true;
  const name = tag[2].toLowerCase();
  if (!tag[1]) {
    stack.push(name);
    return true;
  }
  return stack.pop() === name;
}

/**
 * 모르는 엔티티(또는 엔티티가 아닌 `&`)가 들었나 — 견줄 글을 만들 수 없어 받지 않는다(코덱스 r48 — `&middot;` 와 `·` 를
 * 다르게 보면 같은 선지 둘이 지나간다)
 * @param choice - 선지 HTML
 * @returns 들었으면 true
 */
export function hasUnknownEntity(choice: string): boolean {
  return UNKNOWN_ENTITY_RE.test(choice);
}

/** 짝 선지(㉮ ㉯ 표)의 줄 — 인쇄기(paired-choices.ts ROW)는 `<u>㉮</u>` 로 시작하고 `<br><u>㉯</u>` 가 있는 선지를 두 칸으로
 *  가르고 표지와 그 뒤 띄어쓰기를 뗀다. 띄어쓰기는 HTML 띄어쓰기만(그 밖의 공백 글자는 choiceKey 가 이미 받지 않는다) */
export const ROW_HEAD_RE = /^<u>㉮<\/u>/i;
export const ROW_SPLIT_RE = /<br[ \t\n\f\r]*\/?[ \t\n\f\r]*>[ \t\n\f\r]*<u>㉯<\/u>/i;
const ROW_SPLIT_ALL_RE = new RegExp(ROW_SPLIT_RE.source, 'gi');

/**
 * 짝 선지 줄의 견줄 글 — 두 칸을 따로 견줄 글로 만들어 잇는다(칸 앞뒤 띄어쓰기는 표 칸에서 안 보인다, 코덱스 r51).
 * 짝 선지 꼴이 아니면 undefined, 견줄 수 없으면(칸 가름이 둘이 아님 · 칸을 견줄 수 없음) null. sql/138 mini_mock_row_key 와 같은 식
 * @param choice - 선지 HTML
 * @returns 견줄 글 · null · undefined
 */
export function rowKey(choice: string): string | null | undefined {
  if (!ROW_HEAD_RE.test(choice) || !ROW_SPLIT_RE.test(choice)) return undefined;
  const cells = choice.replace(ROW_HEAD_RE, '').split(ROW_SPLIT_ALL_RE);
  if (cells.length !== 2) return null;
  const [first, second] = cells.map(choiceKey);
  return first === null || second === null ? null : `${first}{cell}${second}`;
}

/** 선지 번호 차례 */
const CHOICE_NUMBERS = '①②③④⑤';

/**
 * 다섯 선지가 저마다 제 번호(①~⑤)로 시작하는가 — 원본 번호가 글에 남은 것이라 인쇄하면 번호가 두 번 찍히고, 번호만 다른 같은 글
 * 둘이 겹침 판정을 지나간다(코덱스 r133, sql/138 mini_mock_choices_filled 와 같은 식)
 * @param choices - 선지 HTML 들
 * @returns 그렇다면 true
 */
export function hasNumberedChoices(choices: readonly string[]): boolean {
  return choices.length === CHOICE_NUMBERS.length
    && choices.every((choice, i) => bareText(choice).startsWith(CHOICE_NUMBERS[i]));
}

/**
 * 같은 글로 찍히는 선지가 둘 이상인가(또는 견줄 수 없는 선지가 있나) — 정답과 같은 오답 선지가 있으면 맞게 고른 학생이
 * 틀린 것으로 채점된다(sql/138 mini_mock_choices_filled 의 모르는 엔티티 거절 + count(DISTINCT …) 와 같은 판정)
 * @param choices - 선지 HTML 들
 * @returns 겹치거나 견줄 수 없으면 true
 */
export function hasDuplicateChoices(choices: readonly string[]): boolean {
  if (choices.some(hasUnknownEntity) || hasNumberedChoices(choices)) return true;
  const keys = choices.map(choiceKey);
  if (keys.includes(null)) return true;
  if (new Set(keys).size !== choices.length) return true;
  // 다섯 선지가 다 짝 선지 꼴이면 표로 찍힐 수 있다 — 발문 머리글과 상관없이 칸끼리도 견준다(더 엄하게만 본다, 코덱스 r51)
  const rows = choices.map(rowKey);
  if (rows.some((row) => row === undefined)) return false;
  return rows.includes(null) || new Set(rows).size !== choices.length;
}
