import { describe, expect, it } from 'vitest';
import { CORRECTED_ANSWER_MAX, answerFromMarks, decideFromMark, normalizeChoiceAnswer, normalizeTextAnswer, textAnswerAmbiguous, type ProblemMark } from './answers';

const right = (n: number): ProblemMark => ({ markedChoice: n, mark: 'correct', correctedAnswer: null });
const wrong = (n: number | null, fixed: string | null): ProblemMark => ({ markedChoice: n, mark: 'wrong', correctedAnswer: fixed });

describe('normalizeChoiceAnswer', () => {
  it('동그라미 숫자·번·여러 개를 정답 꼴로', () => {
    expect(normalizeChoiceAnswer('③')).toBe('3');
    expect(normalizeChoiceAnswer('4번')).toBe('4');
    expect(normalizeChoiceAnswer('④, ②')).toBe('2,4');
  });

  it('선지 번호가 아닌 글자가 섞이면 null', () => {
    expect(normalizeChoiceAnswer('6')).toBeNull();
    expect(normalizeChoiceAnswer('ㄱ, ㄴ')).toBeNull();
    expect(normalizeChoiceAnswer('3이 아니라 4')).toBeNull();
    expect(normalizeChoiceAnswer(null)).toBeNull();
  });

  it('토큰을 통째로 읽는다 — (4)·④번은 받고, 붙은 아라비아 숫자(12)는 애매해 null(코덱스 11R)', () => {
    expect(normalizeChoiceAnswer('(4)')).toBe('4');
    expect(normalizeChoiceAnswer('（2）')).toBe('2');
    expect(normalizeChoiceAnswer('④번')).toBe('4');
    expect(normalizeChoiceAnswer('②④')).toBe('2,4');
    expect(normalizeChoiceAnswer('1, 2')).toBe('1,2');
    expect(normalizeChoiceAnswer('12')).toBeNull();
    expect(normalizeChoiceAnswer('(12)')).toBeNull();
    expect(normalizeChoiceAnswer('4)')).toBeNull();
  });
});

describe('normalizeTextAnswer', () => {
  it('공백을 다듬고 빈 글·상한 초과는 null', () => {
    expect(normalizeTextAnswer(' a \t b ')).toBe('a b');
    expect(normalizeTextAnswer(' ')).toBeNull();
    expect(normalizeTextAnswer(null)).toBeNull();
    expect(normalizeTextAnswer('가'.repeat(2001))).toBeNull();
  });
});

describe('decideFromMark', () => {
  it('객관식 + 맞음 + 고른 번호 → 그 번호', () => {
    expect(decideFromMark('객관식', right(2))).toEqual({ answer: '2', source: '맞은 문항의 고른 번호' });
  });

  it('틀림 + 고쳐 적은 올바른 답 → 그 답', () => {
    expect(decideFromMark('객관식', wrong(1, '④'))).toEqual({ answer: '4', source: '고쳐 적은 답' });
  });

  it('틀림인데 고쳐 적은 답이 없거나 이상하면 비움', () => {
    expect(decideFromMark('객관식', wrong(1, null))).toEqual({ answer: null, source: '비움' });
    expect(decideFromMark('객관식', wrong(1, '정답 없음'))).toEqual({ answer: null, source: '비움', unclear: true });
  });

  it('주관식 + 틀림 + 고쳐 적은 답 → 다듬은 그 글', () => {
    expect(decideFromMark('주관식', wrong(null, '  감각적  \n 이미지 '))).toEqual({ answer: '감각적 이미지', source: '고쳐 적은 답' });
    expect(decideFromMark('주관식', right(2))).toEqual({ answer: null, source: '비움' });
    expect(decideFromMark('주관식', wrong(null, '   '))).toEqual({ answer: null, source: '비움' });
  });

  it('주관식 고쳐 적은 답이 두 읽기에서 같을 때만 정답', () => {
    expect(answerFromMarks('주관식', wrong(null, '은유법'), wrong(null, ' 은유법 '))).toEqual({ answer: '은유법', source: '고쳐 적은 답', warning: null });
    expect(answerFromMarks('주관식', wrong(null, '은유법'), wrong(null, '직유법')).warning).toBe('answer_marks_differ');
  });

  it('서술형·표식 없음은 비움', () => {
    expect(decideFromMark('서술형', right(2))).toEqual({ answer: null, source: '비움' });
    expect(decideFromMark('서술형', wrong(null, '모범 답안'))).toEqual({ answer: null, source: '비움' });
    expect(decideFromMark('객관식', null)).toEqual({ answer: null, source: '비움' });
    expect(decideFromMark('객관식', { markedChoice: 3, mark: 'none', correctedAnswer: null }).answer).toBeNull();
  });

  it('맞음인데 고른 번호를 못 읽었으면 비움', () => {
    expect(decideFromMark('객관식', { markedChoice: null, mark: 'correct', correctedAnswer: null }).answer).toBeNull();
  });
});

describe('answerFromMarks', () => {
  it('두 읽기가 같으면 그 답', () => {
    expect(answerFromMarks('객관식', right(3), right(3))).toEqual({ answer: '3', source: '맞은 문항의 고른 번호', warning: null });
  });

  it('두 읽기가 다르면 비우고 경고', () => {
    expect(answerFromMarks('객관식', right(3), right(4))).toEqual({ answer: null, source: '비움', warning: 'answer_marks_differ' });
    expect(answerFromMarks('객관식', right(3), wrong(3, '5'))).toMatchObject({ answer: null, warning: 'answer_marks_differ' });
  });

  it('클로드 읽기가 없으면 확인 못 한 것으로 비운다', () => {
    expect(answerFromMarks('객관식', right(3), null)).toEqual({ answer: null, source: '비움', warning: 'answer_marks_unchecked' });
  });

  it('둘 다 비움이면 경고 없음', () => {
    expect(answerFromMarks('서술형', right(1), right(1))).toEqual({ answer: null, source: '비움', warning: null });
    expect(answerFromMarks('객관식', null, null).warning).toBeNull();
  });

  it('고쳐 적은 답이 애매하면 두 읽기가 같아도 비우고 경고(코덱스 11R)', () => {
    expect(answerFromMarks('객관식', wrong(1, '12'), wrong(1, '12'))).toEqual({ answer: null, source: '비움', warning: 'answer_correction_unclear' });
    expect(answerFromMarks('객관식', wrong(1, '(4)'), wrong(1, '4번'))).toEqual({ answer: '4', source: '고쳐 적은 답', warning: null });
  });

  it('둘 중 하나로 읽힐 표기·너무 긴 읽기·엇갈린 표식은 비우고 알린다(코덱스 13R)', () => {
    for (const fixed of ['②/④', '2/4', '2 또는 4', '2or4', '② 혹은 ④']) {
      expect(answerFromMarks('객관식', wrong(1, fixed), wrong(1, fixed))).toEqual({ answer: null, source: '비움', warning: 'answer_correction_unclear' });
    }
    expect(answerFromMarks('객관식', wrong(1, '② ④'), wrong(1, '②④')).answer).toBe('2,4');
    const long = Array.from({ length: 70 }, () => '3').join(', ');
    expect(normalizeChoiceAnswer(long)).toBe('3');
    expect(answerFromMarks('객관식', wrong(1, long), wrong(1, long)).warning).toBe('answer_correction_unclear');
    const conflict: ProblemMark = { markedChoice: null, mark: null, correctedAnswer: null, conflict: true };
    expect(answerFromMarks('객관식', conflict, right(2))).toEqual({ answer: null, source: '비움', warning: 'answer_marks_differ' });
    expect(answerFromMarks('객관식', right(2), conflict).warning).toBe('answer_marks_differ');
  });

  it('고쳐 적은 주관식 답은 자르지 않고 전체를 견준다(코덱스 12R)', () => {
    const head = '가'.repeat(40);
    expect(answerFromMarks('주관식', wrong(null, `${head}나`), wrong(null, `${head}다`)).warning).toBe('answer_marks_differ');
    expect(answerFromMarks('주관식', wrong(null, `${head}나`), wrong(null, `${head}나`)).answer).toBe(`${head}나`);
    const long = '가'.repeat(CORRECTED_ANSWER_MAX);
    expect(answerFromMarks('주관식', wrong(null, long), wrong(null, long)))
      .toEqual({ answer: null, source: '비움', warning: 'answer_correction_unclear' });
  });
});

describe('주관식 고쳐 적은 답의 애매함(코덱스 28R)', () => {
  it('또는·빗금·or·쉼표·별표로 여럿을 적으면 두 읽기가 같아도 비우고 알린다', () => {
    for (const raw of ['은유법 또는 직유법', '은유법/직유법', '은유법 혹은 직유법', 'metaphor or simile', '은유법, 직유법', '은유법*', '※은유법']) {
      expect(answerFromMarks('주관식', wrong(null, raw), wrong(null, raw)), raw).toEqual({ answer: null, source: '비움', warning: 'answer_correction_unclear' });
    }
    expect(textAnswerAmbiguous('은유법 또는 직유법')).toBe(true);
  });

  it('보통의 한 낱말·띄어 쓴 구는 그대로 정답', () => {
    expect(answerFromMarks('주관식', wrong(null, '직유법'), wrong(null, '직유법'))).toEqual({ answer: '직유법', source: '고쳐 적은 답', warning: null });
    expect(answerFromMarks('주관식', wrong(null, '감각적 이미지'), wrong(null, '감각적 이미지')).answer).toBe('감각적 이미지');
    expect(textAnswerAmbiguous('4·19 혁명')).toBe(false);
  });
});
