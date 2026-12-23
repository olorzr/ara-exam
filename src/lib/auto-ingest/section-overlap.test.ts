import { describe, expect, it } from 'vitest';
import type { OcrDraft, OcrItem } from '@/lib/problem-ocr/schema';
import { sectionConflicts, sectionConflictWarnings } from './section-overlap';

function q(page: number, number: number, type: OcrItem['question_type']): OcrItem {
  return { kind: 'problem', ref: `r${page}-${number}-${type}`, page, number, question_type: type } as OcrItem;
}
const draft = (items: OcrItem[]): OcrDraft => ({ items, warnings: [] });

describe('sectionConflicts', () => {
  it('겹친 쪽에서 한 묶음은 객관식 1번만, 다른 묶음은 서술형 1번만 — 엇갈림', () => {
    const out = sectionConflicts([
      { draft: draft([q(3, 1, '객관식')]), pages: [1, 2, 3] },
      { draft: draft([q(3, 1, '서술형')]), pages: [3, 4, 5] },
    ]);
    expect(out).toEqual([{ page: 3, number: 1 }]);
  });

  it('한 묶음이라도 두 구역을 다 봤으면 진짜 두 문항 — 알리지 않는다', () => {
    expect(sectionConflicts([
      { draft: draft([q(3, 1, '객관식'), q(3, 1, '서술형')]), pages: [1, 2, 3] },
      { draft: draft([q(3, 1, '서술형')]), pages: [3, 4, 5] },
    ])).toEqual([]);
  });

  it('겹치지 않은 쪽·같은 구역은 상관없다', () => {
    expect(sectionConflicts([
      { draft: draft([q(1, 1, '객관식'), q(3, 2, '주관식')]), pages: [1, 2, 3] },
      { draft: draft([q(3, 2, '객관식'), q(4, 1, '서술형')]), pages: [3, 4, 5] },
    ])).toEqual([]);
  });

  it('경고는 확인 경고로 그 쪽을 가리킨다', () => {
    const [w] = sectionConflictWarnings([{ page: 3, number: 1 }]);
    expect(w).toMatchObject({ code: 'section_conflict', level: 'warn', target: { kind: 'page', page: 3 } });
    expect(w.message).toContain('3쪽 1번');
  });
});
