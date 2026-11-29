import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { EMPTY_FILTERS } from '@/lib/problem-bank/filters';
import type { TypeMixRow } from '@/lib/problem-paper/type-mix';
import type { ArchiveRow } from './useProblemArchive';

const fetchTypeMixPool = vi.fn();
const fetchProblemsByIdsForAdd = vi.fn();
const toastError = vi.fn();
const toastInfo = vi.fn();

vi.mock('@/lib/problem-bank/type-mix-queries', () => ({
  fetchTypeMixPool: (...args: unknown[]) => fetchTypeMixPool(...args),
  fetchProblemsByIdsForAdd: (...args: unknown[]) => fetchProblemsByIdsForAdd(...args),
}));
vi.mock('sonner', () => ({
  toast: {
    error: (...args: unknown[]) => toastError(...args),
    info: (...args: unknown[]) => toastInfo(...args),
    success: vi.fn(),
  },
}));

const { usePaperTypeMix } = await import('./usePaperTypeMix');

/** 비율 담기 확정의 되읽기 — '복합 지문 빼기'(sql/119)와 전부 빠진 경우(usePaperTypeMix.test.tsx 가 300줄을 넘어 갈라 냈다) */

const poolRow = (id: string): TypeMixRow =>
  ({ id, question_type: '객관식', passage_id: null });

/**
 * 훅에 넘길 세 짝 — 조건 세대와 잠금을 시험이 쥔다.
 *
 * ⚠️ 잠금은 **실제로 잠기는** 것을 쓴다(늘 성공하는 목이 아니다). 폴더·지문 담기와 하나를
 *    나눠 쓰므로, 취소 뒤에 정말 풀렸는지·남의 잠금을 풀지 않는지를 봐야 한다(코덱스 1R).
 */
function harness() {
  let seq = 0;
  let locked = false;
  const release = vi.fn(() => { locked = false; });
  const addRows = vi.fn(() => true);
  const bulk = {
    addRows,
    filterSeq: () => seq,
    lock: {
      acquire: () => {
        if (locked) return false;
        locked = true;
        return true;
      },
      release,
    },
  };
  const paper = { added: new Set<string>(), clearSeq: () => 0 };
  const archive = { filters: EMPTY_FILTERS, total: 10 };
  return {
    archive, paper, bulk, addRows, release,
    isLocked: () => locked,
    bumpFilter: () => { seq += 1; },
  };
}

beforeEach(() => {
  fetchTypeMixPool.mockReset();
  fetchProblemsByIdsForAdd.mockReset();
  toastError.mockReset();
  toastInfo.mockReset();
});

describe('usePaperTypeMix — 확정 되읽기', () => {
  it("⚠️ '복합 지문 빼기' 가 켜졌으면 되읽기에도 건다 — 그사이 복합이 된 문항이 빠지면 알린다(코덱스 9R)", async () => {
    fetchTypeMixPool.mockResolvedValue({ rows: [poolRow('a'), poolRow('b')], total: 2 });
    fetchProblemsByIdsForAdd.mockResolvedValue([{ id: 'a' } as ArchiveRow]);
    const h = harness();
    h.archive.filters = { ...EMPTY_FILTERS, no_composite: true };
    const { result } = renderHook(() => usePaperTypeMix(h.archive, h.paper, h.bulk));
    act(() => { result.current.openDialog(); });
    await waitFor(() => expect(result.current.pool).toHaveLength(2));

    await act(async () => { await result.current.confirm({ total: 2, objectivePercent: 100 }); });

    expect(fetchProblemsByIdsForAdd.mock.calls[0][1]).toEqual({ no_passage: false, no_composite: true });
    expect(toastInfo).toHaveBeenCalledWith('1개는 그사이 지워졌거나 조건에서 벗어나 빼고 담았어요.');
    expect(h.addRows).toHaveBeenCalledTimes(1);
  });

  it('⚠️ 되읽기에서 전부 빠지면 담지 않고 창을 열어 둔다 — 빈 담기를 담았다고 하지 않는다(정지 게이트)', async () => {
    fetchTypeMixPool.mockResolvedValue({ rows: [poolRow('a')], total: 1 });
    fetchProblemsByIdsForAdd.mockResolvedValue([]);
    const h = harness();
    h.archive.filters = { ...EMPTY_FILTERS, no_composite: true };
    const { result } = renderHook(() => usePaperTypeMix(h.archive, h.paper, h.bulk));
    act(() => { result.current.openDialog(); });
    await waitFor(() => expect(result.current.pool).toHaveLength(1));

    await act(async () => { await result.current.confirm({ total: 1, objectivePercent: 100 }); });

    expect(h.addRows).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith('뽑은 문항이 그사이 전부 지워졌거나 조건에서 벗어나 담지 않았어요. 다시 눌러 주세요.');
    expect(result.current.open).toBe(true);
    // 빠진 문항은 풀에서도 빠진다 — 다시 눌러도 같은 문항을 뽑지 않는다
    expect(result.current.pool).toEqual([]);
  });

  it('⚠️ 상한에 막혀 하나도 안 들었으면 빠진 수를 알리지 않고 창을 열어 둔다(코덱스 12R)', async () => {
    fetchTypeMixPool.mockResolvedValue({ rows: [poolRow('a'), poolRow('b')], total: 2 });
    fetchProblemsByIdsForAdd.mockResolvedValue([{ id: 'a' } as ArchiveRow]);
    const h = harness();
    h.addRows.mockReturnValue(false);
    const { result } = renderHook(() => usePaperTypeMix(h.archive, h.paper, h.bulk));
    act(() => { result.current.openDialog(); });
    await waitFor(() => expect(result.current.pool).toHaveLength(2));

    await act(async () => { await result.current.confirm({ total: 2, objectivePercent: 100 }); });

    expect(toastInfo).not.toHaveBeenCalled();
    expect(result.current.open).toBe(true);
  });
});
