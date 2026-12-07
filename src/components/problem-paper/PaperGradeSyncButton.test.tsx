import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

const requestGradeSync = vi.fn();
const toast = { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() };
vi.mock('sonner', () => ({ toast }));
vi.mock('@/lib/grade-sync-client', async (orig) => ({
  ...(await orig<typeof import('@/lib/grade-sync-client')>()),
  requestGradeSync: (...a: unknown[]) => requestGradeSync(...a),
}));

const { default: PaperGradeSyncButton } = await import('./PaperGradeSyncButton');
const { GRADE_SYNC_WAIT_MS } = await import('@/lib/problem-paper/grade-sync-wait');

beforeEach(() => {
  requestGradeSync.mockReset();
  Object.values(toast).forEach((fn) => fn.mockReset());
});
afterEach(() => vi.useRealTimers());

describe('PaperGradeSyncButton', () => {
  it('보는 판을 실어 보내고 결과를 알린 뒤 반영 대기를 다시 묻게 한다', async () => {
    requestGradeSync.mockResolvedValue({ ok: true, result: { created: false } });
    const onSynced = vi.fn();
    render(<PaperGradeSyncButton paperId="p1" revision="v1" onSynced={onSynced} />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /학원 성적에 등록/ })); });
    expect(requestGradeSync).toHaveBeenCalledWith('/api/sync-paper-to-grades', { paperId: 'p1', revision: 'v1' }, {});
    expect(toast.success).toHaveBeenCalled();
    // 기한 안에 끝났다 — 끝남 신호가 이미 울려 부르는 쪽은 상태를 또 묻지 않는다(코덱스 79R)
    expect(onSynced).toHaveBeenCalledTimes(1);
    expect(onSynced).toHaveBeenCalledWith(true);
  });

  it('채점이 시작돼 정답표가 안 바뀌었으면 보냈다고 먼저 말하지 않는다(코덱스 94R)', async () => {
    requestGradeSync.mockResolvedValue({ ok: true, result: { created: false, answerKeyFrozen: true } });
    render(<PaperGradeSyncButton paperId="p1" revision="v1" />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /학원 성적에 등록/ })); });
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).toHaveBeenCalledWith(expect.stringMatching(/정답표는 바뀌지 않았어요/), expect.anything());
  });

  it('요청이 멈추면 기한 뒤 단추를 풀고 다시 묻게 한다(코덱스 38R)', async () => {
    vi.useFakeTimers();
    requestGradeSync.mockReturnValue(new Promise(() => {}));
    const onSynced = vi.fn();
    render(<PaperGradeSyncButton paperId="p1" onSynced={onSynced} />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /학원 성적에 등록/ })); });
    expect((screen.getByRole('button', { name: /보내는 중/ }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(GRADE_SYNC_WAIT_MS); });
    expect((screen.getByRole('button', { name: /학원 성적에 등록/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(toast.warning).toHaveBeenCalledWith(expect.stringMatching(/아직 못 받았어요/));
    expect(onSynced).toHaveBeenCalledTimes(1);
    expect(onSynced).toHaveBeenCalledWith(false);
  });
});
