import { describe, expect, it } from 'vitest';
import type { MergeResult } from '@/lib/problem-ocr/merge';
import { UNREAD_CHOICE } from './checks';
import { draftFidelityWarnings, sameField, snapshotFidelity } from './draft-fidelity';
import type { AutoIngestDraft } from './types';

const merged = {
  passages: [{ id: 'p', html: '<p>지문 <u>밑줄</u></p>' }],
  problems: [{ id: 'q', stem_html: '<p>알맞은 것은?</p>', choices: ['가', '나'] }],
} as unknown as Pick<MergeResult, 'passages' | 'problems'>;

function draft(passage: string, stem: string, choices: string[], type = '객관식'): AutoIngestDraft {
  return {
    passages: [{ id: 'p', key: 'p1', order: 0, label: '', html: passage }],
    problems: [{ id: 'q', number: 1, type, html: stem, choices }],
  } as unknown as AutoIngestDraft;
}

describe('draft-fidelity — 코덱스 22R', () => {
  const snap = snapshotFidelity(merged);

  it('글자·구조·뜻 있는 표기가 같으면 지나간다(꾸밈 태그 이름만 다른 것도)', () => {
    expect(sameField('<p><b>가</b></p>', '<p><strong>가</strong></p>', 'stem')).toBe(true);
    expect(draftFidelityWarnings(snap, draft('<p>지문 <u>밑줄</u></p>', '<p>알맞은 것은?</p>', ['가', '나']))).toEqual([]);
  });

  it('밑줄이 빠지거나 글이 줄면 그 항목을 막는다', () => {
    const codes = draftFidelityWarnings(snap, draft('<p>지문 밑줄</p>', '<p>알맞은 것?</p>', ['가', '나'])).map((w) => [w.code, w.level]);
    expect(codes).toEqual([['content_changed', 'block'], ['content_changed', 'block']]);
  });

  it('선지가 줄거나 바뀌면 막는다 — 못 읽은 자리 글·객관식 아닌 문항의 선지는 견주지 않는다', () => {
    expect(draftFidelityWarnings(snap, draft('<p>지문 <u>밑줄</u></p>', '<p>알맞은 것은?</p>', ['가']))).toHaveLength(1);
    expect(draftFidelityWarnings(snap, draft('<p>지문 <u>밑줄</u></p>', '<p>알맞은 것은?</p>', ['가', UNREAD_CHOICE]))).toEqual([]);
    expect(draftFidelityWarnings(snap, draft('<p>지문 <u>밑줄</u></p>', '<p>알맞은 것은?</p>', [], '주관식'))).toEqual([]);
  });
});
