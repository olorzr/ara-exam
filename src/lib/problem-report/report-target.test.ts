import { describe, expect, it } from 'vitest';
import { reportTargetOf, reportTargetOfStored } from './report-target';
import type { StoredPaperItem } from '@/lib/problem-paper/edit-items';
import type { PaperItemSnapshot } from '@/types/problem-bank';

const source = {
  source_type: '내신기출', title: '', school_name: '상현중', year: '2026', grade: '중2',
  semester: '1학기', exam_type: '중간', publisher: '',
} as const;

function stored(problemId: string | null, over: Partial<PaperItemSnapshot> = {}): StoredPaperItem {
  return { id: 'i1', orderIndex: 0, problemId, snapshot: { number: 17, source, ...over } as PaperItemSnapshot };
}

describe('reportTargetOf', () => {
  it('문항 id 로, 머리 줄은 카드와 같은 출처 + 원래 번호', () => {
    const target = reportTargetOf({ id: 'p1', number: 17 }, source);
    expect(target).toEqual({ kind: 'problem', problemId: 'p1', label: expect.stringContaining('상현중') });
    expect(target.label.endsWith('17번')).toBe(true);
  });

  it('원래 번호가 없으면 출처만', () => {
    expect(reportTargetOf({ id: 'p1', number: null }, source).label).not.toMatch(/번$/);
  });
});

describe('reportTargetOfStored', () => {
  it('저장 항목은 원본 문항 id 로 신고하고 머리 줄은 스냅샷의 출처 + 원래 번호', () => {
    const target = reportTargetOfStored(stored('p9'));
    expect(target?.problemId).toBe('p9');
    expect(target?.label).toBe(reportTargetOf({ id: 'p9', number: 17 }, source).label);
  });

  it('원본이 지워졌으면 신고할 문항이 없다', () => {
    expect(reportTargetOfStored(stored(null))).toBeNull();
  });

  it('스냅샷 출처를 못 읽으면 원래 번호만', () => {
    expect(reportTargetOfStored(stored('p9', { source: null as never }))?.label).toBe('17번');
    expect(reportTargetOfStored(stored('p9', { source: null as never, number: null }))?.label).toBe('');
  });
});
