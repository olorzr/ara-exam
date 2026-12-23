import { describe, expect, it } from 'vitest';
import type { ProblemDraft } from '@/lib/problem-ocr/merge';
import type { OcrItem } from '@/lib/problem-ocr/schema';
import { notice, problemChecks, type OwnerBatch, type Slot } from './owner-checks';

const owner = {
  id: 'q', number: 1, question_type: '객관식', essay_section: false, page_no: 1, stem_html: '<p>물음</p>', choices: ['가', '나'], figures: [],
} as unknown as ProblemDraft;
const slot: Slot = { kind: 'problem', draft: owner };
const item = (o: Partial<OcrItem>): OcrItem => ({ kind: 'problem', ref: 'Q1', page: 1, stem_html: '<p>물음</p>', choices: ['가', '나'], ...o } as OcrItem);
const batchOf = (items: OcrItem[], pages = [1, 2]): OwnerBatch => ({ draft: { items, warnings: [] }, pages });
const refs = new Map([['Q1', 'q']]);

describe('owner-checks — 코덱스 22R', () => {
  it('확인 경고는 그 카드를 가리킨다', () => {
    const w = notice('x', slot, '이 이상해요.');
    expect(w.level).toBe('warn');
    expect(w.target).toMatchObject({ kind: 'problem', id: 'q', page: 1, label: '1번' });
  });

  it('주인 묶음 항목 그대로면 지나가고, 글이 바뀌었거나 지문 참조가 안 풀렸으면 알린다', () => {
    const check = (items: OcrItem[], others: OcrItem[] = []) => problemChecks(slot, owner, 0, [batchOf(items), batchOf(others)], [refs, refs]);
    expect(check([item({})])).toEqual([]);
    expect(check([item({ stem_html: '<p>물음 둘</p>' })]).map((w) => w.code)).toEqual(['content_changed']);
    expect(check([item({ passage_unresolved: true })]).map((w) => w.code)).toEqual(['passage_link_lost']);
    // 주인이 아닌 읽기의 풀리지 않은 참조도 알린다(코덱스 23R)
    expect(check([item({})], [item({ passage_unresolved: true })]).map((w) => w.code)).toEqual(['passage_link_lost']);
  });

});
