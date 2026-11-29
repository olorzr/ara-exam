import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const fetchPapers = vi.fn();
const toastError = vi.fn();
const creatorNames = vi.fn();

vi.mock('@/lib/problem-paper/paper-list', () => ({
  fetchPapers: (...args: unknown[]) => fetchPapers(...args),
  PAPER_LIST_LIMIT: 2,
}));
let authUser = { id: 'me', email: 'me@araeducation.co.kr' };
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: authUser }) }));
vi.mock('@/hooks/useCreatorNames', () => ({ useCreatorNames: (ids: readonly string[]) => creatorNames(ids) }));
/** 켜면 진짜 디바운스(300ms)를 쓴다 — 렌더 전에 정하고 테스트 안에서 바꾸지 않는다(훅 차례) */
let liveDebounce = false;
vi.mock('@/hooks/useDebouncedValue', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/useDebouncedValue')>();
  return { useDebouncedValue: <T,>(value: T, ms: number) => (liveDebounce ? actual.useDebouncedValue(value, ms) : value) };
});
vi.mock('sonner', () => ({ toast: { error: (...args: unknown[]) => toastError(...args) } }));

const { default: PaperExcludePickerDialog } = await import('./PaperExcludePickerDialog');
const { PAPER_EXCLUDE_MAX } = await import('@/lib/problem-bank/paper-exclusions');

const paper = (id: string, title: string, total_questions = 10, user_id = 'me', source_labels: string[] = []) => ({
  id, title, total_questions, user_id, source_labels, created_at: '2026-11-07T00:00:00Z',
});
const week1 = paper('p1', '음운 1주차', 112);
const week2 = paper('p2', '음운 2주차', 80);
const theirs = paper('t1', '최지은 품사 모음', 40, 'teacher-b');
const excluded1 = { id: 'p1', title: '음운 1주차', total_questions: 112 };

beforeEach(() => {
  liveDebounce = false;
  authUser = { id: 'me', email: 'me@araeducation.co.kr' };
  fetchPapers.mockReset();
  toastError.mockReset();
  creatorNames.mockReset();
  creatorNames.mockReturnValue(new Map([['teacher-b', '최지은']]));
});

function draw(selected = [] as { id: string; title: string; total_questions: number }[]) {
  const onApply = vi.fn();
  const onClose = vi.fn();
  render(<PaperExcludePickerDialog open selected={selected} onClose={onClose} onApply={onApply} />);
  return { onApply, onClose };
}

/** 탭에 따라 다른 목록을 내주는 가짜 조회 */
function byScope(mine: unknown[], others: unknown[]) {
  return async (scope: string) => (scope === 'mine' ? mine : others);
}

describe('PaperExcludePickerDialog', () => {
  it('첫 탭은 내가 만든 것 — 서버에 내 것만 묻는다', async () => {
    fetchPapers.mockResolvedValue([week1]);
    draw();
    await screen.findByRole('checkbox', { name: /음운 1주차/ });
    expect(fetchPapers).toHaveBeenCalledWith('mine', 'me', '');
    expect(screen.getByRole('tab', { name: '내가 만든 것' }).getAttribute('aria-selected')).toBe('true');
  });

  it('⚠️ 다른 선생님 탭은 서버에 따로 묻고 만든 선생님 이름을 단다 — 탭을 넘겨도 체크는 풀리지 않는다', async () => {
    fetchPapers.mockImplementation(byScope([week1], [theirs]));
    const { onApply } = draw();
    fireEvent.click(await screen.findByRole('checkbox', { name: /음운 1주차/ }));

    fireEvent.click(screen.getByRole('tab', { name: '다른 선생님이 만든 것' }));
    const box = await screen.findByRole('checkbox', { name: /최지은 품사 모음/ });
    expect(fetchPapers).toHaveBeenCalledWith('others', 'me', '');
    expect(screen.getByText(/최지은 선생님 · 40문항/)).toBeTruthy();
    fireEvent.click(box);

    fireEvent.click(screen.getByRole('button', { name: '2개 문제지의 문항 빼기' }));
    expect(onApply.mock.calls[0][0].map((p: { id: string }) => p.id)).toEqual(['p1', 't1']);
  });

  it('⚠️ 탭을 오갔다 돌아오면 다시 읽는 동안 앞서 읽은 목록을 고를 수 없다(그 사이 지워졌을 수 있다, 코덱스 1R)', async () => {
    let releaseMine: (rows: unknown[]) => void = () => {};
    let call = 0;
    fetchPapers.mockImplementation((scope: string) => {
      if (scope === 'others') return new Promise(() => {}); // 끝나지 않는 다른 탭 요청
      call += 1;
      return call === 1 ? Promise.resolve([week1]) : new Promise((r) => { releaseMine = r; });
    });
    draw();
    await screen.findByRole('checkbox', { name: /음운 1주차/ });
    fireEvent.click(screen.getByRole('tab', { name: '다른 선생님이 만든 것' }));
    fireEvent.click(screen.getByRole('tab', { name: '내가 만든 것' }));
    await waitFor(() => expect(call).toBe(2));
    expect(screen.queryByRole('checkbox', { name: /음운 1주차/ })).toBeNull();
    releaseMine([week2]);
    expect(await screen.findByRole('checkbox', { name: /음운 2주차/ })).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: /음운 1주차/ })).toBeNull();
  });

  it('⚠️ 찾는 말을 바꿨다 되돌려도 다시 읽는다 — 옛 결과를 그대로 내주지 않는다', async () => {
    fetchPapers.mockResolvedValue([week1]);
    draw();
    await screen.findByRole('checkbox', { name: /음운 1주차/ });
    const box = screen.getByRole('textbox', { name: '제목 · 선생님 이름으로 찾기' });
    fireEvent.change(box, { target: { value: '2' } });
    fireEvent.change(box, { target: { value: '' } });
    await waitFor(() => expect(fetchPapers).toHaveBeenCalledTimes(3));
    expect(fetchPapers).toHaveBeenLastCalledWith('mine', 'me', '');
  });

  it('⚠️ 친 글자가 가라앉기 전(디바운스 중)에는 앞 목록을 고를 수 없다 — 바꿨다 되돌려도(코덱스 2R)', async () => {
    liveDebounce = true;
    fetchPapers.mockResolvedValue([week1]);
    draw();
    await screen.findByRole('checkbox', { name: /음운 1주차/ });
    const box = screen.getByRole('textbox', { name: '제목 · 선생님 이름으로 찾기' });
    fireEvent.change(box, { target: { value: '2' } });
    fireEvent.change(box, { target: { value: '' } });
    expect(screen.queryByRole('checkbox', { name: /음운 1주차/ })).toBeNull();
    expect(await screen.findByRole('checkbox', { name: /음운 1주차/ })).toBeTruthy();
    expect(fetchPapers).toHaveBeenCalledTimes(2);
  });

  it('⚠️ 창을 연 채 계정이 바뀌면 앞 계정의 목록을 고를 수 없다(코덱스 4R)', async () => {
    fetchPapers.mockImplementation((_scope: string, user: string) => (user === 'me' ? Promise.resolve([week1]) : new Promise(() => {})));
    const { rerender } = render(<PaperExcludePickerDialog open selected={[]} onClose={() => {}} onApply={() => {}} />);
    await screen.findByRole('checkbox', { name: /음운 1주차/ });
    authUser = { id: 'someone-else', email: 'b@araeducation.co.kr' };
    rerender(<PaperExcludePickerDialog open selected={[]} onClose={() => {}} onApply={() => {}} />);
    await waitFor(() => expect(fetchPapers).toHaveBeenLastCalledWith('mine', 'someone-else', ''));
    expect(screen.queryByRole('checkbox', { name: /음운 1주차/ })).toBeNull();
  });

  it('⚠️ 계정이 바뀌면 앞 계정에서 한 체크도 버린다 — 빼기 단추가 앞 계정 문제지를 내보내지 않는다(정지 게이트)', async () => {
    fetchPapers.mockImplementation((_scope: string, user: string) => Promise.resolve(user === 'me' ? [week1] : [theirs]));
    const onApply = vi.fn();
    const { rerender } = render(<PaperExcludePickerDialog open selected={[]} onClose={() => {}} onApply={onApply} />);
    fireEvent.click(await screen.findByRole('checkbox', { name: /음운 1주차/ }));
    expect(screen.getByRole('button', { name: '1개 문제지의 문항 빼기' })).toBeTruthy();
    authUser = { id: 'someone-else', email: 'b@araeducation.co.kr' };
    rerender(<PaperExcludePickerDialog open selected={[]} onClose={() => {}} onApply={onApply} />);
    await screen.findByRole('checkbox', { name: /최지은 품사 모음/ });
    fireEvent.click(screen.getByRole('button', { name: '빼지 않기' }));
    expect(onApply).toHaveBeenCalledWith([]);
  });

  it('⚠️ 계정이 바뀌면 창을 연 계정의 빼기(selected)를 되살리지 않는다 — 빈 채로 시작한다(정지 게이트)', async () => {
    fetchPapers.mockImplementation((_scope: string, user: string) => Promise.resolve(user === 'me' ? [week1] : [theirs]));
    const onApply = vi.fn();
    const { rerender } = render(<PaperExcludePickerDialog open selected={[excluded1]} onClose={() => {}} onApply={onApply} />);
    expect((await screen.findByRole<HTMLInputElement>('checkbox', { name: /음운 1주차/ })).checked).toBe(true);
    authUser = { id: 'someone-else', email: 'b@araeducation.co.kr' };
    rerender(<PaperExcludePickerDialog open selected={[excluded1]} onClose={() => {}} onApply={onApply} />);
    await screen.findByRole('checkbox', { name: /최지은 품사 모음/ });
    fireEvent.click(screen.getByRole('button', { name: '빼지 않기' }));
    expect(onApply).toHaveBeenCalledWith([]);
  });

  it('창을 닫았다 다시 열면 그 계정의 빼기를 다시 씨앗으로 쓴다', async () => {
    fetchPapers.mockResolvedValue([week1]);
    authUser = { id: 'someone-else', email: 'b@araeducation.co.kr' };
    const props = { selected: [excluded1], onClose: () => {}, onApply: () => {} };
    const { rerender } = render(<PaperExcludePickerDialog open={false} {...props} />);
    rerender(<PaperExcludePickerDialog open {...props} />);
    expect((await screen.findByRole<HTMLInputElement>('checkbox', { name: /음운 1주차/ })).checked).toBe(true);
  });

  it('⚠️ 치는 중에 탭을 바꿔도 옛 찾는 말로 묻지 않는다 — 가라앉은 뒤 새 말로 한 번(코덱스 9R)', async () => {
    liveDebounce = true;
    fetchPapers.mockImplementation(byScope([week1], [theirs]));
    draw();
    await screen.findByRole('checkbox', { name: /음운 1주차/ });
    fireEvent.change(screen.getByRole('textbox', { name: '제목 · 선생님 이름으로 찾기' }), { target: { value: '최지은' } });
    fireEvent.click(screen.getByRole('tab', { name: '다른 선생님이 만든 것' }));
    await waitFor(() => expect(fetchPapers).toHaveBeenLastCalledWith('others', 'me', '최지은'));
    expect(fetchPapers.mock.calls).not.toContainEqual(['others', 'me', '']);
    expect(fetchPapers).toHaveBeenCalledTimes(2);
  });

  it('내 탭에는 선생님 이름을 달지 않는다', async () => {
    fetchPapers.mockResolvedValue([week1]);
    draw();
    await screen.findByRole('checkbox', { name: /음운 1주차/ });
    expect(screen.queryByText(/선생님 ·/)).toBeNull();
  });

  it('⚠️ 출처가 많아도 한 줄 — 첫 출처 외 N곳(예전엔 46곳을 이어 찍어 창이 옆으로 밀렸다)', async () => {
    const labels = Array.from({ length: 46 }, (_, i) => `학교${i} 2026 중2 1학기 중간`);
    fetchPapers.mockResolvedValue([paper('p9', '긴 문제지', 200, 'me', labels)]);
    draw();
    await screen.findByRole('checkbox', { name: /긴 문제지/ });
    expect(screen.getByText('학교0 2026 중2 1학기 중간 외 45곳')).toBeTruthy();
    expect(screen.queryByText(/학교45/)).toBeNull();
  });

  it('여럿을 체크해 한 번에 정한다', async () => {
    fetchPapers.mockResolvedValue([week1, week2]);
    const { onApply } = draw();
    fireEvent.click(await screen.findByRole('checkbox', { name: /음운 1주차/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /음운 2주차/ }));
    fireEvent.click(screen.getByRole('button', { name: '2개 문제지의 문항 빼기' }));
    expect(onApply).toHaveBeenCalledWith([excluded1, { id: 'p2', title: '음운 2주차', total_questions: 80 }]);
  });

  it('이미 빼고 있는 문제지는 체크된 채로 열리고, 풀어서 적용하면 빈 배열이다', async () => {
    fetchPapers.mockResolvedValue([week1]);
    const { onApply } = draw([excluded1]);
    const box = await screen.findByRole<HTMLInputElement>('checkbox', { name: /음운 1주차/ });
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    fireEvent.click(screen.getByRole('button', { name: '빼지 않기' }));
    expect(onApply).toHaveBeenCalledWith([]);
  });

  it('⚠️ 검색으로 목록이 바뀌어도 앞에서 체크한 문제지는 풀리지 않는다 — 찾는 말은 서버로 간다', async () => {
    fetchPapers.mockImplementation(async (_scope: string, _user: string, search: string) => (search ? [week2] : [week1]));
    const { onApply } = draw();
    fireEvent.click(await screen.findByRole('checkbox', { name: /음운 1주차/ }));
    fireEvent.change(screen.getByRole('textbox', { name: '제목 · 선생님 이름으로 찾기' }), { target: { value: ' 2주차 ' } });
    fireEvent.click(await screen.findByRole('checkbox', { name: /음운 2주차/ }));
    expect(fetchPapers).toHaveBeenLastCalledWith('mine', 'me', '2주차');
    fireEvent.click(screen.getByRole('button', { name: '2개 문제지의 문항 빼기' }));
    expect(onApply.mock.calls[0][0].map((p: { id: string }) => p.id)).toEqual(['p1', 'p2']);
  });

  it('⚠️ 상한에 닿으면 새 문제지는 못 고른다 — 고른 것은 풀 수 있다(주소가 프록시 상한을 넘으면 목록이 죽는다, 코덱스 2R)', async () => {
    const papers = Array.from({ length: PAPER_EXCLUDE_MAX + 1 }, (_, i) => paper(`p${i}`, `문제지 ${i}번`));
    const atLimit = papers.slice(0, PAPER_EXCLUDE_MAX).map(({ id, title, total_questions }) => ({ id, title, total_questions }));
    fetchPapers.mockResolvedValue(papers);
    const { onApply } = draw(atLimit);

    const extra = await screen.findByRole<HTMLInputElement>('checkbox', { name: new RegExp(`문제지 ${PAPER_EXCLUDE_MAX}번`) });
    expect(extra.disabled).toBe(true);
    expect(screen.getByText(`한 번에 ${PAPER_EXCLUDE_MAX}개까지 고를 수 있어요.`)).toBeTruthy();

    const first = screen.getByRole<HTMLInputElement>('checkbox', { name: /문제지 0번/ });
    expect(first.disabled).toBe(false);
    fireEvent.click(first);
    expect(extra.disabled).toBe(false);
    fireEvent.click(extra);
    fireEvent.click(screen.getByRole('button', { name: `${PAPER_EXCLUDE_MAX}개 문제지의 문항 빼기` }));
    expect(onApply.mock.calls[0][0]).toHaveLength(PAPER_EXCLUDE_MAX);
  });

  it("못 읽으면 '맞는 문제지가 없어요' 라고 하지 않는다", async () => {
    fetchPapers.mockRejectedValue(new Error('연결이 끊겼어요.'));
    draw();
    expect(await screen.findByText('문제지를 불러오지 못했어요.')).toBeTruthy();
    expect(screen.queryByText('맞는 문제지가 없어요.')).toBeNull();
    expect(toastError).toHaveBeenCalledWith('연결이 끊겼어요.');
  });

  it('목록이 상한에 닿으면 찾으라고 알린다', async () => {
    fetchPapers.mockResolvedValue([week1, week2]);
    draw();
    await waitFor(() => expect(screen.getByText(/최근 2개만 보여요/)).toBeTruthy());
  });

  it('취소는 적용하지 않는다', async () => {
    fetchPapers.mockResolvedValue([week1]);
    const { onApply, onClose } = draw();
    fireEvent.click(await screen.findByRole('checkbox', { name: /음운 1주차/ }));
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(onClose).toHaveBeenCalled();
    expect(onApply).not.toHaveBeenCalled();
  });

  it('⚠️ 가로로 넘치지 않게 — 창·목록은 가로 스크롤을 끄고 줄 글은 말줄임 없이 꺾는다', async () => {
    fetchPapers.mockResolvedValue([week1]);
    draw();
    const box = await screen.findByRole('checkbox', { name: /음운 1주차/ });
    const list = box.closest('ul');
    expect(list?.className).toContain('overflow-x-hidden');
    expect(screen.getByRole('dialog').className).toContain('overflow-x-hidden');
    const row = box.closest('label');
    expect(row && within(row).getByText('음운 1주차').className).toContain('[overflow-wrap:anywhere]');
    expect(row?.innerHTML).not.toContain('truncate');
    // 탭 줄도 좁은 창에서 줄을 바꾼다(코덱스 14R)
    expect(screen.getByRole('tablist').className).toContain('flex-wrap');
    expect(screen.getByRole('tab', { name: '다른 선생님이 만든 것' }).className).toContain('whitespace-normal');
    expect(screen.getByRole('button', { name: '취소' }).className).toContain('whitespace-normal');
  });
});

describe('PaperExcludePickerDialog — 고치기 화면', () => {
  it('지금 고치는 문제지 자신은 목록에서 숨긴다', async () => {
    fetchPapers.mockResolvedValue([week1, week2]);
    render(
      <PaperExcludePickerDialog open selected={[]} hidePaperId="p1" onClose={() => {}} onApply={() => {}} />,
    );
    await waitFor(() => expect(screen.getByText('음운 2주차')).toBeTruthy());
    expect(screen.queryByText('음운 1주차')).toBeNull();
  });
});
