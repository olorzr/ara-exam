/**
 * 학생 채점지의 표식으로 정답을 정한다(순수 함수).
 *
 * 사진은 학생이 푼 시험지라 정답표가 없다. 선생님이 채점한 표식만 믿는다:
 *  · 객관식 + 맞음(○) + 고른 번호 → 그 번호(근거 '맞은 문항의 고른 번호')
 *  · 틀림(/) + 옆에 고쳐 적은 올바른 답 → 그 답(근거 '고쳐 적은 답') — 객관식은 번호 꼴로, 주관식은 띄어쓰기만 다듬은 글로
 *    (주관식도 '둘 중 하나'·여럿 늘어놓기로 읽히면 비우고 알린다 — `textAnswerAmbiguous`, 코덱스 28R)
 *  · 그 밖·서술형 → 비움(선생님이 확인 화면에서 넣는다 — 서술형은 채점 기준이 따로라 고쳐 적은 글을 답으로 믿지 않는다)
 * 지피티 읽기와 클로드 읽기를 **따로** 정해 다르면 비우고 경고한다 — 틀린 정답이 은행에 들어가는 것이 가장 나쁘다.
 */
import { DRAFT_LIMITS, type AnswerSource, type DraftQuestionType } from './types';

/** 채점 표식 */
export type MarkKind = 'correct' | 'wrong' | 'none';

/** 한 문항의 표식 읽기 */
export interface ProblemMark {
  /** 학생이 고른 선지 번호(1~5) — 못 읽었거나 안 골랐으면 null */
  markedChoice: number | null;
  mark: MarkKind | null;
  /** 틀린 문항 옆에 선생님·학생이 고쳐 적은 답(글자 그대로) */
  correctedAnswer: string | null;
  /** 한 읽기가 같은 자리에 다른 표식을 둘 이상 냈다 — 어느 쪽도 믿지 않는다(코덱스 13R, photo-marks.readMarks) */
  conflict?: true;
}

/** 정답 결정 */
export interface AnswerDecision {
  answer: string | null;
  source: AnswerSource;
  /** 경고 코드(지피티·클로드가 달랐다 등) */
  warning: 'answer_marks_differ' | 'answer_marks_unchecked' | 'answer_correction_unclear' | null;
}

/**
 * 고쳐 적은 답을 읽어 믿는 길이(글자) — 표식 스키마의 maxLength 이기도 하다. 모델이 이 길이에서 잘라 냈을 수 있어 **이 길이 이상**
 * 이면 두 읽기가 같아도 믿지 않는다(비우고 `answer_correction_unclear`). 예전엔 두 읽기를 40자로 자른 뒤 견줘, 앞 40자만 같은
 * 다른 답이 '합의된 답' 으로 들어갔다(코덱스 12R) — 이제 읽기는 자르지 않고 전체를 견준다(자르기는 저장 상한에서만)
 */
export const CORRECTED_ANSWER_MAX = 200;

/** 객관식 정답 꼴(초안 스키마와 같다) */
export const CHOICE_ANSWER_RE = /^([1-5](,[1-5])*|[1-5]or[1-5])$/;
const CIRCLED: Record<string, string> = { '①': '1', '②': '2', '③': '3', '④': '4', '⑤': '5' };

/** 고쳐 적은 답의 토큰 사이 구분 — 빗금은 구분이 아니다(아래 EITHER_RE) */
const TOKEN_SEP_RE = /[,\s·、]+/;
/**
 * '둘 중 하나' 로 읽힐 수 있는 표기 — '②/④'·'2 또는 4'·'2or4'. 복수 정답(둘 다)인지 복수 인정(하나만 골라도)인지 모르니
 * 비우고 알린다 — 선생님이 2,4 / 2or4 를 직접 정한다(코덱스 13R)
 */
const EITHER_RE = /[/／|]|또는|혹은|or/i;
/** 여럿을 늘어놓은 표기 — 쉼표·쌍반점·별표(주관식 고쳐 적은 답만, 코덱스 28R) */
const LIST_RE = /[,，、;；*＊★※]/;

/**
 * 주관식 고쳐 적은 답이 '둘 중 하나'(빗금·또는·혹은·or — 객관식과 같은 `EITHER_RE`)거나 여럿 늘어놓기(쉼표·별표)로 읽히는가 —
 * '은유법 또는 직유법' 을 통째로 정답에 넣었다(코덱스 28R). 어느 쪽이 정답인지·둘 다 인정인지 모르니 비우고 선생님이 넣는다.
 * @param raw - 읽은 글자
 * @returns 애매하면 true
 */
export function textAnswerAmbiguous(raw: string): boolean {
  return EITHER_RE.test(raw) || LIST_RE.test(raw);
}

/** 선지 번호 하나의 표기 — '4' · '4번' · '(4)' · '（4）' · '④' · '④번' */
const SINGLE_CHOICE_RE = /^(?:([1-5])번?|\(([1-5])\)|（([1-5])）|([①-⑤])번?)$/;

/**
 * 토큰 하나를 선지 번호로 읽는다 — 동그라미 숫자를 잇달아 쓴 것('②④')만 여럿으로 가르고, 아라비아 숫자가 붙은 것('12')은
 * 1·2 인지 12 인지 모르니 읽지 않는다(코덱스 11R).
 * @param token - 구분자로 가른 조각
 * @returns 번호들, 못 읽으면 null
 */
function choiceToken(token: string): string[] | null {
  if (/^[①-⑤]{2,}$/.test(token)) return [...token].map((c) => CIRCLED[c]);
  const m = SINGLE_CHOICE_RE.exec(token);
  if (!m) return null;
  const hit = m[1] ?? m[2] ?? m[3] ?? m[4];
  return [CIRCLED[hit] ?? hit];
}

/**
 * 고쳐 적은 답을 정답 꼴로 바꾼다('③' → '3', '(4)' → '4', '② ④' → '2,4'). 토큰을 통째로 읽고 하나라도 못 읽으면 null
 * ('12' 는 복수 정답 1,2 로 바꾸지 않는다 — 애매하면 비우고 경고한다, 코덱스 11R).
 * @param raw - 읽은 글자
 * @returns 정답 꼴, 아니면 null
 */
export function normalizeChoiceAnswer(raw: string | null): string | null {
  if (EITHER_RE.test(raw ?? '')) return null;
  const tokens = (raw ?? '').trim().split(TOKEN_SEP_RE).filter(Boolean);
  if (tokens.length === 0) return null;
  const digits: string[] = [];
  for (const token of tokens) {
    const read = choiceToken(token);
    if (!read) return null;
    digits.push(...read);
  }
  const answer = [...new Set(digits)].sort().join(',');
  return CHOICE_ANSWER_RE.test(answer) ? answer : null;
}

/** 비움 */
const EMPTY = { answer: null, source: '비움' } as const;

/** 표식 하나의 결정 — `unclear` 는 틀림 옆에 무언가 적혔는데 선지 번호로 못 읽은 것 */
type MarkDecision = Pick<AnswerDecision, 'answer' | 'source'> & { unclear?: boolean };

/**
 * 주관식 고쳐 적은 답을 다듬는다 — 공백 무리를 한 칸으로, 앞뒤를 걷는다.
 * @param raw - 읽은 글자
 * @returns 다듬은 글, 비었거나 정답 상한을 넘으면 null
 */
export function normalizeTextAnswer(raw: string | null): string | null {
  const text = (raw ?? '').replace(/\s+/g, ' ').trim();
  return text && [...text].length <= DRAFT_LIMITS.answer ? text : null;
}

/**
 * 표식 하나로 정답을 정한다.
 * @param type - 문항 유형
 * @param mark - 표식 읽기(없으면 null)
 * @returns 정답과 근거
 */
export function decideFromMark(type: DraftQuestionType, mark: ProblemMark | null): MarkDecision {
  if (type === '서술형' || !mark) return EMPTY;
  const raw = mark.mark === 'wrong' ? (mark.correctedAnswer ?? '').trim() : '';
  // 길이 검사는 정규화보다 먼저 — 잘렸을 수 있는 읽기는 객관식 번호로 줄여도 믿지 않는다(코덱스 13R)
  if ([...raw].length >= CORRECTED_ANSWER_MAX) return { ...EMPTY, unclear: true };
  if (type === '주관식') {
    if (!raw) return EMPTY;
    if (textAnswerAmbiguous(raw)) return { ...EMPTY, unclear: true };
    const fixed = normalizeTextAnswer(raw);
    return fixed ? { answer: fixed, source: '고쳐 적은 답' } : { ...EMPTY, unclear: true };
  }
  if (mark.mark === 'correct' && mark.markedChoice !== null && mark.markedChoice >= 1 && mark.markedChoice <= 5) {
    return { answer: String(mark.markedChoice), source: '맞은 문항의 고른 번호' };
  }
  if (mark.mark === 'wrong') {
    const fixed = normalizeChoiceAnswer(raw);
    if (fixed) return { answer: fixed, source: '고쳐 적은 답' };
    if (raw) return { ...EMPTY, unclear: true };
  }
  return EMPTY;
}

/**
 * 지피티·클로드 두 읽기로 정답을 정한다. 다르면 비우고 경고한다.
 * @param type - 문항 유형
 * @param gpt - 전사(지피티)의 표식 — 묶음끼리 어긋났으면 호출부가 null 을 넘긴다
 * @param claude - 교정(클로드)의 표식, 교정을 못 했으면 null
 * @returns 정답 결정
 */
export function answerFromMarks(type: DraftQuestionType, gpt: ProblemMark | null, claude: ProblemMark | null): AnswerDecision {
  // 한 읽기 안에서 같은 문항에 표식이 엇갈렸으면 다른 읽기와 같아 보여도 비운다(코덱스 13R)
  if (gpt?.conflict || claude?.conflict) return { ...EMPTY, warning: 'answer_marks_differ' };
  const a = decideFromMark(type, gpt);
  const b = decideFromMark(type, claude);
  // 둘 다 비었어도 고쳐 적은 답을 못 읽었으면(같게 읽었어도) 비우고 알린다 — 말없이 비우면 선생님이 놓친다
  if (a.answer === null && b.answer === null) return { ...EMPTY, warning: a.unclear || b.unclear ? 'answer_correction_unclear' : null };
  if (!claude) return { ...EMPTY, warning: 'answer_marks_unchecked' };
  if (a.answer !== b.answer || a.source !== b.source) return { ...EMPTY, warning: 'answer_marks_differ' };
  return { answer: a.answer, source: a.source, warning: null };
}
