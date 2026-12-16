import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

let load: unknown = { status: 'loading' };
const reload = vi.fn();
const workspace = vi.fn();
vi.mock('@/hooks/usePaperEditLoad', () => ({ usePaperEditLoad: () => ({ load, version: 'p1:0', reload }) }));
vi.mock('@/components/problem-paper/PaperEditWorkspace', () => ({
  default: (props: Record<string, unknown>) => { workspace(props); return <div>작업 칸</div>; },
}));

const isMiniMock = vi.fn();
vi.mock('@/lib/mini-mock/paper-identity', () => ({ fetchIsMiniMockPaper: () => isMiniMock() }));

const { default: PaperEditScreen } = await import('./PaperEditScreen');
const data = { paper: { id: 'p1', title: '문제지' }, items: [] };

beforeEach(() => { workspace.mockReset(); isMiniMock.mockReset().mockResolvedValue(false); });

describe('PaperEditScreen', () => {
  it('막힌 문제지는 작업 칸을 그리지 않고 까닭만 보인다', () => {
    load = { status: 'ready', data, state: { reason: 'not_owner', pending: false } };
    render(<PaperEditScreen paperId="p1" />);
    expect(screen.getByRole('alert').textContent).toMatch(/만든 선생님과 원장님만 고칠 수 있어요/);
    expect(workspace).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: '문제지로 돌아가기' }).getAttribute('href')).toBe('/problems/papers/p1');
  });

  it('고칠 수 있으면 작업 칸 — 저장 뒤 갈 곳은 그 문제지 보기 화면', () => {
    load = { status: 'ready', data, state: { reason: null, pending: false } };
    render(<PaperEditScreen paperId="p1" />);
    expect(workspace.mock.calls[0][0]).toMatchObject({ doneHref: '/problems/papers/p1', data });
    expect(workspace.mock.calls[0][0]).not.toHaveProperty('withWorkbook');
  });

  it('미니 모의고사 문제지면 문항은 못 바꾼다고 먼저 알린다 — 묻는 중·못 물은 때도(코덱스 r154·r155)', async () => {
    load = { status: 'loading' };
    isMiniMock.mockResolvedValue(true);
    const { rerender, unmount } = render(<PaperEditScreen paperId="p1" />);
    expect(isMiniMock).toHaveBeenCalledTimes(1); // 문제지를 읽는 동안 함께 묻는다
    load = { status: 'ready', data, state: { reason: null, pending: false } };
    rerender(<PaperEditScreen paperId="p1" />);
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/확정한 미니 모의고사 문제지예요/));
    expect(workspace.mock.lastCall?.[0]).toMatchObject({ identity: 'miniMock' });
    unmount();
    isMiniMock.mockResolvedValue(null);
    const second = render(<PaperEditScreen paperId="p1" />);
    expect(screen.getByRole('status').textContent).toMatch(/확인하는 중/);
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/확인하지 못했어요/));
    second.unmount();
    isMiniMock.mockResolvedValue(false);
    render(<PaperEditScreen paperId="p1" />);
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  });

  it('없거나 못 읽었으면 안내(못 읽었으면 다시 불러오기)', () => {
    load = { status: 'missing' };
    const { unmount } = render(<PaperEditScreen paperId="p1" />);
    expect(screen.getByText(/찾지 못했어요/)).toBeTruthy();
    unmount();
    load = { status: 'error', message: '끊김' };
    render(<PaperEditScreen paperId="p1" />);
    expect(screen.getByText('끊김')).toBeTruthy();
    expect(screen.getByRole('button', { name: '다시 불러오기' })).toBeTruthy();
  });
});
