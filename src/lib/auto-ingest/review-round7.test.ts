/** 코덱스 7R(0.9.119) 회귀 — 밑줄 자리만 다른 선지 · 한쪽만 읽은 조건 · 나열한 작품 · 붙은 자료 번호 · 모음 ㅡ · 한 글자 칸 */
import { expect, it } from 'vitest';
import type { PassageDraft, ProblemDraft } from '@/lib/problem-ocr/merge';
import type { OcrItem } from '@/lib/problem-ocr/schema';
import { keepsAnswer } from './content-edits';
import { labelConflicts } from './loose-heads';
import type { OwnerBatch } from './owner-checks';
import { missingParts } from './photo-labels';
import { passageDiff, problemDiff } from './reading-diffs';

const WHOLE = { freeStart: false, freeEnd: false };
const q = (...choices: string[]) => ({ stem_html: '<p>물음</p>', choices, question_type: '객관식' } as unknown as ProblemDraft);
const p = (html: string) => ({ html } as unknown as PassageDraft);

it('밑줄 자리만 다른 선지를 끼워 넣으면 정답을 비운다', () => {
  const before = ['직유법', '<u>나는</u> 학교에 간다.', '반어법', '대유법'];
  const after = ['직유법', '나는 <u>학교에</u> 간다.', '<u>나는</u> 학교에 갔다.', '반어법', '대유법'];
  expect(keepsAnswer({ type: '객관식', answer: '2', choices: before }, after)).toBe(false);
});

it('한쪽만 조건을 읽었으면 알린다 — 번호만 읽은 것은 조용하다', () => {
  const pair = (a: string, b: string) => {
    const batch = (label: string): OwnerBatch => ({ draft: { items: [{ kind: 'passage', ref: 'P1', label, continued: false } as unknown as OcrItem], warnings: [] }, pages: [1] });
    return labelConflicts([batch(a), batch(b)], [new Map([['P1', 'x']]), new Map([['P1', 'x']])]).size;
  };
  expect(pair('[1~2] 다음 글을 읽고 답하시오.', '[1~2] 다음 글을 읽되 (가)만 참고하시오.')).toBe(1);
  expect(pair('[1~2] 다음 두 작품을 읽고 답하시오.', '[1~2] 다음 세 작품을 읽고 답하시오.')).toBe(1);
  expect(pair('1~2', '[1~2] 다음 글을 읽되 (가)만 참고하시오.')).toBe(0);
  expect(pair('[1~2] 다음 글을 읽고 답하시오.', '[1~2] 다음 글을 읽고 물음에 답하시오.')).toBe(0);
});

it('쉼표로 나열한 작품도 하나하나 본다', () => {
  expect(missingParts('[1~3] 다음 (가), (나), (다)를 읽고', '<p>(가) 바람이 분다. 살아야겠다. 저 언덕을 넘어 봄이 온다고 했다. 꽃이 피고 새가 울었다.</p><p>(나) 바람이 분다. 살아야겠다. 저 언덕을 넘어 봄이 온다고 했다. 꽃이 피고 새가 울었다.</p>')).toEqual(['(다)']);
});

it('번호를 다 붙여 적었어도 목적격 조사가 이어지면 자료 번호다', () => {
  expect(problemDiff(q('을바탕으로 쓴다', '나', '다'), q('①을바탕으로 쓴다', '②나', '③다'), WHOLE).texts).toHaveLength(1);
  expect(problemDiff(q('을사조약이다', '나', '다'), q('①을사조약이다', '②나', '③다'), WHOLE).texts).toEqual([]);
});

it('모음 ㅡ 는 줄표와 다르다', () => {
  expect(problemDiff(q('‘—’는 후설 모음이다.', '나'), q('‘ㅡ’는 후설 모음이다.', '나'), WHOLE).texts).toHaveLength(1);
});

it('한 글자짜리 칸이 통째로 표 밖이면 알린다', () => {
  const cell = (c: string) => `<tr><td>${c}</td></tr>`;
  expect(passageDiff(p(`<table>${cell('판정')}</table><p>상</p>`), p(`<table>${cell('판정')}${cell('상')}</table>`), WHOLE).notes).toHaveLength(1);
});
