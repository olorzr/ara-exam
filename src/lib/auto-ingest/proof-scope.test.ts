import { describe, expect, it } from 'vitest';
import type { MergeResult } from '@/lib/problem-ocr/merge';
import type { ProofEdit } from './proof';
import type { ProblemMark } from './answers';
import { CONFLICT_MARK } from './photo-marks';
import { combineMarks, editInRange, sameMark, scopeBatchMarks, scopeProof, slotsInRange } from './proof-scope';

type Merged = Pick<MergeResult, 'passages' | 'problems'>;

// 거르기는 쪽·번호·유형만 본다 — 나머지 칸은 비운 가짜 전사
const MERGED = {
  passages: [{ page_no: 1 }, { page_no: 9 }],
  problems: [
    { number: 1, question_type: '객관식', page_no: 1 },
    { number: 1, question_type: '서술형', page_no: 2 },
    { number: 12, question_type: '객관식', page_no: 9 },
  ],
} as unknown as Merged;

const R1 = { first: 1, last: 8 };
const mark = (n: number): ProblemMark => ({ markedChoice: n, mark: 'correct', correctedAnswer: null });
const edit = (target: string): ProofEdit => ({ target, field: 'html', choice: null, find: 'a', replace: 'b' });

describe('slotsInRange · editInRange', () => {
  it('그 쪽에서 시작하는 문항 자리만(구역 포함)', () => {
    expect([...slotsInRange(MERGED, R1)].sort()).toEqual(['1', '서술형 1']);
    expect([...slotsInRange(MERGED, { first: 9, last: 9 })]).toEqual(['12']);
  });

  it('고칠 곳은 덮는 지문·문항만, 없는 자리는 거짓', () => {
    expect(editInRange(edit('P1'), MERGED, R1)).toBe(true);
    expect(editInRange(edit('P2'), MERGED, R1)).toBe(false);
    expect(editInRange(edit('S1'), MERGED, R1)).toBe(true);
    expect(editInRange(edit('Q12'), MERGED, R1)).toBe(false);
    expect(editInRange(edit('Q30'), MERGED, R1)).toBe(false);
  });
});

describe('scopeBatchMarks', () => {
  it('전사 묶음의 표식은 그 묶음이 본 쪽에서 시작하는 문항 자리만(코덱스 15R)', () => {
    const marks = new Map([['1', mark(2)], ['서술형 1', mark(3)], ['12', mark(4)]]);
    expect([...scopeBatchMarks(marks, MERGED, [9]).keys()]).toEqual(['12']);
    expect([...scopeBatchMarks(marks, MERGED, [2, 3]).keys()]).toEqual(['서술형 1']);
    expect(scopeBatchMarks(marks, MERGED, [5]).size).toBe(0);
  });
});

describe('scopeProof', () => {
  it('묶음 밖의 표식·고칠 곳을 버린다', () => {
    const got = scopeProof({
      edits: [edit('Q1'), edit('Q12')], marks: new Map([['1', mark(2)], ['12', mark(3)]]), notes: ['n'],
    }, MERGED, R1);
    expect(got.edits.map((e) => e.target)).toEqual(['Q1']);
    expect([...got.marks.keys()]).toEqual(['1']);
    expect(got.notes).toEqual(['n']);
  });
});

describe('combineMarks · sameMark', () => {
  it('같은 표식은 하나로, 다른 표식은 비우고 엇갈린 자리로', () => {
    expect(sameMark(mark(2), mark(2))).toBe(true);
    expect(sameMark(mark(2), { ...mark(2), correctedAnswer: '3' })).toBe(false);
    const got = combineMarks([
      new Map([['1', mark(2)], ['2', mark(4)]]),
      new Map([['1', mark(3)], ['2', mark(4)]]),
      new Map([['1', mark(2)]]),
    ]);
    expect([...got.marks.keys()]).toEqual(['2']);
    expect(got.conflicts).toEqual(['1']);
  });

  it('한 묶음 안에서 엇갈린 표식은 묶음 하나여도 엇갈린 자리(코덱스 13R)', () => {
    const got = combineMarks([new Map([['2', CONFLICT_MARK], ['3', mark(1)]])]);
    expect([...got.marks.keys()]).toEqual(['3']);
    expect(got.conflicts).toEqual(['2']);
    expect(sameMark(CONFLICT_MARK, CONFLICT_MARK)).toBe(false);
  });
});
