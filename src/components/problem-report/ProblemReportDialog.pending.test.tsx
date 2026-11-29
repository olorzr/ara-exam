import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMemoryStorage } from './test-storage';

const revisions = vi.hoisted(() => ({ impl: null as null | ((id: string) => Promise<unknown>) }));
const me = vi.hoisted(() => ({ id: 'u-me' as string | null }));
const m = vi.hoisted(() => ({
  submit: vi.fn<(...args: unknown[]) => Promise<string>>(async () => 'r1'),
  notify: vi.fn<(...args: unknown[]) => Promise<'reached' | 'failed'>>(async () => 'reached'),
  count: vi.fn<(...args: unknown[]) => Promise<number>>(async () => 0),
  state: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
    tags: { work_titles: ['동백꽃'], unit_path: ['1. 문학'], area_path: [], grammar_paths: ['단어 > 품사'] },
    source: { source_type: '내신기출', title: '', school_name: '상현중', year: '2026', grade: '중2', semester: '1학기', exam_type: '중간', publisher: '' },
    number: 7,
    token: 'tok-1',
  })),
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: me.id ? { id: me.id } : null }) }));
vi.mock('sonner', () => ({ toast: m.toast }));
vi.mock('@/lib/problem-report/notify-client', () => ({ notifyProblemReport: m.notify }));
vi.mock('@/lib/problem-report/queries', () => ({
  REPORT_CONFLICT_CODE: '40001',
  currentUserId: async () => me.id,
  ReportSubmitError: class extends Error { code: string; constructor(msg: string, code: string) { super(msg); this.code = code; } },
  submitProblemReport: m.submit,
  countOpenReports: m.count,
  fetchReportState: m.state,
  fetchPaperRevision: async (id: string) => (id === 'paper-fail' ? Promise.reject(new Error('x')) : 'rev-now'),
  fetchProblemRevisions: async (id: string) => (revisions.impl ? revisions.impl(id) : id === 'p-fail' ? Promise.reject(new Error('x')) : id === 'p-gone' ? null : { problem: id === 'p-changed' ? 'u-new' : 'u-old', source: 's1', passage: null }),
  fetchPaperItemRefs: async (paperId: string, revision: string) => ({
    stale: revision !== 'rev-now',
    items: paperId === 'paperRlo' ? [
      { id: 'r1', problem_id: 'p1', snapshot: { stem_html: '<p>가</p>', number: 3, source: { source_type: '모의고사', title: '가', school_name: '', year: '', grade: '', exam_type: '', publisher: '' } } },
      { id: 'r2', problem_id: 'p2', snapshot: { stem_html: '<p>나</p>', number: 8, source: { source_type: '모의고사', title: `시험${String.fromCodePoint(0x202e)}`, school_name: '', year: '', grade: '', exam_type: '', publisher: '' } } },
    ] : [
      { id: 'i1', problem_id: 'p1', snapshot: { stem_html: '<p>첫 문항</p>', number: 3, source: { school_name: '압구정중학교', year: '2025', grade: '중1', exam_type: '기말' } } },
      { id: 'i2', problem_id: 'p2', snapshot: { stem_html: '<p>둘째 문항</p>', number: 4, source: { school_name: '압구정중학교', year: '2025', grade: '중1', exam_type: '기말' } } },
      { id: 'i3', problem_id: null, snapshot: { stem_html: '<p>지워진 문항</p>', number: 5, source: { school_name: '압구정중학교', year: '2025', grade: '중1', exam_type: '기말' } } },
    ],
  }),
}));
// 원본 쪽은 따로 테스트한다(ReportOriginalPage.test) — 여기서는 어느 문항의 원본을 여는지만 본다
vi.mock('./ReportOriginalPage', () => ({
  default: ({ problemId }: { problemId: string | null }) => <p data-testid="origin">원본:{problemId ?? '없음'}</p>,
}));

const { default: ProblemReportDialog } = await import('./ProblemReportDialog');
const { ReportSubmitError } = await import('@/lib/problem-report/queries');

let restoreStorage = () => {};
afterEach(() => { restoreStorage(); });
beforeEach(() => {
  restoreStorage = installMemoryStorage();
  m.submit.mockClear();
  m.notify.mockClear();
  m.notify.mockResolvedValue('reached');
  m.count.mockResolvedValue(0);
  m.state.mockClear();
  Object.values(m.toast).forEach((f) => f.mockClear());
});

/** 저장 응답을 잃었을 때 — 보낸 그대로 먼저 확정한다(같은 요청 번호, 코덱스 38R) */
describe('ProblemReportDialog 결과를 모르는 저장', () => {
  it('응답을 잃은 뒤 내용을 고쳐 눌러도 먼저 보낸 내용 그대로 다시 보내 확정하고, 고친 내용은 저장 안 됐다고 알린다', async () => {
    const onClose = vi.fn();
    render(<ProblemReportDialog open onClose={onClose} target={{ kind: 'problem', problemId: 'p-lost', label: '3번' }} />);
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'answer' } });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '처음 글' } });
    m.submit.mockRejectedValueOnce(new ReportSubmitError('Failed to fetch', ''));
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(m.submit).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('button', { name: '앞의 신고 다시 보내기' })).toHaveProperty('disabled', false));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '고친 글' } });
    // 단추가 앞 내용을 다시 보낸다는 것을 보이고 그 내용을 적는다
    expect(screen.getByRole('status').textContent).toContain('처음 글');
    fireEvent.click(screen.getByRole('button', { name: '앞의 신고 다시 보내기' }));
    await waitFor(() => expect(m.submit).toHaveBeenCalledTimes(2));
    expect(m.submit.mock.calls[1][0]).toEqual(m.submit.mock.calls[0][0]);
    // 창의 글(고친 글)은 저장되지 않았으니 창을 닫지 않는다 — 신고하기로 따로 보낼 수 있다(59R)
    await waitFor(() => expect(screen.getByRole('button', { name: '신고하기' })).toBeTruthy());
    expect(onClose).not.toHaveBeenCalled();
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('고친 글');
    expect(m.toast.success).toHaveBeenCalledWith(expect.stringContaining('앞에서 보낸 신고 내용이 저장됐어요'));
  });

  it('그사이 문항이 지워져 판 확인이 막아도, 남은 저장은 확정하러 보낼 수 있다', async () => {
    const onClose = vi.fn();
    let gone = false;
    revisions.impl = async () => (gone ? null : { problem: 'u-old', source: 's1', passage: null });
    render(<ProblemReportDialog open onClose={onClose} target={{ kind: 'problem', problemId: 'p-del', label: '3번', seen: { problem: 'u-old' } }} />);
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'answer' } });
    await waitFor(() => expect(screen.getByRole('button', { name: '신고하기' })).toHaveProperty('disabled', false));
    m.submit.mockImplementationOnce(async () => { gone = true; throw new ReportSubmitError('Failed to fetch', ''); });
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(m.submit).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/지워졌어요/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '앞의 신고 다시 보내기' })).toHaveProperty('disabled', false);
    fireEvent.click(screen.getByRole('button', { name: '앞의 신고 다시 보내기' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    revisions.impl = null;
  });

  it('앞의 신고 다시 보내기가 거절되면 그 누름에서 지금 내용을 보내지 않는다 — 신고하기를 따로 누르면 새 번호로 보낸다', async () => {
    const onClose = vi.fn();
    render(<ProblemReportDialog open onClose={onClose} target={{ kind: 'problem', problemId: 'p-rej', label: '3번' }} />);
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'answer' } });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '처음 글' } });
    m.submit.mockRejectedValueOnce(new ReportSubmitError('Failed to fetch', ''));
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '앞의 신고 다시 보내기' })).toHaveProperty('disabled', false));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '고친 글' } });
    m.submit.mockRejectedValueOnce(new ReportSubmitError('바뀌었어요', '40001'));
    fireEvent.click(screen.getByRole('button', { name: '앞의 신고 다시 보내기' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '신고하기' })).toHaveProperty('disabled', false));
    expect(m.submit).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const third = m.submit.mock.calls[2][0] as { note: string; requestId: string };
    expect(third.note).toBe('고친 글');
    expect(third.requestId).not.toBe((m.submit.mock.calls[0][0] as { requestId: string }).requestId);
  });

  it('문제지에서 결과를 모르는 저장이 남은 동안은 번호판을 잠근다(다시 보내기는 처음 고른 번호를 보낸다)', async () => {
    render(<ProblemReportDialog open onClose={() => undefined} target={{ kind: 'paper', paperId: 'paper1', revision: 'rev-now' }} />);
    await screen.findByRole('radiogroup', { name: '신고할 문항 번호' });
    fireEvent.click(screen.getByRole('radio', { name: '2번' }));
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'answer' } });
    m.submit.mockRejectedValueOnce(new ReportSubmitError('Failed to fetch', ''));
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '앞의 신고 다시 보내기' })).toHaveProperty('disabled', false));
    expect(screen.getByRole('radio', { name: '1번' })).toHaveProperty('disabled', true);
    // 다시 보낼 내용에 처음 고른 번호가 적힌다(다시 열어 번호판이 비어도 무엇을 보내는지 보이게, 52R)
    expect(screen.getByRole('status').textContent).toContain('2번');
  });

  it('앞의 신고 다시 보내기가 판 충돌로 거절되면 처음 보내기와 똑같이 판을 다시 읽는다', async () => {
    let rev = 'u-old';
    revisions.impl = async () => ({ problem: rev, source: 's1', passage: null });
    render(<ProblemReportDialog open onClose={() => undefined} target={{ kind: 'problem', problemId: 'p-pc', label: '3번', seen: { problem: 'u-old' } }} />);
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'answer' } });
    await waitFor(() => expect(screen.getByRole('button', { name: '신고하기' })).toHaveProperty('disabled', false));
    m.submit.mockRejectedValueOnce(new ReportSubmitError('Failed to fetch', ''));
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '앞의 신고 다시 보내기' })).toHaveProperty('disabled', false));
    m.submit.mockImplementationOnce(async () => { rev = 'u-new'; throw new ReportSubmitError('바뀌었어요', '40001'); });
    fireEvent.click(screen.getByRole('button', { name: '앞의 신고 다시 보내기' }));
    expect(await screen.findByText(/고쳐졌어요/)).toBeTruthy();
    revisions.impl = null;
  });

  it('보낸 계정을 실어 보낸다(RPC 가 auth.uid() 와 견준다), 다시 보내기도 같은 계정', async () => {
    m.submit.mockRejectedValueOnce(new ReportSubmitError('Gateway Timeout', '504'));
    render(<ProblemReportDialog open onClose={() => undefined} target={{ kind: 'problem', problemId: 'p-acct', label: '3번' }} />);
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'answer' } });
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(m.submit).toHaveBeenCalled());
    expect(m.submit.mock.calls[0][0]).toMatchObject({ expectedUser: 'u-me' });
    // 코드가 있어도(게이트웨이) 결과를 모른다 — 남긴다
    expect(await screen.findByRole('button', { name: '앞의 신고 다시 보내기' })).toBeTruthy();
  });

  it('누른 순간 계정을 못 읽으면(로그인 풀림) 보내지 않는다', async () => {
    me.id = null;
    render(<ProblemReportDialog open onClose={() => undefined} target={{ kind: 'problem', problemId: 'p-nouser', label: '3번' }} />);
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'answer' } });
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(m.toast.error).toHaveBeenCalledWith(expect.stringContaining('로그인')));
    expect(m.submit).not.toHaveBeenCalled();
    me.id = 'u-me';
  });

  it('처음 보내기가 RPC 거절이면 요청 번호를 바꾼다(번호 하나는 내용 하나)', async () => {
    const onClose = vi.fn();
    render(<ProblemReportDialog open onClose={onClose} target={{ kind: 'problem', problemId: 'p-rot', label: '3번' }} />);
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'answer' } });
    m.submit.mockRejectedValueOnce(new ReportSubmitError('검사 위반', '23514'));
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(m.submit).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('button', { name: '신고하기' })).toHaveProperty('disabled', false));
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(m.submit).toHaveBeenCalledTimes(2));
    const ids = m.submit.mock.calls.map((c) => (c[0] as { requestId: string }).requestId);
    expect(ids[1]).not.toBe(ids[0]);
  });
});
