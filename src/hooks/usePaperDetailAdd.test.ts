import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { EMPTY_FILTERS } from '@/lib/problem-bank/filters';
import type { ArchiveRow } from './useProblemArchive';

const fetchProblemsByIdsForAdd = vi.fn();
const toastError = vi.fn();
const toastInfo = vi.fn();
vi.mock('@/lib/problem-bank/type-mix-queries', () => ({ fetchProblemsByIdsForAdd: (...a: unknown[]) => fetchProblemsByIdsForAdd(...a) }));
vi.mock('sonner', () => ({ toast: { error: (...a: unknown[]) => toastError(...a), info: (...a: unknown[]) => toastInfo(...a) } }));

const { usePaperDetailAdd, DETAIL_ADD_DROPPED, DETAIL_ADD_NONE } = await import('./usePaperDetailAdd');

const row = (id: string, passage_id: string | null = 'ps1') => ({ id, passage_id } as unknown as ArchiveRow);

function harness(addResult = true) {
  let locked = false;
  let exclusion = 0;
  let clear = 0;
  const addRows = vi.fn(() => addResult);
  const bulk = {
    addRows,
    lock: { acquire: () => { if (locked) return false; locked = true; return true; }, release: () => { locked = false; } },
    exclusionSeq: () => exclusion,
  };
  const paper = { clearSeq: () => clear };
  const archive = { filters: { ...EMPTY_FILTERS, no_composite: true } };
  return {
    archive, paper, bulk, addRows,
    isLocked: () => locked,
    bumpExclusion: () => { exclusion += 1; },
    bumpClear: () => { clear += 1; },
  };
}

beforeEach(() => {
  fetchProblemsByIdsForAdd.mockReset();
  toastError.mockReset();
  toastInfo.mockReset();
});

describe('usePaperDetailAdd — 누르는 순간 다시 확인하고 담는다(코덱스 10·11R)', () => {
  it('아직 걸리는 문항만 담고 빠진 수를 담긴 뒤에 알린다 · 빼기 조건을 넘겨 읽는다', async () => {
    fetchProblemsByIdsForAdd.mockResolvedValue([row('a')]);
    const h = harness();
    const { result } = renderHook(() => usePaperDetailAdd(h.archive, h.paper, h.bulk));
    let added = false;
    await act(async () => { added = await result.current.addChecked([row('a'), row('b')], () => true); });
    expect(added).toBe(true);
    expect(fetchProblemsByIdsForAdd).toHaveBeenCalledWith(['a', 'b'], { no_composite: true });
    expect(h.addRows).toHaveBeenCalledWith([row('a')]);
    expect(toastInfo).toHaveBeenCalledWith(DETAIL_ADD_DROPPED(1));
    expect(h.isLocked()).toBe(false);
  });

  it('하나도 안 남으면 담지 않는다', async () => {
    fetchProblemsByIdsForAdd.mockResolvedValue([]);
    const h = harness();
    const { result } = renderHook(() => usePaperDetailAdd(h.archive, h.paper, h.bulk));
    await act(async () => { await result.current.addChecked([row('a')], () => true); });
    expect(h.addRows).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith(DETAIL_ADD_NONE);
  });

  it('⚠️ 상한에 막혀 하나도 안 들었으면 빠진 수를 알리지 않는다(코덱스 11R)', async () => {
    fetchProblemsByIdsForAdd.mockResolvedValue([row('a')]);
    const h = harness(false);
    const { result } = renderHook(() => usePaperDetailAdd(h.archive, h.paper, h.bulk));
    await act(async () => { await result.current.addChecked([row('a'), row('b')], () => true); });
    expect(toastInfo).not.toHaveBeenCalled();
  });

  it('⚠️ 다시 읽는 사이 창을 닫았거나·빼기 조건이 바뀌었거나·캔버스를 비웠으면 담지 않는다', async () => {
    for (const spoil of ['close', 'exclusion', 'clear'] as const) {
      const h = harness();
      let open = true;
      fetchProblemsByIdsForAdd.mockImplementation(async () => {
        if (spoil === 'close') open = false;
        if (spoil === 'exclusion') h.bumpExclusion();
        if (spoil === 'clear') h.bumpClear();
        return [row('a')];
      });
      const { result } = renderHook(() => usePaperDetailAdd(h.archive, h.paper, h.bulk));
      await act(async () => { await result.current.addChecked([row('a')], () => open); });
      expect(h.addRows).not.toHaveBeenCalled();
      expect(h.isLocked()).toBe(false);
    }
  });

  it('⚠️ 다시 읽는 동안 잠금을 잡고 busy 다 — 다른 담기·저장이 기다린다', async () => {
    let release: (v: unknown[]) => void = () => {};
    fetchProblemsByIdsForAdd.mockReturnValue(new Promise((r) => { release = r; }));
    const h = harness();
    const { result } = renderHook(() => usePaperDetailAdd(h.archive, h.paper, h.bulk));
    let pending: Promise<boolean> = Promise.resolve(false);
    act(() => { pending = result.current.addChecked([row('a')], () => true); });
    expect(h.isLocked()).toBe(true);
    expect(result.current.busy).toBe(true);
    await act(async () => { release([row('a')]); await pending; });
    expect(h.isLocked()).toBe(false);
    expect(result.current.busy).toBe(false);
  });

  it('⚠️ 지문이 없던 문항도 id 로 다시 본다 — 그사이 지문에 붙어 「지문 없는 문항만」 에서 벗어났으면 담지 않는다(정지 게이트)', async () => {
    fetchProblemsByIdsForAdd.mockResolvedValue([]);
    const h = harness();
    h.archive.filters = { ...EMPTY_FILTERS, no_passage: true };
    const { result } = renderHook(() => usePaperDetailAdd(h.archive, h.paper, h.bulk));
    await act(async () => { await result.current.addChecked([row('a', null)], () => true); });
    expect(fetchProblemsByIdsForAdd).toHaveBeenCalledWith(['a'], { no_passage: true });
    expect(h.addRows).not.toHaveBeenCalled();
  });

  it('⚠️ 창을 닫아 취소하면 잠금·busy 를 곧바로 풀고, 늦게 온 응답은 담지도 남의 잠금을 풀지도 않는다(코덱스 12R)', async () => {
    let release: (v: unknown[]) => void = () => {};
    fetchProblemsByIdsForAdd.mockReturnValue(new Promise((r) => { release = r; }));
    const h = harness();
    const { result } = renderHook(() => usePaperDetailAdd(h.archive, h.paper, h.bulk));
    let pending: Promise<boolean> = Promise.resolve(false);
    act(() => { pending = result.current.addChecked([row('a')], () => true); });
    act(() => { result.current.cancel(); });
    expect(h.isLocked()).toBe(false);
    expect(result.current.busy).toBe(false);
    // 그사이 다른 담기가 잠갔다 — 늦게 온 응답이 그 잠금을 풀면 안 된다
    expect(h.bulk.lock.acquire()).toBe(true);
    await act(async () => { release([row('a')]); await pending; });
    expect(h.addRows).not.toHaveBeenCalled();
    expect(h.isLocked()).toBe(true);
  });

  it('⚠️ 그사이 다른 지문으로 옮겨진 형제는 담지 않는다 — 창이 보여 준 지문 그대로인 문항만(정지 게이트)', async () => {
    fetchProblemsByIdsForAdd.mockResolvedValue([row('a', 'ps1'), row('b', 'ps2')]);
    const h = harness();
    const { result } = renderHook(() => usePaperDetailAdd(h.archive, h.paper, h.bulk));
    await act(async () => { await result.current.addChecked([row('a', 'ps1'), row('b', 'ps1')], () => true); });
    expect(h.addRows).toHaveBeenCalledWith([row('a', 'ps1')]);
    expect(toastInfo).toHaveBeenCalledWith(DETAIL_ADD_DROPPED(1));
  });
});
