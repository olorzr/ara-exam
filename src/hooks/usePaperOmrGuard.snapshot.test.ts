import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

// 인쇄 직전 확인의 마지막 상태 물음(코덱스 64R) — 판 확인 **뒤에** 묻고 그 스냅샷의 판 · 문제지 있음으로 정한다
const live = vi.fn();
vi.mock('@/lib/problem-paper/omr-cards', () => ({ fetchOmrCardLive: (id: string) => live(id) }));
const toastError = vi.fn();
vi.mock('sonner', () => ({ toast: { error: (m: string) => toastError(m) } }));
const editStates = vi.fn();
vi.mock('@/lib/problem-paper/paper-edit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/problem-paper/paper-edit')>()),
  fetchPaperEditStates: (ids: string[], signal?: AbortSignal) => editStates(ids, signal),
}));

const { usePaperOmrGuard } = await import('./usePaperOmrGuard');
const { PAPER_CARD_MISSING_MESSAGE, PAPER_PRINT_STALE_MESSAGE } = await import('@/lib/problem-paper/paper-card-snapshot');

const CARD = { id: '00000000-0000-4000-8000-000000000060', name: '객관식 60', perSheet: 60 };
const URL = 'https://x.supabase.co/storage/v1/object/public/omr/c60.pdf';
const READ = { missing: false, perSheet: 60, fileUrl: URL };
const VIEWED = '2026-12-06T02:30:00.123456+00:00';
const STATE = (revision: string | null) => new Map([['paper-1', {
  reason: null, inBook: false, pending: false, frozen: false, workbook: false, cardUnverified: false, cardFileUrl: URL, cardRevision: revision,
}]]);

/** 판 확인 — `hold()` 뒤의 확인은 손으로 끝낼 때까지 붙잡는다 */
function revisionGate() {
  let held = false;
  let release: (v: boolean) => void = () => {};
  const calls = { n: 0 };
  const check = () => {
    calls.n++;
    return held ? new Promise<boolean>((r) => { release = r; }) : Promise.resolve(false);
  };
  return { check, calls, hold: () => { held = true; }, unhold: () => { held = false; }, release: (v: boolean) => release(v) };
}

const guard = (check: () => Promise<boolean>, prints = true) => renderHook(({ p }) =>
  usePaperOmrGuard(CARD, p, check, 'paper-1', true, undefined, undefined, VIEWED), { initialProps: { p: prints } });

beforeEach(() => {
  live.mockReset();
  toastError.mockReset();
  editStates.mockReset();
  live.mockResolvedValue(READ);
});

describe('usePaperOmrGuard — 마지막 상태 물음의 스냅샷(코덱스 64R)', () => {
  it('판을 확인하는 사이 문제지가 지워지면 멈춘다 — 앞 물음의 깨끗한 답으로 인쇄하지 않는다', async () => {
    let gone = false;
    editStates.mockImplementation(async () => (gone ? new Map() : STATE(VIEWED)));
    const rev = revisionGate();
    const { result } = guard(rev.check);
    await waitFor(() => expect(result.current.checking).toBe(false));
    rev.hold();
    const before = rev.calls.n;
    let pending!: Promise<boolean>;
    act(() => { pending = result.current.check(); });
    await waitFor(() => expect(rev.calls.n).toBe(before + 1));   // 인쇄 직전의 판 확인이 돈다
    gone = true;                                                  // 그 사이 문제지(와 받는 시험)가 지워졌다
    let stop: boolean | null = null;
    await act(async () => { rev.release(false); stop = await pending; });
    expect(stop).toBe(true);
    expect(toastError).toHaveBeenCalledWith(PAPER_CARD_MISSING_MESSAGE);
  });

  it('마지막 물음의 판이 이 화면과 다르면 멈춘다(판 확인이 늦게 온 옛 답이어도)', async () => {
    let revision = VIEWED;
    editStates.mockImplementation(async () => STATE(revision));
    const rev = revisionGate();
    const { result } = guard(rev.check);
    await waitFor(() => expect(result.current.checking).toBe(false));
    revision = '2026-12-06T02:30:00.123457+00:00';   // 다른 곳에서 고쳤다 — 판 확인은 '그대로' 로 답한다
    let stop: boolean | null = null;
    await act(async () => { stop = await result.current.check(); });
    expect(stop).toBe(true);
    expect(toastError).toHaveBeenCalledWith(PAPER_PRINT_STALE_MESSAGE);
  });

  it('판이 같으면(표기가 달라도) 인쇄한다', async () => {
    editStates.mockResolvedValue(STATE('2026-12-06 02:30:00.123456+00'));
    const { result } = guard(revisionGate().check);
    await waitFor(() => expect(result.current.checking).toBe(false));
    let stop: boolean | null = null;
    await act(async () => { stop = await result.current.check(); });
    expect(stop).toBe(false);
    expect(toastError).not.toHaveBeenCalled();
  });

  it('마지막 물음을 못 하면(조회 실패) 막지 않는다 — 조회 실패로 인쇄를 영영 막지 않는다', async () => {
    let fail = false;
    editStates.mockImplementation(async () => { if (fail) throw new Error('down'); return STATE(VIEWED); });
    const { result } = guard(revisionGate().check);
    await waitFor(() => expect(result.current.checking).toBe(false));
    fail = true;
    let stop: boolean | null = null;
    await act(async () => { stop = await result.current.check(); });
    expect(stop).toBe(false);
  });

  it('답지는 판이 달라도 스냅샷으로 막지 않는다(판 확인만 본다)', async () => {
    editStates.mockResolvedValue(STATE('2026-12-06T02:30:00.123457+00:00'));
    const { result } = guard(revisionGate().check, false);
    let stop: boolean | null = null;
    await act(async () => { stop = await result.current.check(); });
    expect(stop).toBe(false);
    expect(toastError).not.toHaveBeenCalled();
  });

  // 코덱스 65R — 확인을 통과한 뒤 미뤄진 인쇄(번호 확인창) 전에 다른 물음이 지워짐 · 새 판을 알았다
  it.each([
    ['지워짐', () => new Map(), PAPER_CARD_MISSING_MESSAGE],
    ['새 판', () => STATE('2026-12-06T02:30:00.123457+00:00'), PAPER_PRINT_STALE_MESSAGE],
  ] as const)('확인 뒤 다른 물음이 %s 을 알았으면 stopsNow 가 멈춘다', async (_label, later, message) => {
    let after = false;
    editStates.mockImplementation(async () => (after ? later() : STATE(VIEWED)));
    const { result } = guard(revisionGate().check);
    await waitFor(() => expect(result.current.checking).toBe(false));
    let stop: boolean | null = null;
    await act(async () => { stop = await result.current.check(); });
    expect(stop).toBe(false);
    after = true;
    await act(async () => { await result.current.holdLink.check(); });   // 창 복귀 물음 같은 다른 물음
    expect(result.current.stopsNow()).toBe(true);
    expect(toastError).toHaveBeenCalledWith(message);
  });

  // 코덱스 66R — 판 확인을 기다리는 사이 답지로 바꿨으면 마지막 상태 물음을 시작하지 않는다(멈춘 물음이 답지 인쇄를 붙잡았다)
  it('판 확인 중 답지로 바꾸면 마지막 상태 물음 없이 판만 보고 인쇄한다', async () => {
    editStates.mockResolvedValue(STATE(VIEWED));
    const rev = revisionGate();
    const { result, rerender } = guard(rev.check);
    await waitFor(() => expect(result.current.checking).toBe(false));
    rev.hold();
    const before = rev.calls.n;
    let pending!: Promise<boolean>;
    act(() => { pending = result.current.check(); });
    await waitFor(() => expect(rev.calls.n).toBe(before + 1));
    rerender({ p: false });
    const asks = editStates.mock.calls.length;
    let stop: boolean | null = null;
    await act(async () => { rev.unhold(); rev.release(false); stop = await pending; });
    expect(stop).toBe(false);
    expect(editStates.mock.calls.length).toBe(asks);
  });

  it('판 확인 중 반영 대기가 되면 한 번만 알린다', async () => {
    let held = false;
    editStates.mockImplementation(async () => {
      const state = STATE(VIEWED);
      if (held) state.set('paper-1', { ...state.get('paper-1')!, pending: true });
      return state;
    });
    const rev = revisionGate();
    const { result } = guard(rev.check);
    await waitFor(() => expect(result.current.checking).toBe(false));
    rev.hold();
    const before = rev.calls.n;
    let pending!: Promise<boolean>;
    act(() => { pending = result.current.check(); });
    await waitFor(() => expect(rev.calls.n).toBe(before + 1));
    held = true;
    let stop: boolean | null = null;
    await act(async () => { rev.release(false); stop = await pending; });
    expect(stop).toBe(true);
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  it('답지는 stopsNow 도 스냅샷으로 막지 않는다', async () => {
    let after = false;
    editStates.mockImplementation(async () => (after ? new Map() : STATE(VIEWED)));
    const { result } = guard(revisionGate().check, false);
    await waitFor(() => expect(result.current.checking).toBe(false));
    after = true;
    await act(async () => { await result.current.holdLink.check(); });
    expect(result.current.stopsNow()).toBe(false);
  });

  // 코덱스 67R — 마지막 상태 물음이 늦게 오는 사이 시작한 더 새 물음(다시 보낸 뒤 · 창 복귀)이 '반영 대기' 를 가져온다
  it('마지막 물음 뒤 더 새 물음이 끝날 때까지 기다리고, 그것이 반영 대기면 멈춘다', async () => {
    const queue: ((m: Map<string, unknown>) => void)[] = [];
    let gating = false;
    editStates.mockImplementation(() => (gating ? new Promise((r) => { queue.push(r); }) : Promise.resolve(STATE(VIEWED))));
    const rev = revisionGate();
    const { result } = guard(rev.check);
    await waitFor(() => expect(result.current.checking).toBe(false));
    rev.hold();
    const before = rev.calls.n;
    let pending!: Promise<boolean>;
    act(() => { pending = result.current.check(); });
    await waitFor(() => expect(rev.calls.n).toBe(before + 1));
    gating = true;
    await act(async () => { rev.release(false); });
    await waitFor(() => expect(queue.length).toBe(1));                 // 마지막 상태 물음
    act(() => { void result.current.holdLink.check(); });             // 그 사이 시작한 더 새 물음
    await waitFor(() => expect(queue.length).toBe(2));
    let stop: boolean | null = null;
    void pending.then((v) => { stop = v; });
    await act(async () => { queue[0](STATE(VIEWED)); });
    await new Promise((r) => setTimeout(r, 20));
    expect(stop).toBe(null);                                           // 더 새 물음이 끝나기 전에는 정하지 않는다
    const late = STATE(VIEWED);
    late.set('paper-1', { ...late.get('paper-1')!, pending: true });
    await act(async () => { queue[1](late); });
    await waitFor(() => expect(stop).toBe(true));
  });

  // 코덱스 69R — 마지막 상태 물음 뒤 상태 물음만 기다리면, 그 사이 시작한 카드 읽기('없어짐')를 건너뛰고 캐시된 카드로 인쇄했다
  it('마지막 물음 뒤 아직 도는 카드 읽기까지 기다리고, 그것이 카드 없어짐이면 멈춘다', async () => {
    const queue: ((m: Map<string, unknown>) => void)[] = [];
    let gating = false;
    editStates.mockImplementation(() => (gating ? new Promise((r) => { queue.push(r); }) : Promise.resolve(STATE(VIEWED))));
    const rev = revisionGate();
    const { result } = guard(rev.check);
    await waitFor(() => expect(result.current.checking).toBe(false));
    rev.hold();
    const before = rev.calls.n;
    let pending!: Promise<boolean>;
    act(() => { pending = result.current.check(); });
    await waitFor(() => expect(rev.calls.n).toBe(before + 1));
    gating = true;
    await act(async () => { rev.release(false); });
    await waitFor(() => expect(queue.length).toBe(1));                 // 마지막 상태 물음
    let finishCard: (v: unknown) => void = () => {};
    live.mockReturnValueOnce(new Promise((r) => { finishCard = r; }));
    act(() => { void result.current.live.recheck(); });                // 그 사이 시작한 카드 읽기(카드 PDF 등)
    let stop: boolean | null = null;
    void pending.then((v) => { stop = v; });
    await act(async () => { queue[0](STATE(VIEWED)); });
    await new Promise((r) => setTimeout(r, 20));
    expect(stop).toBe(null);                                           // 카드 읽기가 끝나기 전에는 정하지 않는다
    await act(async () => { finishCard({ missing: true }); });
    await waitFor(() => expect(queue.length).toBe(2));                 // 카드 읽기를 반영했으니 상태를 한 번 더 묻는다(99R)
    await act(async () => { queue[1](STATE(VIEWED)); });
    await waitFor(() => expect(stop).toBe(true));
  });
});

