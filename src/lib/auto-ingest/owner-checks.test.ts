import { describe, expect, it } from 'vitest';
import type { ProblemDraft } from '@/lib/problem-ocr/merge';
import type { OcrItem } from '@/lib/problem-ocr/schema';
import { block, problemChecks, type OwnerBatch, type Slot } from './owner-checks';

const owner = {
  id: 'q', number: 1, question_type: '객관식', essay_section: false, page_no: 1, stem_html: '<p>물음</p>', choices: ['가', '나'], figures: [],
} as unknown as ProblemDraft;
const slot: Slot = { kind: 'problem', draft: owner };
const item = (o: Partial<OcrItem>): OcrItem => ({ kind: 'problem', ref: 'Q1', page: 1, stem_html: '<p>물음</p>', choices: ['가', '나'], ...o } as OcrItem);
const batchOf = (items: OcrItem[], pages = [1, 2]): OwnerBatch => ({ draft: { items, warnings: [] }, pages });
const refs = new Map([['Q1', 'q']]);

describe('owner-checks — 코덱스 22R', () => {
  it('막는 경고는 자리 이름으로 시작하고 넘기는 글로 끝난다', () => {
    const w = block('x', slot, '이 이상해요.');
    expect(w.level).toBe('block');
    expect(w.message.startsWith('1번이 이상해요.')).toBe(true);
  });

  it('주인 묶음 항목 그대로면 지나가고, 글이 바뀌었거나 지문 참조가 안 풀렸으면 막는다', () => {
    const check = (items: OcrItem[], others: OcrItem[] = []) => problemChecks(slot, owner, 0, [batchOf(items), batchOf(others)], [refs, refs]);
    expect(check([item({})])).toEqual([]);
    expect(check([item({ stem_html: '<p>물음 둘</p>' })]).map((w) => w.code)).toEqual(['content_changed']);
    expect(check([item({ passage_unresolved: true })]).map((w) => w.code)).toEqual(['passage_link_lost']);
    // 주인이 아닌 읽기의 풀리지 않은 참조도 막는다(코덱스 23R)
    expect(check([item({})], [item({ passage_unresolved: true })]).map((w) => w.code)).toEqual(['passage_link_lost']);
  });

});
