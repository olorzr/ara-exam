import { beforeEach, describe, expect, it, vi } from 'vitest';

const warning = vi.fn();
vi.mock('sonner', () => ({ toast: { warning: (m: string) => warning(m) } }));
vi.mock('./supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } },
}));

const { fireGradeSync, OMR_TEMPLATE_MISMATCH_MESSAGE } = await import('./grade-sync-client');

/** 응답 본문 하나를 돌려주는 fetch */
function respond(body: unknown): void {
  vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => body })));
}

beforeEach(() => {
  warning.mockReset();
  vi.unstubAllGlobals();
});

describe('fireGradeSync — 만들기 뒤 자동 등록', () => {
  it('붙은 OMR 카드가 고른 것과 다르면 경고한다(그새 고치기가 다른 카드를 붙인 stale 응답, 코덱스 2R)', async () => {
    respond({ ok: true, stale: true, omrTemplateMismatch: true });
    fireGradeSync('/api/sync-paper-to-grades', { paperId: 'p1' });
    await vi.waitFor(() => expect(warning).toHaveBeenCalledWith(OMR_TEMPLATE_MISMATCH_MESSAGE));
  });

  it('카드가 맞으면 아무 말도 하지 않는다', async () => {
    respond({ ok: true, omrTemplateMismatch: false });
    fireGradeSync('/api/sync-paper-to-grades', { paperId: 'p1' });
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(warning).not.toHaveBeenCalled();
  });

  it('실패면 실패만 알린다(카드 경고를 덧붙이지 않는다)', async () => {
    respond({ ok: false, reason: 'intake_failed', status: 500, omrTemplateMismatch: true });
    fireGradeSync('/api/sync-paper-to-grades', { paperId: 'p1' });
    await vi.waitFor(() => expect(warning).toHaveBeenCalledTimes(1));
    expect(warning.mock.calls[0][0]).toContain('자동 등록 실패');
  });
});
