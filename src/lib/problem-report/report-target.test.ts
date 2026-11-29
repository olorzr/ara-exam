import { describe, expect, it } from 'vitest';
import { reportTargetKey, reportTargetOf, reportTargetOfStored, seenKeys, seenToken } from './report-target';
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

  it('화면이 읽은 판이 있으면 실어 창이 그사이 고쳐졌는지 보게 한다', () => {
    expect(reportTargetOf({ id: 'p1', number: 1, updated_at: 'u1' }, source).seen).toEqual({ problem: 'u1' });
    expect(reportTargetOf({ id: 'p1', number: 1, updated_at: 'u1' }, { ...source, updated_at: 's1' }).seen)
      .toEqual({ problem: 'u1', source: 's1' });
    // 지문을 보여 준 화면(상세 창)만 지문 판을 싣는다 — 지문 없던 문항은 null
    expect(reportTargetOf({ id: 'p1', number: 1, updated_at: 'u1' }, source, { updated_at: 'g1' }).seen)
      .toEqual({ problem: 'u1', passage: 'g1' });
    expect(reportTargetOf({ id: 'p1', number: 1, updated_at: 'u1' }, source, null).seen).toEqual({ problem: 'u1', passage: null });
    expect(reportTargetOf({ id: 'p1', number: 1 }, source)).not.toHaveProperty('seen');
  });

  it('원래 번호가 없으면 출처만', () => {
    expect(reportTargetOf({ id: 'p1', number: null }, source).label).not.toMatch(/번$/);
  });
});

describe('reportTargetOfStored', () => {
  it('저장 항목은 그 항목 + 화면이 읽은 판으로 신고한다(스냅샷이 굳는다) — 머리 줄은 스냅샷의 출처 + 원래 번호', () => {
    const target = reportTargetOfStored(stored('p9'), { id: 'paper1', revision: 'rev-1' });
    expect(target).toMatchObject({ kind: 'paperItem', paperId: 'paper1', itemId: 'i1', revision: 'rev-1', problemId: 'p9' });
    expect(target.label).toBe(reportTargetOf({ id: 'p9', number: 17 }, source).label);
  });

  it('원본이 지워진 항목도 스냅샷으로 신고할 수 있다(원본 쪽만 없다)', () => {
    expect(reportTargetOfStored(stored(null), { id: 'paper1', revision: 'rev-1' })).toMatchObject({ kind: 'paperItem', itemId: 'i1', problemId: null });
  });

  it('스냅샷 출처를 못 읽으면 원래 번호만', () => {
    expect(reportTargetOfStored(stored('p9', { source: null as never }), { id: 'p', revision: 'r' }).label).toBe('17번');
    expect(reportTargetOfStored(stored('p9', { source: null as never, number: null }), { id: 'p', revision: 'r' }).label).toBe('');
  });
});

describe('seenToken', () => {
  it('실린 칸만 정해진 차례로 — 지문 없음(null)도 칸이다', () => {
    expect(seenKeys({ problem: 'u', passage: null })).toEqual(['problem', 'passage']);
    expect(seenToken({ problem: 'u', source: 's', passage: 'g' }, ['problem', 'passage'])).toBe('["u","g"]');
  });
});

describe('reportTargetKey', () => {
  it('대상마다 다른 열쇠', () => {
    expect(reportTargetKey({ kind: 'problem', problemId: 'a', label: '' })).toBe('p:a');
    expect(reportTargetKey({ kind: 'paperItem', paperId: 'x', itemId: 'b', revision: 'r', problemId: null, label: '' })).toBe('i:b');
    expect(reportTargetKey({ kind: 'paper', paperId: 'c', revision: 'r' })).toBe('paper:c');
  });
});
