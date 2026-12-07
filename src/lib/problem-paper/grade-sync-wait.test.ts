import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const requestGradeSync = vi.fn();
vi.mock('@/lib/grade-sync-client', async (orig) => ({
  ...(await orig<typeof import('@/lib/grade-sync-client')>()),
  requestGradeSync: (...a: unknown[]) => requestGradeSync(...a),
}));

const {
  GRADE_SYNC_TIMED_OUT, GRADE_SYNC_WAIT_MS, notifyPaperSyncSettled, onPaperSyncSettled, requestPaperSyncWithin,
} = await import('./grade-sync-wait');

beforeEach(() => {
  requestGradeSync.mockReset();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('requestPaperSyncWithin', () => {
  it('기한 안에 끝나면 응답을 그대로 돌려주고, 끝났다는 신호도 울린다(코덱스 39R)', async () => {
    const heard = vi.fn();
    const stop = onPaperSyncSettled(heard);
    requestGradeSync.mockResolvedValue({ ok: true, result: {} });
    await expect(requestPaperSyncWithin({ paperId: 'p1', revision: 'v1' }, { keepalive: true })).resolves.toEqual({ ok: true, result: {} });
    expect(requestGradeSync).toHaveBeenCalledWith('/api/sync-paper-to-grades', { paperId: 'p1', revision: 'v1' }, { keepalive: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(heard).toHaveBeenCalledWith('p1');
    await vi.advanceTimersByTimeAsync(GRADE_SYNC_WAIT_MS * 2);
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
  });

  it('멈추면 기한에 물러나고, 늦게 끝나면 그 문제지 신호를 울린다(코덱스 38R)', async () => {
    const heard = vi.fn();
    const stop = onPaperSyncSettled(heard);
    let finish: (v: unknown) => void = () => {};
    requestGradeSync.mockReturnValue(new Promise((r) => { finish = r; }));
    let got: unknown = 'pending';
    const run = requestPaperSyncWithin({ paperId: 'p1' }).then((v) => { got = v; });
    await vi.advanceTimersByTimeAsync(GRADE_SYNC_WAIT_MS - 1);
    expect(got).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    await run;
    expect(got).toBe(GRADE_SYNC_TIMED_OUT);
    expect(heard).not.toHaveBeenCalled();
    finish({ ok: true, result: {} });
    await vi.advanceTimersByTimeAsync(0);
    expect(heard).toHaveBeenCalledWith('p1');
    stop();
  });

  it('듣기를 그만두면 신호가 안 온다', () => {
    const heard = vi.fn();
    const stop = onPaperSyncSettled(heard);
    stop();
    notifyPaperSyncSettled('p1');
    expect(heard).not.toHaveBeenCalled();
  });
});
