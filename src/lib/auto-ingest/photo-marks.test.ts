import { describe, expect, it } from 'vitest';
import type { ProblemMark } from './answers';
import { CONFLICT_MARK, collectMarks, isEmptyMark, parseMark, parseNameBox, parsePhotoExtras, readMarks } from './photo-marks';

const m = (choice: number | null, mark: ProblemMark['mark'], fixed: string | null = null): ProblemMark =>
  ({ markedChoice: choice, mark, correctedAnswer: fixed });

describe('parseMark', () => {
  it('모양이 맞는 표식을 읽고 이상한 값은 비운다', () => {
    expect(parseMark({ number: 3, essay: false, marked_choice: 2, mark: 'correct', corrected_answer: null }))
      .toEqual({ slot: '3', mark: m(2, 'correct') });
    expect(parseMark({ number: 4, marked_choice: 9, mark: '?', corrected_answer: ' ④ ' }))
      .toEqual({ slot: '4', mark: m(null, null, '④') });
    expect(parseMark({ number: 1, essay: true, marked_choice: null, mark: 'wrong', corrected_answer: null }))
      .toEqual({ slot: '서술형 1', mark: m(null, 'wrong') });
    const long = '가'.repeat(60);
    expect(parseMark({ number: 2, marked_choice: null, mark: 'wrong', corrected_answer: long })?.mark.correctedAnswer).toBe(long);
    expect(parseMark({ number: 0 })).toBeNull();
    expect(parseMark('x')).toBeNull();
  });
});

describe('parseNameBox', () => {
  it('보낸 쪽 안의 넓이 있는 칸만, 쪽 밖으로 넘친 폭은 줄인다', () => {
    const box = parseNameBox({ page: 1, x: 0.8, y: 0, w: 0.5, h: 0.1 }, [1]);
    expect(box).toMatchObject({ page: 1, x: 0.8, y: 0, h: 0.1 });
    expect(box?.w).toBeCloseTo(0.2);
    expect(parseNameBox({ page: 2, x: 0, y: 0, w: 0.1, h: 0.1 }, [1])).toBeNull();
    expect(parseNameBox({ page: 1, x: 0, y: 0, w: 0, h: 0.1 }, [1])).toBeNull();
    expect(parseNameBox({ page: 1, x: -1, y: 0, w: 0.1, h: 0.1 }, [1])).toBeNull();
  });
});

describe('parsePhotoExtras', () => {
  it('표식과 이름 칸을 읽는다 — 같은 번호에 다른 표식은 엇갈림(코덱스 13R)', () => {
    const raw = JSON.stringify({
      items: [], warnings: [],
      marks: [{ number: 1, marked_choice: 3, mark: 'correct', corrected_answer: null },
        { number: 1, marked_choice: 4, mark: 'wrong', corrected_answer: null },
        { number: 1, essay: true, marked_choice: null, mark: 'wrong', corrected_answer: null }],
      name_boxes: [{ page: 1, x: 0.7, y: 0.02, w: 0.2, h: 0.05 }],
    });
    const got = parsePhotoExtras(raw, [1]);
    expect(got?.marks.get('1')).toEqual(CONFLICT_MARK);
    expect(got?.marks.get('서술형 1')).toEqual(m(null, 'wrong'));
    expect(got?.nameBoxes).toHaveLength(1);
  });

  it('JSON 이 아니면 null, 칸이 없으면 빈 값', () => {
    expect(parsePhotoExtras('nope', [1])).toBeNull();
    expect(parsePhotoExtras('{}', [1])).toEqual({ marks: new Map(), nameBoxes: [] });
  });
});

describe('readMarks', () => {
  it('한 읽기가 같은 자리에 다른 표식을 내면 엇갈림, 같은 표식·빈 표식은 하나로(코덱스 13R)', () => {
    const got = readMarks([
      { number: 2, marked_choice: 2, mark: 'correct', corrected_answer: null },
      { number: 2, marked_choice: 4, mark: 'correct', corrected_answer: null },
      { number: 3, marked_choice: 1, mark: 'correct', corrected_answer: null },
      { number: 3, marked_choice: 1, mark: 'correct', corrected_answer: null },
      { number: 4, marked_choice: null, mark: 'none', corrected_answer: null },
      { number: 4, marked_choice: 5, mark: 'correct', corrected_answer: null },
    ]);
    expect(got.get('2')).toEqual(CONFLICT_MARK);
    expect(got.get('3')).toEqual(m(1, 'correct'));
    expect(got.get('4')).toEqual(m(5, 'correct'));
    expect(isEmptyMark(CONFLICT_MARK)).toBe(false);
  });
});

describe('collectMarks', () => {
  it('한 묶음의 엇갈림은 다른 묶음이 같게 읽어도 충돌(코덱스 13R)', () => {
    const got = collectMarks([new Map([['2', CONFLICT_MARK]]), new Map([['2', m(2, 'correct')]])]);
    expect(got.marks.get('2')).toBeNull();
    expect(got.conflicts).toEqual(['2']);
  });

  it('같으면 하나로, 다르면 충돌(null)', () => {
    const got = collectMarks([new Map([['1', m(2, 'correct')], ['2', m(1, 'wrong')]]), new Map([['1', m(2, 'correct')], ['2', m(3, 'wrong')]])]);
    expect(got.marks.get('1')).toEqual(m(2, 'correct'));
    expect(got.marks.get('2')).toBeNull();
    expect(got.conflicts).toEqual(['2']);
  });

  it('빈 읽기는 다른 묶음의 읽기에 진다', () => {
    const got = collectMarks([new Map([['5', m(null, 'none')]]), new Map([['5', m(4, 'correct')]]), new Map([['5', m(null, null)]])]);
    expect(got.marks.get('5')).toEqual(m(4, 'correct'));
    expect(got.conflicts).toEqual([]);
    expect(isEmptyMark(m(null, 'none'))).toBe(true);
  });
});
