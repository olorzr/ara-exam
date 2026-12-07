import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const updatePaper = vi.fn();
const requestGradeSync = vi.fn();
const toast = { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() };

vi.mock('sonner', () => ({ toast }));
vi.mock('@/lib/grade-sync-client', async (orig) => ({
  ...(await orig<typeof import('@/lib/grade-sync-client')>()),
  requestGradeSync: (...a: unknown[]) => requestGradeSync(...a),
}));
const requestOmrCardListReload = vi.fn();
vi.mock('@/lib/problem-paper/omr-card-refresh', async (orig) => ({
  ...(await orig<typeof import('@/lib/problem-paper/omr-card-refresh')>()),
  requestOmrCardListReload: () => requestOmrCardListReload(),
}));
const omrCardKept = vi.fn(async () => true);
vi.mock('@/lib/problem-paper/omr-card-kept', async (orig) => ({
  ...(await orig<typeof import('@/lib/problem-paper/omr-card-kept')>()),
  omrCardKept: (...a: unknown[]) => omrCardKept(...(a as [])),
}));
vi.mock('@/lib/problem-paper/paper-edit', async (orig) => ({
  ...(await orig<typeof import('@/lib/problem-paper/paper-edit')>()),
  updatePaper: (...a: unknown[]) => updatePaper(...a),
}));

const { usePaperEditSave, OMR_EDIT_CONFIRM, OMR_CARD_CHANGE_NOTE } = await import('./usePaperEditSave');
const { PaperEditBlockedError, PaperEditConflictError } = await import('@/lib/problem-paper/paper-edit');
const { DEFAULT_PAPER_SETTINGS } = await import('@/lib/problem-paper/settings');
const { PaperOmrCardRejectedError } = await import('@/lib/problem-paper/omr-card-refresh');

const paper = {
  items: [{ problemId: 'q1', passageId: null, itemId: 'i1' }, { problemId: 'q2', passageId: null }],
  title: '고친 제목',
  settings: { ...DEFAULT_PAPER_SETTINGS, columns: 1 as const },
  omrPlan: null,
};
const okResult = { updatedAt: 'v2', totalQuestions: 2, passageChanged: [] };

function setup(omr = false, over: Partial<typeof paper> = {}) {
  return renderHook(() => usePaperEditSave({ paperId: 'p1', expectUpdatedAt: 'v1', omr, paper: { ...paper, ...over } }));
}

beforeEach(() => {
  updatePaper.mockReset();
  requestGradeSync.mockReset();
  requestOmrCardListReload.mockReset();
  Object.values(toast).forEach((fn) => fn.mockReset());
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});

describe('usePaperEditSave', () => {
  it('검사에 걸리면 보내지 않는다', async () => {
    const { result } = setup(false, { title: ' ' });
    let ok = true;
    await act(async () => { ok = await result.current.save(); });
    expect(ok).toBe(false);
    expect(updatePaper).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/제목/));
  });

  it('OMR 아닌 문제지 — 확인창 없이 항목·버전·설정을 보내고 성적은 건드리지 않는다', async () => {
    updatePaper.mockResolvedValue(okResult);
    const { result } = setup();
    let ok = false;
    await act(async () => { ok = await result.current.save(); });
    expect(ok).toBe(true);
    expect(window.confirm).not.toHaveBeenCalled();
    expect(updatePaper).toHaveBeenCalledWith({
      paperId: 'p1', expectUpdatedAt: 'v1', title: '고친 제목',
      entries: [{ item: 'i1' }, { problem: 'q2' }], settings: { columns: 1, showSource: true },
    });
    expect(requestGradeSync).not.toHaveBeenCalled();
  });

  it('OMR 문제지 — 확인창을 거절하면 보내지 않는다', async () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    const { result } = setup(true);
    await act(async () => { await result.current.save(); });
    expect(window.confirm).toHaveBeenCalledWith(OMR_EDIT_CONFIRM);
    expect(updatePaper).not.toHaveBeenCalled();
  });

  it('OMR 문제지 — 저장 뒤 정답표 재등록을 기다리고 결과대로 알린다', async () => {
    updatePaper.mockResolvedValue(okResult);
    const { result } = setup(true);

    requestGradeSync.mockResolvedValueOnce({ ok: true, result: {} });
    await act(async () => { await result.current.save(); });
    // 방금 저장한 판을 싣는다 — 그사이 또 고쳤으면 라우트가 거절한다
    expect(requestGradeSync).toHaveBeenCalledWith('/api/sync-paper-to-grades', { paperId: 'p1', revision: 'v2' }, { keepalive: true });
    expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/정답표도 새로 등록/));

    requestGradeSync.mockResolvedValueOnce({ ok: true, result: { answerKeyFrozen: true } });
    await act(async () => { await result.current.save(); });
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/채점이 시작돼/), expect.anything());

    requestGradeSync.mockResolvedValueOnce({ ok: false, reason: 'exception' });
    await act(async () => { await result.current.save(); });
    expect(toast.warning).toHaveBeenCalledWith(expect.stringMatching(/반영하지 못했어요/), expect.anything());
  });

  it('재등록이 멈추면 기한 뒤 저장됨 + 확인 못 함으로 알리고 끝난다(코덱스 38R)', async () => {
    const { GRADE_SYNC_WAIT_MS } = await import('@/lib/problem-paper/grade-sync-wait');
    vi.useFakeTimers();
    try {
      updatePaper.mockResolvedValue(okResult);
      requestGradeSync.mockReturnValue(new Promise(() => {}));
      const { result } = setup(true);
      let ok: boolean | null = null;
      let run: Promise<void> = Promise.resolve();
      act(() => { run = result.current.save().then((v) => { ok = v; }); });
      await act(async () => { await vi.advanceTimersByTimeAsync(GRADE_SYNC_WAIT_MS - 1); });
      expect(ok).toBeNull();
      expect(result.current.saving).toBe(true);
      await act(async () => { await vi.advanceTimersByTimeAsync(1); await run; });
      expect(ok).toBe(true);
      expect(result.current.saving).toBe(false);
      expect(toast.warning).toHaveBeenCalledWith(expect.stringMatching(/아직 확인하지 못했어요.*학원 성적에 등록/), expect.anything());
      expect(toast.success).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('성적 시험에 붙은 카드가 다르면 얼었든·옛 판이든 따로 알린다(코덱스 1R)', async () => {
    const { OMR_TEMPLATE_MISMATCH_MESSAGE } = await import('@/lib/grade-sync-client');
    updatePaper.mockResolvedValue(okResult);
    const { result } = setup(true);
    requestGradeSync.mockResolvedValueOnce({ ok: true, result: { answerKeyFrozen: true }, omrTemplateMismatch: true });
    await act(async () => { await result.current.save(); });
    expect(toast.warning).toHaveBeenCalledWith(OMR_TEMPLATE_MISMATCH_MESSAGE, expect.anything());

    toast.warning.mockReset();
    requestGradeSync.mockResolvedValueOnce({ ok: true, result: { stale: true }, omrTemplateMismatch: true });
    await act(async () => { await result.current.save(); });
    expect(toast.warning).toHaveBeenCalledWith(OMR_TEMPLATE_MISMATCH_MESSAGE, expect.anything());

    toast.warning.mockReset();
    requestGradeSync.mockResolvedValueOnce({ ok: true, result: {} });
    await act(async () => { await result.current.save(); });
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('더 새 판이 이미 들어가 있으면(stale) 새로 등록했다고 말하지 않는다(코덱스 48R)', async () => {
    updatePaper.mockResolvedValue(okResult);
    const { result } = setup(true);
    requestGradeSync.mockResolvedValueOnce({ ok: true, result: { stale: true } });
    await act(async () => { await result.current.save(); });
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.info).toHaveBeenCalledWith(expect.stringMatching(/더 새로 고친 문제지가 학원 성적에 이미/), expect.anything());
  });

  it('지문 판이 다른 자리를 알린다', async () => {
    updatePaper.mockResolvedValue({ ...okResult, passageChanged: [3, 4] });
    const { result } = setup();
    await act(async () => { await result.current.save(); });
    expect(toast.info).toHaveBeenCalledWith(expect.stringMatching(/^3, 4번은/), expect.anything());
  });

  it('충돌·막힘은 상태로 남긴다', async () => {
    updatePaper.mockRejectedValueOnce(new PaperEditConflictError());
    const { result } = setup();
    await act(async () => { await result.current.save(); });
    expect(result.current.conflict).toBe(true);

    updatePaper.mockRejectedValueOnce(new PaperEditBlockedError('graded'));
    await act(async () => { await result.current.save(); });
    expect(result.current.blocked).toBe('graded');
  });

  it('카드가 거절되면 카드 목록을 다시 읽게 하고, 다른 실패는 그러지 않는다(코덱스 14R)', async () => {
    updatePaper.mockRejectedValueOnce(new PaperOmrCardRejectedError('고른 OMR 카드(객관식 30)를 쓸 수 없어요'));
    const { result } = setup();
    let ok = true;
    await act(async () => { ok = await result.current.save(); });
    expect(ok).toBe(false);
    expect(requestOmrCardListReload).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith('고른 OMR 카드(객관식 30)를 쓸 수 없어요');

    updatePaper.mockRejectedValueOnce(new Error('다른 실패'));
    await act(async () => { await result.current.save(); });
    expect(requestOmrCardListReload).toHaveBeenCalledTimes(1);
  });

  describe('OMR 카드(sql/122)', () => {
    const OLD = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: '객관식 90 (A)', perSheet: 90 };
    const NEW = { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: '객관식 30', perSheet: 30 };
    const run = async (now: typeof OLD | undefined, saved: typeof OLD | undefined) => {
      updatePaper.mockResolvedValue(okResult);
      requestGradeSync.mockResolvedValue({ ok: true, result: {} });
      const settings = { ...paper.settings, omr: true, ...(now ? { omrCard: now } : {}) };
      const { result } = renderHook(() => usePaperEditSave({
        paperId: 'p1', expectUpdatedAt: 'v1', omr: true, savedCard: saved, paper: { ...paper, settings },
      }));
      await act(async () => { await result.current.save(); });
    };

    it('카드를 바꾸면 확인창이 알리고 새 카드를 싣는다', async () => {
      await run(NEW, OLD);
      expect(window.confirm).toHaveBeenCalledWith(OMR_EDIT_CONFIRM + OMR_CARD_CHANGE_NOTE);
      expect(updatePaper).toHaveBeenCalledWith(expect.objectContaining({
        settings: { columns: 1, showSource: true, omrCard: NEW },
      }));
    });

    it('바꾼 카드가 저장되지 않았으면(sql/122 전) 저장 뒤 따로 알린다(코덱스 45R)', async () => {
      const { OMR_CARD_NOT_SAVED_MESSAGE } = await import('@/lib/problem-paper/omr-card-kept');
      omrCardKept.mockResolvedValueOnce(false);
      await run(NEW, OLD);
      expect(omrCardKept).toHaveBeenLastCalledWith('p1', 'v2');   // 이 저장이 만든 판에서 확인한다(46R)
      expect(toast.error).toHaveBeenCalledWith(OMR_CARD_NOT_SAVED_MESSAGE, expect.anything());
    });

    it('안 바꾸면 예전 모양 그대로 보낸다(카드 없음)', async () => {
      await run(OLD, OLD);
      expect(window.confirm).toHaveBeenCalledWith(OMR_EDIT_CONFIRM);
      expect(updatePaper).toHaveBeenCalledWith(expect.objectContaining({ settings: { columns: 1, showSource: true } }));
    });
  });
});
