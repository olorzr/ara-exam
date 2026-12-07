import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

// 코덱스 77R — 학생용 인쇄 확인이 바탕 상태 물음을 기다리는 사이 답지로 갔다가(기다림이 끊기고 판만 본다) 판 확인이 끝나기 전에
// 학생용으로 돌아오면, 시작·끝 모드가 같아 끊긴 기다림의 옛 결과로 인쇄했다. 확인 도중 화면이 한 번이라도 바뀌었다가
// 문제지·교사용으로 끝나면 다시 누르게 한다.
const live = vi.fn();
vi.mock('@/lib/problem-paper/omr-cards', () => ({ fetchOmrCardLive: (id: string) => live(id) }));
const toastError = vi.fn();
vi.mock('sonner', () => ({ toast: { error: (m: string) => toastError(m) } }));
const editStates = vi.fn();
vi.mock('@/lib/problem-paper/paper-edit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/problem-paper/paper-edit')>()),
  fetchPaperEditStates: (ids: string[], signal?: AbortSignal) => editStates(ids, signal),
}));

const { usePaperOmrGuard, PRINT_MODE_CHANGED_MESSAGE } = await import('./usePaperOmrGuard');

const CARD = { id: '00000000-0000-4000-8000-000000000060', name: '객관식 60', perSheet: 60 };
const URL = 'https://x.supabase.co/storage/v1/object/public/omr/c60.pdf';
const VIEWED = '2026-12-06T02:30:00.123456+00:00';
const STATE = () => new Map([['paper-1', {
  reason: null, inBook: false, pending: false, frozen: false, workbook: false, cardUnverified: false, cardFileUrl: URL, cardRevision: VIEWED,
}]]);

/** 판 확인 — `hold()` 뒤의 확인은 손으로 끝낼 때까지 붙잡는다 */
function revisionGate() {
  let held = false;
  const releases: ((v: boolean) => void)[] = [];
  const check = () => (held ? new Promise<boolean>((r) => { releases.push(r); }) : Promise.resolve(false));
  return {
    check, hold: () => { held = true; },
    release: async (v: boolean) => { held = false; for (const r of releases.splice(0)) r(v); },
    waiting: () => releases.length,
  };
}

const guard = (check: () => Promise<boolean>) => renderHook(({ p, m }) =>
  usePaperOmrGuard(CARD, p, check, 'paper-1', true, undefined, m, VIEWED), { initialProps: { p: true, m: 'student' } });

beforeEach(() => {
  live.mockReset();
  toastError.mockReset();
  editStates.mockReset();
  live.mockResolvedValue({ missing: false, perSheet: 60, fileUrl: URL });
});

/** 확인을 마지막 상태 물음 뒤 바탕 물음 기다리기까지 데려간다 — 그 바탕 물음의 답 넣기를 돌려준다 */
async function toBackgroundWait(detour: boolean) {
  const queue: ((m: Map<string, unknown>) => void)[] = [];
  let gating = false;
  editStates.mockImplementation(() => (gating ? new Promise((r) => { queue.push(r); }) : Promise.resolve(STATE())));
  const rev = revisionGate();
  const view = guard(rev.check);
  await waitFor(() => expect(view.result.current.checking).toBe(false));
  gating = true;
  let stop: boolean | null = null;
  act(() => { void view.result.current.check().then((v) => { stop = v; }); });
  await waitFor(() => expect(queue.length).toBe(1));                    // 첫 상태 물음
  await act(async () => { queue[0](STATE()); });
  await waitFor(() => expect(queue.length).toBe(2));                    // 카드 읽기 · 판 확인 뒤 마지막 상태 물음
  act(() => { view.result.current.holdLink.refresh(); });               // 그 뒤 시작한 바탕 물음(다시 보낸 뒤 새로 고침)
  await waitFor(() => expect(queue.length).toBe(3));
  await act(async () => { queue[1](STATE()); });                        // 마지막 물음은 깨끗 — 바탕 물음을 기다린다
  if (detour) {
    rev.hold();
    view.rerender({ p: false, m: 'key' });                              // 답지 — 기다림을 끊고 판만 본다(판 확인은 붙잡힘)
    await waitFor(() => expect(rev.waiting()).toBe(1));
  }
  await act(async () => { queue[2](STATE()); });                        // 바탕 물음도 깨끗
  return { ...view, rev, queue, stopped: () => stop };
}

describe('usePaperOmrGuard — 확인 도중 답지로 갔다 돌아오면(코덱스 77R)', () => {
  it('판 확인이 끝나기 전에 학생용으로 돌아오면 인쇄하지 않고 다시 누르게 한다', async () => {
    const { rev, rerender, stopped } = await toBackgroundWait(true);
    rerender({ p: true, m: 'student' });
    await act(async () => { await rev.release(false); });
    await waitFor(() => expect(stopped()).toBe(true));
    expect(toastError).toHaveBeenCalledWith(PRINT_MODE_CHANGED_MESSAGE);
  });

  it('음성 대조 — 화면을 안 바꾸면 같은 흐름이 인쇄를 허락한다', async () => {
    const { queue, stopped } = await toBackgroundWait(false);
    await waitFor(() => expect(queue.length).toBe(4));                  // 바탕 물음을 반영했으니 상태를 한 번 더 묻는다(99R)
    await act(async () => { queue[3](STATE()); });
    await waitFor(() => expect(stopped()).toBe(false));
    expect(toastError).not.toHaveBeenCalled();
  });

  it('답지로 끝나면 예전처럼 판만 보고 인쇄한다', async () => {
    const { rev, stopped } = await toBackgroundWait(true);
    await act(async () => { await rev.release(false); });
    await waitFor(() => expect(stopped()).toBe(false));
    expect(toastError).not.toHaveBeenCalled();
  });
});

describe('usePaperOmrGuard — 즉시 인쇄도 허락한 확인의 화면을 본다(코덱스 82R)', () => {
  it('답지로 통과한 확인 뒤 학생용이 커밋되면 stopsNow 가 멈추고 다시 누르게 한다', async () => {
    editStates.mockResolvedValue(STATE());
    const view = guard(() => Promise.resolve(false));
    await waitFor(() => expect(view.result.current.checking).toBe(false));
    view.rerender({ p: false, m: 'key' });
    let stop: boolean | null = null;
    await act(async () => { stop = await view.result.current.check(); });
    expect(stop).toBe(false);
    view.rerender({ p: true, m: 'student' });                            // 인쇄 콜백이 돌기 전에 학생용 커밋
    expect(view.result.current.stopsNow()).toBe(true);
    expect(toastError).toHaveBeenCalledWith(PRINT_MODE_CHANGED_MESSAGE);
  });

  it('음성 대조 — 같은 화면이면 통과한다', async () => {
    editStates.mockResolvedValue(STATE());
    const view = guard(() => Promise.resolve(false));
    await waitFor(() => expect(view.result.current.checking).toBe(false));
    view.rerender({ p: false, m: 'key' });
    await act(async () => { await view.result.current.check(); });
    expect(view.result.current.stopsNow()).toBe(false);
  });
});
