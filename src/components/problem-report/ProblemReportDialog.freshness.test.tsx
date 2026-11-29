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

/** 열 때·보낼 때 판 견주기(`useReportFreshness`) — 창 본 테스트(ProblemReportDialog.test)가 300줄을 넘어 뗐다 */
describe('ProblemReportDialog 판 견주기', () => {
  it('저장 항목의 문제지가 그사이 다른 곳에서 고쳐졌으면 열 때 막는다(RPC 가 반드시 거절한다)', async () => {
    render(
      <ProblemReportDialog
        open onClose={() => undefined}
        target={{ kind: 'paperItem', paperId: 'paper1', itemId: 'i7', revision: 'rev-old', problemId: 'p1', label: '5번' }}
      />,
    );
    expect(await screen.findByRole('alert')).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'answer' } });
    expect(screen.getByRole('button', { name: '신고하기' })).toHaveProperty('disabled', true);
  });

  it('목록을 띄운 뒤 문항이 고쳐졌으면 알리되 신고는 막지 않는다', async () => {
    render(<ProblemReportDialog open onClose={() => undefined} target={{ kind: 'problem', problemId: 'p-changed', label: '3번', seen: { problem: 'u-old' } }} />);
    expect(await screen.findByText(/화면을 띄운 뒤 이 문항/)).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'answer' } });
    expect(screen.getByRole('button', { name: '신고하기' })).toHaveProperty('disabled', false);
  });

  it('목록을 띄운 뒤 문항이 지워졌으면 막는다(신고할 문항이 없다)', async () => {
    render(<ProblemReportDialog open onClose={() => undefined} target={{ kind: 'problem', problemId: 'p-gone', label: '3번', seen: { problem: 'u-old' } }} />);
    expect((await screen.findByRole('alert')).textContent).toContain('지워졌어요');
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'answer' } });
    expect(screen.getByRole('button', { name: '신고하기' })).toHaveProperty('disabled', true);
  });

  it('바뀌었는지 확인하지 못하면 막지 않되 그 사실을 보인다', async () => {
    render(<ProblemReportDialog open onClose={() => undefined} target={{ kind: 'problem', problemId: 'p-fail', label: '3번', seen: { problem: 'u-old' } }} />);
    expect(await screen.findByText(/확인하지 못했어요/)).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'answer' } });
    expect(screen.getByRole('button', { name: '신고하기' })).toHaveProperty('disabled', false);
  });

  it('저장 항목의 문제지 판을 확인하지 못하면 문제지에 담긴 모습이 남는다고 알린다', async () => {
    render(
      <ProblemReportDialog
        open onClose={() => undefined}
        target={{ kind: 'paperItem', paperId: 'paper-fail', itemId: 'i7', revision: 'rev-now', problemId: 'p1', label: '5번' }}
      />,
    );
    expect(await screen.findByText(/문제지에 담긴 모습이 남고/)).toBeTruthy();
  });

  it('판이 같으면 아무 안내도 없다', async () => {
    render(<ProblemReportDialog open onClose={() => undefined} target={{ kind: 'problem', problemId: 'p1', label: '3번', seen: { problem: 'u-old' } }} />);
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'answer' } });
    await waitFor(() => expect(screen.getByRole('button', { name: '신고하기' })).toHaveProperty('disabled', false));
    expect(screen.queryByText(/고쳐졌어요/)).toBeNull();
    expect(screen.queryByText(/확인하지 못했어요/)).toBeNull();
  });

  it('창을 연 뒤 문항이 고쳐졌으면 보내기 직전에 멈추고 안내를 띄운다 — 다시 누르면 보낸다(쓰던 글은 그대로)', async () => {
    let rev = 'u-old';
    revisions.impl = async () => ({ problem: rev, source: 's1', passage: null });
    const onClose = vi.fn();
    render(<ProblemReportDialog open onClose={onClose} target={{ kind: 'problem', problemId: 'p-live', label: '3번', seen: { problem: 'u-old' } }} />);
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'answer' } });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '정답 틀림' } });
    await waitFor(() => expect(screen.getByRole('button', { name: '신고하기' })).toHaveProperty('disabled', false));
    rev = 'u-new';
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(m.toast.warning).toHaveBeenCalled());
    expect(m.submit).not.toHaveBeenCalled();
    expect(await screen.findByText(/고쳐졌어요/)).toBeTruthy();
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('정답 틀림');
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(m.submit).toHaveBeenCalledTimes(1);
    revisions.impl = null;
  });

  it('보내기 직전 바뀜을 잡으면 태그·출처 칸도 새로 읽는다(옛 지문으로 다시 거절되지 않게)', async () => {
    let rev = 'u-old';
    revisions.impl = async () => ({ problem: rev, source: 's1', passage: null });
    render(<ProblemReportDialog open onClose={() => undefined} target={{ kind: 'problem', problemId: 'p-tag', label: '3번', seen: { problem: 'u-old' } }} />);
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'tag' } });
    await waitFor(() => expect(screen.getByRole('button', { name: '신고하기' })).toHaveProperty('disabled', false));
    const reads = m.state.mock.calls.length;
    rev = 'u-new';
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(m.state.mock.calls.length).toBeGreaterThan(reads));
    expect(m.submit).not.toHaveBeenCalled();
    revisions.impl = null;
  });

  it('보내기 직전 바뀜을 잡으면 원본 쪽 미리보기를 새로 마운트한다(새 원본으로 확인하게)', async () => {
    let rev = 'u-old';
    revisions.impl = async () => ({ problem: rev, source: 's1', passage: null });
    render(<ProblemReportDialog open onClose={() => undefined} target={{ kind: 'problem', problemId: 'p-orig', label: '3번', seen: { problem: 'u-old' } }} />);
    const before = screen.getByTestId('origin');
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'answer' } });
    await waitFor(() => expect(screen.getByRole('button', { name: '신고하기' })).toHaveProperty('disabled', false));
    rev = 'u-new';
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(m.toast.warning).toHaveBeenCalled());
    expect(screen.getByTestId('origin')).not.toBe(before);
    revisions.impl = null;
  });

  it('바뀜을 보여 주는 동안은 정답 신고여도 머리 줄을 지금 출처·번호로 바꾼다(지문은 안 싣는다)', async () => {
    render(<ProblemReportDialog open onClose={() => undefined} target={{ kind: 'problem', problemId: 'p-changed', label: '옛 머리 3번', seen: { problem: 'u-old' } }} />);
    expect(await screen.findByText(/고쳐졌어요/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('옛 머리 3번')).toBeNull());
    expect(screen.getByText(/상현중.*7번/)).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'answer' } });
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(m.submit).toHaveBeenCalled());
    expect(m.submit.mock.calls[0][0]).not.toHaveProperty('stateToken');
  });

  it('보내기 직전 확인을 못 읽으면 한 번 알리고 멈춘다 — 다시 누르면 보낸다', async () => {
    let fail = false;
    revisions.impl = async () => (fail ? Promise.reject(new Error('x')) : { problem: 'u-old', source: 's1', passage: null });
    const onClose = vi.fn();
    render(<ProblemReportDialog open onClose={onClose} target={{ kind: 'problem', problemId: 'p-flaky', label: '3번', seen: { problem: 'u-old' } }} />);
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'answer' } });
    await waitFor(() => expect(screen.getByRole('button', { name: '신고하기' })).toHaveProperty('disabled', false));
    fail = true;
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(m.toast.warning).toHaveBeenCalled());
    expect(m.submit).not.toHaveBeenCalled();
    expect(await screen.findByText(/확인하지 못했어요/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(m.submit).toHaveBeenCalledTimes(1);
    revisions.impl = null;
  });

  it('태그를 고른 채 열 때 확인이 늦게 바뀜을 잡으면 태그·출처를 새로 읽는다', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    revisions.impl = async () => { await gate; return { problem: 'u-new', source: 's1', passage: null }; };
    render(<ProblemReportDialog open onClose={() => undefined} target={{ kind: 'problem', problemId: 'p-slow', label: '3번', seen: { problem: 'u-old' } }} />);
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'tag' } });
    await waitFor(() => expect(m.state).toHaveBeenCalled());
    const reads = m.state.mock.calls.length;
    release();
    expect(await screen.findByText(/고쳐졌어요/)).toBeTruthy();
    await waitFor(() => expect(m.state.mock.calls.length).toBeGreaterThan(reads));
    revisions.impl = null;
  });

  it('정답 신고는 머리 줄 새로 읽기가 멈춰도 막지 않는다', async () => {
    m.state.mockImplementationOnce(() => new Promise(() => {}));
    render(<ProblemReportDialog open onClose={() => undefined} target={{ kind: 'problem', problemId: 'p-changed', label: '3번', seen: { problem: 'u-old' } }} />);
    expect(await screen.findByText(/고쳐졌어요/)).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'answer' } });
    expect(screen.getByRole('button', { name: '신고하기' })).toHaveProperty('disabled', false);
  });

  it('바뀜을 잡았는데 지금 출처·번호를 못 읽는 동안은 머리 줄이 옛 값이라고 밝힌다', async () => {
    m.state.mockImplementationOnce(() => new Promise(() => {}));
    render(<ProblemReportDialog open onClose={() => undefined} target={{ kind: 'problem', problemId: 'p-changed', label: '옛 3번', seen: { problem: 'u-old' } }} />);
    expect(await screen.findByText(/바뀌기 전 출처·번호/)).toBeTruthy();
    expect(screen.getByText('옛 3번')).toBeTruthy();
  });

  it('확인한 판을 신고에 싣고, 서버가 판이 달라 거절하면 바뀐 것을 창에 띄운다', async () => {
    let rev = 'u-old';
    revisions.impl = async () => ({ problem: rev, source: 's1', passage: null });
    render(<ProblemReportDialog open onClose={() => undefined} target={{ kind: 'problem', problemId: 'p-srv', label: '3번', seen: { problem: 'u-old', source: 's1' } }} />);
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'answer' } });
    await waitFor(() => expect(screen.getByRole('button', { name: '신고하기' })).toHaveProperty('disabled', false));
    m.submit.mockImplementationOnce(async () => { rev = 'u-new'; throw new Error('이 문항이 방금 다른 곳에서 바뀌었어요.'); });
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(m.submit).toHaveBeenCalled());
    expect(m.submit.mock.calls[0][0]).toMatchObject({ problemId: 'p-srv', seen: { problem: 'u-old', source: 's1' } });
    expect(await screen.findByText(/고쳐졌어요/)).toBeTruthy();
    revisions.impl = null;
  });

  it('머리 줄 조회가 실패해도 출처 신고를 고르면 새로 읽는다(요청 열쇠가 다르다)', async () => {
    m.state.mockRejectedValueOnce(new Error('x'));
    render(<ProblemReportDialog open onClose={() => undefined} target={{ kind: 'problem', problemId: 'p-changed', label: '3번', seen: { problem: 'u-old' } }} />);
    expect(await screen.findByText(/고쳐졌어요/)).toBeTruthy();
    await waitFor(() => expect(m.state).toHaveBeenCalled());
    const reads = m.state.mock.calls.length;
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'source' } });
    await waitFor(() => expect(m.state.mock.calls.length).toBeGreaterThan(reads));
  });

  it('바뀜 안내에 지금 문항을 새 탭으로 여는 링크가 있다(쓰던 글을 잃지 않게)', async () => {
    render(<ProblemReportDialog open onClose={() => undefined} target={{ kind: 'problem', problemId: 'p-changed', label: '3번', seen: { problem: 'u-old' } }} />);
    const link = await screen.findByRole('link', { name: '지금 문항·지문 보기(새 탭)' });
    expect(link.getAttribute('href')).toBe('/problems/edit/p-changed');
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('판 확인이 읽은 지금 출처로 원본 대조 화면을 잇는다(카드의 옛 출처가 아니라)', async () => {
    revisions.impl = async () => ({ problem: 'u-new', source: 's1', passage: null, sourceId: 's-now' });
    render(<ProblemReportDialog open onClose={() => undefined} target={{ kind: 'problem', problemId: 'p-moved', label: '3번', seen: { problem: 'u-old' }, sourceId: 's-old' }} />);
    const link = await screen.findByRole('link', { name: '지금 문항·지문 보기(새 탭)' });
    expect(link.getAttribute('href')).toBe('/problems/sources/s-now?item=p-moved');
    revisions.impl = null;
  });

  it('판 충돌(40001)로 거절된 뒤 판을 못 읽으면 판을 읽어야 보낼 수 있다고 알리고 안 보낸다 — 다른 실패면 다시 보낸다', async () => {
    let fail = false;
    revisions.impl = async () => (fail ? Promise.reject(new Error('x')) : { problem: 'u-old', source: 's1', passage: null });
    const { unmount } = render(<ProblemReportDialog open onClose={() => undefined} target={{ kind: 'problem', problemId: 'p-c', label: '3번', seen: { problem: 'u-old' } }} />);
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'answer' } });
    await waitFor(() => expect(screen.getByRole('button', { name: '신고하기' })).toHaveProperty('disabled', false));
    m.submit.mockImplementationOnce(async () => { fail = true; throw new ReportSubmitError('바뀌었어요', '40001'); });
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    expect(await screen.findByText(/신고가 거절됐는데 바뀐 내용을 아직 읽지 못했어요/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(m.toast.warning).toHaveBeenCalled());
    expect(m.submit).toHaveBeenCalledTimes(1);
    unmount();

    m.submit.mockClear();
    fail = false;
    const onClose = vi.fn();
    render(<ProblemReportDialog open onClose={onClose} target={{ kind: 'problem', problemId: 'p-g', label: '3번', seen: { problem: 'u-old' } }} />);
    fireEvent.change(screen.getByRole('combobox', { name: '오류 종류' }), { target: { value: 'answer' } });
    await waitFor(() => expect(screen.getByRole('button', { name: '신고하기' })).toHaveProperty('disabled', false));
    m.submit.mockImplementationOnce(async () => { fail = true; throw new ReportSubmitError('검사 위반', '23514'); });
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(m.submit).toHaveBeenCalledTimes(1));
    // 판 읽기는 계속 실패 — 처음엔 '확인 못 함' 으로 한 번 멈추고, 그다음엔 보인 판을 실어 다시 보낸다
    await waitFor(() => expect(screen.getByRole('button', { name: '신고하기' })).toHaveProperty('disabled', false));
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(m.toast.warning).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: '신고하기' }));
    await waitFor(() => expect(m.submit).toHaveBeenCalledTimes(2));
    expect(m.submit.mock.calls[1][0]).toMatchObject({ seen: { problem: 'u-old' } });
    revisions.impl = null;
  });

  it('문제지 항목 신고의 원본 쪽은 문제 은행의 지금 쪽이라고 밝힌다(신고는 문제지에 담긴 모습)', async () => {
    render(
      <ProblemReportDialog
        open onClose={() => undefined}
        target={{ kind: 'paperItem', paperId: 'paper1', itemId: 'i7', revision: 'rev-now', problemId: 'p1', label: '5번' }}
      />,
    );
    expect(await screen.findByText(/문제 은행 원본의 지금 쪽이에요/)).toBeTruthy();
  });
});
