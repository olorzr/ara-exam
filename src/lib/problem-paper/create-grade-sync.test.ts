import { beforeEach, describe, expect, it, vi } from 'vitest';

const toast = { success: vi.fn(), warning: vi.fn(), info: vi.fn(), error: vi.fn() };
const requestGradeSync = vi.fn();
const fireGradeSync = vi.fn();
vi.mock('sonner', () => ({ toast }));
vi.mock('@/lib/grade-sync-client', async (orig) => ({
  ...(await orig<typeof import('@/lib/grade-sync-client')>()),
  requestGradeSync: (...a: unknown[]) => requestGradeSync(...a),
  fireGradeSync: (...a: unknown[]) => fireGradeSync(...a),
}));

const { registerCreatedPaper, CREATE_SYNC_TIMEOUT_MS } = await import('./create-grade-sync');
const { DEFAULT_PAPER_SETTINGS } = await import('./settings');
const { OMR_TEMPLATE_MISMATCH_MESSAGE } = await import('@/lib/grade-sync-client');

const CARD = { id: '22222222-2222-4222-8222-222222222222', name: '객관식 30', perSheet: 30 };
const plain = { ...DEFAULT_PAPER_SETTINGS, omr: false };
const omr = { ...DEFAULT_PAPER_SETTINGS, omr: true };
const carded = { ...omr, omrCard: CARD };

beforeEach(() => {
  toast.success.mockReset();
  toast.warning.mockReset();
  toast.info.mockReset();
  toast.error.mockReset();
  requestGradeSync.mockReset();
  fireGradeSync.mockReset();
});

describe('registerCreatedPaper', () => {
  it('OMR 이 아니면 등록하지 않는다', async () => {
    await registerCreatedPaper('p1', plain);
    expect(requestGradeSync).not.toHaveBeenCalled();
    expect(fireGradeSync).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('문제지를 만들었어요.');
  });

  it('카드 없는 OMR 문제지는 예전처럼 쏘고 떠난다', async () => {
    await registerCreatedPaper('p1', omr);
    expect(fireGradeSync).toHaveBeenCalledWith('/api/sync-paper-to-grades', { paperId: 'p1' });
    expect(requestGradeSync).not.toHaveBeenCalled();
    expect(toast.success.mock.calls[0][0]).toMatch(/등록하는 중/);
  });

  it('카드를 고른 문제지는 등록을 기다려 결과를 알린다(코덱스 36R)', async () => {
    let finish: (v: unknown) => void = () => {};
    requestGradeSync.mockReturnValue(new Promise((r) => { finish = r; }));
    let done = false;
    const run = registerCreatedPaper('p1', carded).then(() => { done = true; });
    await Promise.resolve();
    expect(done).toBe(false);
    expect(fireGradeSync).not.toHaveBeenCalled();
    finish({ ok: true, result: {}, omrTemplateMismatch: false });
    await run;
    expect(requestGradeSync).toHaveBeenCalledWith('/api/sync-paper-to-grades', { paperId: 'p1' }, { keepalive: true });
    expect(toast.success).toHaveBeenCalledWith('문제지를 만들고 학원 성적에도 등록했어요.');
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('카드 확인을 못 받으면 다시 보내는 길과 함께 경고한다', async () => {
    requestGradeSync.mockResolvedValue({ ok: false, reason: 'intake_template_unconfirmed' });
    await registerCreatedPaper('p1', carded);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning.mock.calls[0][0]).toMatch(/확인해 주지 않았어요.*학원 성적에 등록/);
  });

  it('로그인이 없거나 응답을 못 받아도 경고한다', async () => {
    requestGradeSync.mockResolvedValueOnce(null).mockResolvedValueOnce(undefined);
    await registerCreatedPaper('p1', carded);
    await registerCreatedPaper('p1', carded);
    expect(toast.warning.mock.calls[0][0]).toMatch(/로그인이 만료/);
    expect(toast.warning.mock.calls[1][0]).toMatch(/연결하지 못했어요/);
  });

  it('붙은 양식이 다르면 카드 경고를 따로 띄운다', async () => {
    requestGradeSync.mockResolvedValue({ ok: true, result: {}, omrTemplateMismatch: true });
    await registerCreatedPaper('p1', carded);
    expect(toast.warning).toHaveBeenCalledWith(OMR_TEMPLATE_MISMATCH_MESSAGE, expect.anything());
  });

  it('더 새 판이 이미 들어가 있으면(stale) 등록했다고 말하지 않는다(코덱스 92R)', async () => {
    requestGradeSync.mockResolvedValue({ ok: true, result: { stale: true }, omrTemplateMismatch: false });
    await registerCreatedPaper('p1', carded);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.info.mock.calls[0][0]).toMatch(/정답표는 그 판 그대로/);
  });

  it('그 사이 채점이 시작돼 정답표가 안 바뀌었으면 등록했다고 말하지 않는다(코덱스 93R)', async () => {
    requestGradeSync.mockResolvedValue({ ok: true, result: { answerKeyFrozen: true }, omrTemplateMismatch: false });
    await registerCreatedPaper('p1', carded);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error.mock.calls[0][0]).toMatch(/정답표는 바뀌지 않았어요/);
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('정답표가 굳었고 카드도 다르면 두 경고를 다 띄운다(코덱스 93R)', async () => {
    requestGradeSync.mockResolvedValue({ ok: true, result: { answerKeyFrozen: true }, omrTemplateMismatch: true });
    await registerCreatedPaper('p1', carded);
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.warning).toHaveBeenCalledWith(OMR_TEMPLATE_MISMATCH_MESSAGE, expect.anything());
  });

  it('등록이 멈추면 기한 뒤 확인 못 함으로 알리고 끝난다(코덱스 37R)', async () => {
    vi.useFakeTimers();
    try {
      requestGradeSync.mockReturnValue(new Promise(() => {}));
      let done = false;
      const run = registerCreatedPaper('p1', carded).then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(CREATE_SYNC_TIMEOUT_MS - 1);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await run;
      expect(toast.success).not.toHaveBeenCalled();
      expect(toast.warning.mock.calls[0][0]).toMatch(/아직 확인하지 못했어요/);
      expect(toast.warning.mock.calls[0][0]).toMatch(/학원 성적에 등록/);
    } finally {
      vi.useRealTimers();
    }
  });
});
