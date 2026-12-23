import { describe, expect, it } from 'vitest';
import type { OcrItem } from '@/lib/problem-ocr/schema';
import type { OwnerBatch } from './owner-checks';
import { openEnd } from './owner-readings';
import { photoLabel, withCleanLabels, withoutJoinNotes } from './photo-labels';
import { quietNotes } from './quiet-notes';
import type { AutoIngestWarning } from './types';

const passage = (o: Partial<OcrItem>): OcrItem => ({ kind: 'passage', ref: 'P1', page: 2, label: null, ...o } as OcrItem);
const batch = (pages: number[], items: OcrItem[]): OwnerBatch => ({ draft: { items, warnings: [] }, pages });

describe('photo-labels', () => {
  it('닫는 꺾쇠 뒤 안내 문장을 뗀다 — 번호·꺾쇠가 없으면 그대로', () => {
    expect(photoLabel('9~11]다음글을읽고 알맞은 답을 고르시오.')).toBe('9~11');
    expect(photoLabel('[9~11] 다음 글')).toBe('9~11');
    expect(photoLabel('[1~3] (가)~(다)를 읽고 물음에 답하시오.')).toBe('1~3');
    expect(photoLabel('[1~2]')).toBe('1~2');
    // 어느 지문인지 가르는 이름은 남긴다(두 지문이 하나로 합쳐졌다)
    expect(photoLabel('[1~2] (가) 봄')).toBe('[1~2] (가) 봄');
    expect(photoLabel('[1~3] 다음 (가)~(다)를 읽고 물음에 답하시오.')).toBe('1~3');
    // 조건이 붙은 안내는 버리지 않는다(코덱스 2R)
    for (const kept of ['[1~2] 다음 글을 읽되, (가)만 참고하시오.', '[1~2] 다음 글을 읽고 답하시오. 단, 갑은 제외한다', '[1~2] 다음 (가)를 읽고 답하시오.', '[1~2] 다음 글을 화자의 관점에서 해석하시오.']) expect(photoLabel(kept)).toBe(kept);
    expect(photoLabel('(가)')).toBe('(가)');
    expect(photoLabel('9~11')).toBe('9~11');
  });

  it('지문 머리글만 다듬고 원본은 그대로 둔다', () => {
    const src = [batch([1], [passage({ label: '1~2] 다음' }), passage({ label: null })])];
    expect(withCleanLabels(src)[0].draft.items.map((it) => it.label)).toEqual(['1~2', null]);
    expect(src[0].draft.items[0].label).toBe('1~2] 다음');
  });

  it('조각 잇기 알림만 뺀다', () => {
    expect(withoutJoinNotes(['이어지는 글의 앞부분이 겹쳐 보일 수 있어요. 봐 주세요', { message: '다른 알림' }])).toEqual([{ message: '다른 알림' }]);
  });
});

describe('openEnd', () => {
  const refs = [new Map([['P1', 'p']])];
  it('마지막 쪽에서 끝난 묶음이 이어진다고 읽었을 때만 한 쪽 넓힌다', () => {
    expect(openEnd('p', [2, 2], [batch([1, 2], [passage({ continues: true })])], refs)).toEqual([2, 3]);
    expect(openEnd('p', [2, 2], [batch([1, 2], [passage({ continues: false })])], refs)).toEqual([2, 2]);
    expect(openEnd('p', [2, 2], [batch([1, 2, 3], [passage({ continues: true })])], refs)).toEqual([2, 2]);
    expect(openEnd('다른', [2, 2], [batch([1, 2], [passage({ continues: true })])], refs)).toEqual([2, 2]);
  });
});

describe('quietNotes', () => {
  const w = (code: string, message: string, id?: string): AutoIngestWarning =>
    ({ code, level: 'warn', message, ...(id ? { target: { kind: 'problem', id, label: 'x' } } : {}) });

  it('같은 문항의 선지 수를 이미 말했으면 메모를 빼고, 아니면 남긴다', () => {
    const note = (id: string) => w('ocr_note', '선지를 3개만 읽었어요.', id);
    expect(quietNotes([w('choice_count', '선지가 셋', 'a'), note('a'), note('b')]).map((x) => x.target?.id)).toEqual(['a', 'b']);
  });

  it('빠진 번호 메모는 number_gap 이 있을 때만 뺀다', () => {
    const gap = w('ocr_note', '3번이 안 보여요.');
    expect(quietNotes([gap])).toHaveLength(1);
    expect(quietNotes([gap, w('number_gap', '빠진 문항 번호: 3')]).map((x) => x.code)).toEqual(['number_gap']);
  });

  it('번호 메모에 다른 말이 붙었으면 남기고, 글이 가려졌다는 학생 표시 메모는 낮추지 않는다', () => {
    const torn = w('ocr_note', '3번이 안 보여요. 5번 끝의 예외 조건이 찢어졌어요.');
    expect(quietNotes([torn, w('number_gap', '빠진 문항 번호: 3')])).toHaveLength(2);
    expect(quietNotes([w('ocr_note', '학생의 필기가 5번 조건을 가려요.')])[0].level).toBe('warn');
  });

  it('number_gap 이 다른 번호·서술형 구역만 말했으면 메모를 남긴다', () => {
    const five = w('ocr_note', '5번이 안 보여요.');
    expect(quietNotes([five, w('number_gap', '빠진 문항 번호: 2')])).toHaveLength(2);
    expect(quietNotes([five, w('number_gap', '빠진 문항 번호: 서술형 5')])).toHaveLength(2);
  });

  it('학생 표시 메모는 참고로 낮춘다', () => {
    expect(quietNotes([w('ocr_note', '학생이 고른 답이 흐려요.')])[0].level).toBe('info');
  });
});
