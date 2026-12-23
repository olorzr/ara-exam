import { describe, expect, it } from 'vitest';
import { headingMissing, headingSlots, headingUnlinked } from './heading-slots';
import { sampleDraft } from './test-fixtures';
import type { AutoIngestDraft, DraftProblem } from './types';

const short = (label: string) => headingSlots(label).map((s) => `${s.area}${s.number}`).join(' ');

/** 한 지문과 문항들(번호, 유형, 지문에 붙었나) */
function draftOf(label: string, items: [number, DraftProblem['type'], boolean][]): AutoIngestDraft {
  const d = sampleDraft();
  const passage = { ...d.passages[0], label };
  return { ...d, passages: [passage], problems: items.map(([number, type, linked]) => ({ ...d.problems[0], number, type, essaySection: type === '서술형', passageKey: linked ? passage.key : null })) };
}

describe('headingSlots', () => {
  it('구역을 섞어 적은 머리글도 읽는다', () => {
    expect(short('6~8,서논술형2')).toBe('any6 any7 any8 essay2');
    expect(short('선택형 7~9, 서답형 1번')).toBe('main7 main8 main9 essay1');
    expect(short('[19 ∼ 20] 다음 글을 읽고 물음에 답하시오.')).toBe('any19 any20');
    expect(short('[서답형 1, 2] 다음을 보고')).toBe('essay1 essay2');
  });
  it('구역 이름 속의 가운뎃점은 나누는 표시가 아니다(22R)', () => {
    for (const dot of ['·', 'ㆍ', '・', '/']) expect(short(`[1~2, 서${dot}논술형 1번] 다음 글을`)).toBe('any1 any2 essay1');
    expect(short('선택형 1번·서답형 1번')).toBe('main1 essay1');
    expect(short('1~2, 서답형 제1문항')).toBe('any1 any2 essay1');
    expect(short('[서답형 1번 ~ 서답형 2번] 다음 글을')).toBe('essay1 essay2');
    expect(short('선택형 19번 ~ 서답형 2번, 3번')).toBe('main19 essay2 essay3');
    expect(short('※ 1~2번: 다음 글을 읽고')).toBe('any1 any2');
    expect(short('※ 선택형 7~8번, 서답형 1번 다음 글을 읽고')).toBe('main7 main8 essay1');
    expect(short('[1번부터 2번까지] 다음 글을 읽고')).toBe('any1 any2');
    expect(short('[선택형 1번부터 2번까지, 서답형 1번부터 서답형 2번까지]')).toBe('main1 main2 essay1 essay2');
    expect(short('[1~2번 문항, 서답형 1번 문항] 다음 글을')).toBe('any1 any2 essay1');
    expect(short('1·2')).toBe('any1 any2');
  });
  it('번호 범위가 아니면 읽지 않는다', () => {
    for (const label of ['', '가', '[보기] 1~3', '1~90', '9~2', '다음 글을 읽고 3가지를 쓰시오']) expect(headingSlots(label)).toEqual([]);
  });
});

describe('headingMissing', () => {
  it('머리글에 적힌 마지막 문항이 없으면 알린다(21R)', () => {
    expect(headingMissing(draftOf('19~20', [[19, '객관식', true]]))).toEqual(['20']);
    expect(headingMissing(draftOf('6~7,서논술형2', [[6, '객관식', true], [7, '객관식', true]]))).toEqual(['서술형 2']);
    expect(headingMissing(draftOf('선택형1,서답형1', [[1, '서술형', true]]))).toEqual(['1']);
  });
  it('번호를 이어 센 서답형·단답형은 있는 것으로 본다', () => {
    expect(headingMissing(draftOf('19~20', [[19, '객관식', true], [20, '서술형', true]]))).toEqual([]);
    expect(headingMissing(draftOf('19,서답형20', [[19, '객관식', true], [20, '주관식', true]]))).toEqual([]);
  });
});

describe('headingUnlinked', () => {
  it('섞어 적은 머리글의 안 붙은 문항을 알린다', () => {
    const out = headingUnlinked(draftOf('6,서논술형2', [[6, '객관식', true], [2, '서술형', false]]));
    expect(out.map((w) => [w.code, w.message.includes('서술형 2번')])).toEqual([['passage_unlinked', true]]);
    expect(headingUnlinked(draftOf('6,서논술형2', [[6, '객관식', true], [2, '서술형', true]]))).toEqual([]);
  });
  it('단순한 범위는 구조 검사에 맡긴다', () => {
    expect(headingUnlinked(draftOf('1~2', [[1, '객관식', true], [2, '객관식', false]]))).toEqual([]);
  });
});
