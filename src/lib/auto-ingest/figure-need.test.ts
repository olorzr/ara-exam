import { describe, expect, it } from 'vitest';
import type { OcrItem } from '@/lib/problem-ocr/schema';
import { emptyEvidence } from './completeness-scan';
import { distinctRegions, figureNeedByOwner, figureWarnings, requiredFigures, sameRegion, type GateBatch } from './figure-need';
import { sampleDraft } from './test-fixtures';

const PID = '00000000-0000-4000-8000-000000000002';
const QID = '00000000-0000-4000-8000-000000000003';
const box = (top: number, bottom: number, column: 0 | 1 | 2 = 1) => ({ column, top, bottom });
const ocr = (ref: string, over: Partial<OcrItem> = {}): OcrItem => ({
  kind: 'problem', ref, page: 1, box: null, passage_ref: null, number: 1, label: null, works: [], html: '', continued: false, continues: false,
  question_type: '객관식', stem_html: '<p>물음</p>', choices: [], answer: null, has_figure: false, figures: [],
  area_path: [], unit_path: [], grammar_paths: [], ...over,
});
const gate = (items: OcrItem[]): GateBatch => ({ draft: { items, warnings: [] }, evidence: { ...emptyEvidence([1]), rawItems: items.length } });
const ids = new Map([['Q1', QID]]);
const codes = (list: { code: string; level: string }[]) => list.map((w) => [w.code, w.level]);
const one = (count: number, boxes = [] as ReturnType<typeof box>[]) => new Map([[1, { count, boxes }]]);

describe('figure-need', () => {
  it('같은 자리 — 같은 단 · 세로 겹침 0.5 이상, 겹치는 것끼리 한 무리', () => {
    expect(sameRegion(box(0.1, 0.25), box(0.11, 0.26))).toBe(true);
    expect(sameRegion(box(0.1, 0.25), box(0.55, 0.75))).toBe(false);
    expect(sameRegion(box(0.1, 0.25), box(0.1, 0.25, 2))).toBe(false);
    expect(distinctRegions([box(0.1, 0.25), box(0.11, 0.26), box(0.55, 0.75)])).toBe(2);
    expect(requiredFigures({ count: 1, boxes: [box(0.1, 0.25), box(0.55, 0.75)] })).toBe(2);
    expect(requiredFigures({ count: 2, boxes: [] })).toBe(2);
  });

  it('주인마다 — 묶음 안은 더하고(같은 항목은 하나로) 묶음끼리 수는 최댓값, 자리는 모은다(코덱스 16·17R)', () => {
    const q1 = ocr('Q1', { figure_need: [1], figures: [{ ...box(0.1, 0.25), page: 1 }] });
    const need = figureNeedByOwner([gate([q1, q1]), gate([ocr('Q1', { figure_need: [1], figures: [{ ...box(0.55, 0.75), page: 1 }] })])], [ids, ids]);
    const page = need.get(QID)?.get(1);
    expect(page?.count).toBe(1);
    expect(page && requiredFigures(page)).toBe(2);
    expect(figureNeedByOwner([gate([q1, q1])], [ids]).get(QID)?.get(1)?.boxes).toHaveLength(1);
  });

  it('초안의 그 주인 그림이 모자라면 막는다 — 같은 쪽의 다른 주인 그림으로 메우지 않는다', () => {
    const draft = sampleDraft();
    expect(figureWarnings(new Map([[QID, one(1)]]), draft)).toEqual([]);
    expect(codes(figureWarnings(new Map([[QID, one(1, [box(0.1, 0.2), box(0.6, 0.7)])]]), draft))).toEqual([['figure_lost', 'block']]);
    const lost = figureWarnings(new Map([[PID, one(1)]]), draft);
    expect(lost[0].target).toMatchObject({ kind: 'passage', id: PID });
    expect(figureWarnings(new Map([['없는 id', one(1)]]), draft)[0].target).toMatchObject({ kind: 'page', page: 1 });
  });
});
