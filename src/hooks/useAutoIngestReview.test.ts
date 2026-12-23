import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { sampleDraft } from '@/lib/auto-ingest/test-fixtures';
import type { AutoIngestJobView } from '@/lib/auto-ingest/review-view';

const api = vi.hoisted(() => ({
  fetchReview: vi.fn(), saveReviewEdits: vi.fn(), confirmReview: vi.fn(), discardReview: vi.fn(),
}));
vi.mock('@/lib/auto-ingest/review-client', () => api);

import { countFieldIssues, useAutoIngestReview } from './useAutoIngestReview';

const JOB = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const job: AutoIngestJobView = {
  id: JOB, mine: true, schoolName: '검증중학교', year: 2025, grade: '중2', semester: 1, examType: '중간', subject: null,
  status: '확인대기', skipReason: null, draftRev: 3, draftInvalid: false, assets: null, expiresAt: null, createdAt: '2026-12-23T00:00:00Z',
};
const draft = sampleDraft();
const PROBLEM = draft.problems[0].id;

async function loaded() {
  api.fetchReview.mockResolvedValue({ ok: true, job, draft });
  const hook = renderHook(() => useAutoIngestReview(JOB));
  await waitFor(() => expect(hook.result.current.phase).toBe('ready'));
  return hook;
}

describe('useAutoIngestReview', () => {
  beforeEach(() => Object.values(api).forEach((f) => f.mockReset()));

  it('불러오기 실패면 error 와 코드', async () => {
    api.fetchReview.mockResolvedValue({ ok: false, code: 'forbidden' });
    const { result } = renderHook(() => useAutoIngestReview(JOB));
    await waitFor(() => expect(result.current.phase).toBe('error'));
    expect(result.current.loadError).toBe('forbidden');
  });

  it('고친 것은 미리 보기에 바로 들고, 규칙에 어긋나면 거절한다', async () => {
    const { result } = await loaded();
    act(() => { expect(result.current.addEdit({ op: 'answer', problemId: PROBLEM, answer: '⑤' })).toBe(true); });
    expect(result.current.draft?.problems[0].answer).toBe('5');
    expect(result.current.draft?.problems[0].answerSource).toBe('선생님 입력');
    act(() => { expect(result.current.addEdit({ op: 'points', problemId: PROBLEM, points: 999 })).toBe(false); });
    expect(result.current.edits).toHaveLength(1);
  });

  it('저장하면 판 번호를 실어 보내고 새 판으로 바꾼다', async () => {
    const { result } = await loaded();
    act(() => { result.current.addEdit({ op: 'points', problemId: PROBLEM, points: 3 }); });
    api.saveReviewEdits.mockResolvedValue({ ok: true, rev: 4, draft: { ...draft, problems: [{ ...draft.problems[0], points: 3 }] } });
    await act(() => result.current.save());
    expect(api.saveReviewEdits).toHaveBeenCalledWith(JOB, 3, [{ op: 'points', problemId: PROBLEM, points: 3 }]);
    expect(result.current.job?.draftRev).toBe(4);
    expect(result.current.edits).toHaveLength(0);
  });

  it('한 지문에 같은 작품명이 둘 생기는 저장은 보내지 않는다 — 한 번에 둘 다 바꾸면 보낸다', async () => {
    const two = sampleDraft();
    two.passages[0].works = [{ label: '', title: '동백꽃', author: '김유정' }, { label: '', title: '봄봄', author: '김유정' }];
    api.fetchReview.mockResolvedValue({ ok: true, job, draft: two });
    const { result } = renderHook(() => useAutoIngestReview(JOB));
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    const passageId = two.passages[0].id;
    act(() => { result.current.addEdit({ op: 'work', passageId, index: 0, title: '봄봄', author: '김유정' }); });
    await act(() => result.current.save());
    expect(api.saveReviewEdits).not.toHaveBeenCalled();
    expect(result.current.notice).toEqual({ code: 'duplicate_work', suspects: [] });
    act(() => { result.current.addEdit({ op: 'work', passageId, index: 1, title: '만무방', author: '김유정' }); });
    api.saveReviewEdits.mockResolvedValue({ ok: true, rev: 4, draft: two });
    await act(() => result.current.save());
    expect(api.saveReviewEdits).toHaveBeenCalledTimes(1);
  });

  it('앞의 고침과 이어 적용했을 때 어긋나면 거절하고, 번호가 겹치면 저장을 보내지 않는다', async () => {
    const other = { ...draft.problems[0], id: '00000000-0000-4000-8000-000000000009', number: draft.problems[0].number + 1 };
    api.fetchReview.mockResolvedValue({ ok: true, job, draft: { ...draft, problems: [...draft.problems, other] } });
    const { result } = renderHook(() => useAutoIngestReview(JOB));
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    act(() => { expect(result.current.addEdit({ op: 'number', problemId: PROBLEM, number: other.number })).toBe(true); });
    await act(() => result.current.save());
    expect(api.saveReviewEdits).not.toHaveBeenCalled();
    expect(result.current.notice?.code).toBe('duplicate_number');
    act(() => { expect(result.current.addEdit({ op: 'remove', id: other.id })).toBe(true); });
    // 남은 문항이 하나뿐이라 뺄 수 없다
    act(() => { expect(result.current.addEdit({ op: 'remove', id: PROBLEM })).toBe(false); });
    expect(result.current.edits.at(-1)).toEqual({ op: 'remove', id: other.id });
  });

  it('판이 어긋나면 알림을 남기고 고친 것은 지킨다', async () => {
    const { result } = await loaded();
    act(() => { result.current.addEdit({ op: 'points', problemId: PROBLEM, points: 3 }); });
    api.saveReviewEdits.mockResolvedValue({ ok: false, code: 'stale_rev' });
    await act(() => result.current.save());
    expect(result.current.notice?.code).toBe('stale_rev');
    expect(result.current.edits).toHaveLength(1);
    api.fetchReview.mockResolvedValue({ ok: true, job: { ...job, draftRev: 5 }, draft });
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.job?.draftRev).toBe(5));
    expect(result.current.edits).toHaveLength(0);
    expect(result.current.notice).toBeNull();
  });

  it('다시 불러오는 동안은 고치지도 넣지도 않는다 — 옛 판의 글이 새 판을 덮지 않게', async () => {
    const { result } = await loaded();
    let arrive: (v: unknown) => void = () => undefined;
    api.fetchReview.mockReturnValue(new Promise((r) => { arrive = r; }));
    const before = result.current.fieldScope.epoch;
    act(() => result.current.reload());
    expect(result.current.phase).toBe('loading');
    expect(result.current.fieldScope.epoch).toBe(before + 1);
    act(() => { expect(result.current.addEdit({ op: 'points', problemId: PROBLEM, points: 3 })).toBe(false); });
    await act(() => result.current.confirm());
    expect(api.confirmReview).not.toHaveBeenCalled();
    await act(async () => arrive({ ok: true, job: { ...job, draftRev: 5 }, draft }));
    act(() => { expect(result.current.addEdit({ op: 'points', problemId: PROBLEM, points: 3 })).toBe(true); });
  });

  it('고친 것이 남아 있으면 넣지 않는다', async () => {
    const { result } = await loaded();
    act(() => { result.current.addEdit({ op: 'points', problemId: PROBLEM, points: 3 }); });
    await act(() => result.current.confirm());
    expect(api.confirmReview).not.toHaveBeenCalled();
  });

  it('치는 중·틀린 값 칸을 세고, 그동안은 넣지 않는다 — 되돌리기는 칸 차례를 올린다', async () => {
    const { result } = await loaded();
    act(() => { result.current.fieldScope.report('a', 'pending'); });
    act(() => { result.current.fieldScope.report('b', 'invalid'); });
    expect(result.current.fieldIssues).toEqual({ pending: 1, invalid: 1 });
    await act(() => result.current.confirm());
    expect(api.confirmReview).not.toHaveBeenCalled();
    act(() => { result.current.fieldScope.report('a', 'clean'); result.current.fieldScope.report('b', 'clean'); });
    expect(result.current.fieldIssues).toEqual({ pending: 0, invalid: 0 });
    const before = result.current.fieldScope.epoch;
    act(() => result.current.resetEdits());
    expect(result.current.fieldScope.epoch).toBe(before + 1);
  });

  it('칸을 떠나며 넘긴 고친 것은 그리기 전에도 넣기를 막는다', async () => {
    const { result } = await loaded();
    const { addEdit, confirm } = result.current;
    await act(async () => {
      addEdit({ op: 'points', problemId: PROBLEM, points: 3 });
      await confirm();
    });
    expect(api.confirmReview).not.toHaveBeenCalled();
  });

  it('countFieldIssues', () => {
    expect(countFieldIssues(new Map([['a', 'pending'], ['b', 'pending'], ['c', 'invalid']]))).toEqual({ pending: 2, invalid: 1 });
  });

  it('넣기 성공·닮은 작품명 실패', async () => {
    const { result } = await loaded();
    const suspects = [{ title: '동백꽃', similar: '동백 꽃', author: '김유정', reason: '띄어쓰기' }];
    api.confirmReview.mockResolvedValueOnce({ ok: false, code: 'similar_title', suspects });
    await act(() => result.current.confirm());
    expect(result.current.notice).toEqual({ code: 'similar_title', suspects });
    api.confirmReview.mockResolvedValueOnce({ ok: true, sourceId: 'src', assetsPending: true });
    await act(() => result.current.confirm());
    expect(api.confirmReview).toHaveBeenLastCalledWith(JOB, 3);
    expect(result.current.outcome).toEqual({ kind: 'confirmed', sourceId: 'src', assetsPending: true });
  });

  it('버리기', async () => {
    const { result } = await loaded();
    api.discardReview.mockResolvedValue({ ok: true });
    await act(() => result.current.discard());
    expect(result.current.outcome).toEqual({ kind: 'discarded' });
  });
});
