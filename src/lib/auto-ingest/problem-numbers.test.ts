import { describe, expect, it } from 'vitest';
import type { ProblemDraft } from '@/lib/problem-ocr/merge';
import { numberProblems, renumberedWarning } from './problem-numbers';

const q = (id: string, number: number | null, question_type = '객관식'): ProblemDraft =>
  ({ id, number, question_type, essay_section: false } as unknown as ProblemDraft);
const shape = (list: ReturnType<typeof numberProblems>) => list.map((x) => [x.id, x.number, x.renumbered?.read]);

describe('numberProblems', () => {
  it('번호를 못 읽었거나 겹친 문항도 빼지 않고 빈 번호를 붙인다', () => {
    expect(shape(numberProblems([q('a', 1), q('b', null), q('c', 3), q('d', 3)]))).toEqual([
      ['a', 1, undefined], ['b', 2, null], ['c', 3, undefined], ['d', 4, 3],
    ]);
  });

  it('서술형 구역은 번호를 따로 세고 뒤에 둔다', () => {
    expect(shape(numberProblems([q('e', 1, '서술형'), q('a', 1), q('f', 1, '서술형')]))).toEqual([
      ['a', 1, undefined], ['e', 1, undefined], ['f', 2, 1],
    ]);
  });

  it('바로 뒤 번호가 찼으면 맨 뒤, 999 까지 찼으면 빈 번호', () => {
    expect(shape(numberProblems([q('a', 1), q('x', null), q('b', 2)]))).toContainEqual(['x', 3, null]);
    expect(shape(numberProblems([q('a', 999), q('x', null)]))).toContainEqual(['x', 1, null]);
  });

  it('경고는 막지 않고 읽은 번호를 말한다', () => {
    const [, second] = numberProblems([q('a', 1), q('b', 1)]);
    const target = { kind: 'problem' as const, id: 'b', page: 1, label: '2번' };
    expect(renumberedWarning(second, target)).toMatchObject({ code: 'number_duplicate', level: 'warn', target });
    expect(renumberedWarning(second, target).message).toContain('1번');
    expect(renumberedWarning({ ...second, renumbered: { read: null } }, target).code).toBe('number_unread');
  });
});
