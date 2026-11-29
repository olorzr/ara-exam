import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { useRecoveredDraft } from './useRecoveredDraft';
import type { PaperItemRef } from '@/lib/problem-report/queries';
import type { ReportCategory } from '@/lib/problem-report/types';

const item = (id: string) => ({ id, problem_id: null, snapshot: {} }) as unknown as PaperItemRef;
const pending = { category: 'answer' as const, note: '앞 글', paperItemId: 'i2', requestId: 'r' };

function useHarness(items: PaperItemRef[] | null, initial: { category?: ReportCategory | ''; note?: string } = {}) {
  const [itemId, setItemId] = useState('');
  const [category, setCategory] = useState<ReportCategory | ''>(initial.category ?? '');
  const [note, setNote] = useState(initial.note ?? '');
  const view = useRecoveredDraft({ items, itemId, setItemId, category, setCategory, note, setNote });
  return { ...view, itemId, category, note };
}

describe('useRecoveredDraft', () => {
  it('종류·내용은 빈 칸에만 되돌린다', () => {
    const { result } = renderHook(() => useHarness([], { note: '새 글' }));
    act(() => { result.current.restore(pending, '2번', false); });
    expect(result.current.category).toBe('answer');
    expect(result.current.note).toBe('새 글');
  });

  it('문제지 — 원래 항목이 있으면 고르고, 없으면 번호를 안내한다', () => {
    const found = renderHook(() => useHarness([item('i1'), item('i2')]));
    act(() => { found.result.current.restore(pending, '2번', true); });
    expect(found.result.current.itemId).toBe('i2');
    expect(found.result.current.retargetHint).toBe('');
    const missing = renderHook(() => useHarness([item('i1')]));
    act(() => { missing.result.current.restore(pending, '2번', true); });
    expect(missing.result.current.itemId).toBe('');
    expect(missing.result.current.retargetHint).toBe('2번');
  });

  it('항목을 아직 읽는 중이면 단정하지 않고, 다 읽은 뒤 대조한다', () => {
    const { result, rerender } = renderHook(({ items }) => useHarness(items), { initialProps: { items: null as PaperItemRef[] | null } });
    act(() => { result.current.restore(pending, '2번', true); });
    expect(result.current.retargetHint).toBe('');
    rerender({ items: [item('i2')] });
    expect(result.current.itemId).toBe('i2');
  });
});
