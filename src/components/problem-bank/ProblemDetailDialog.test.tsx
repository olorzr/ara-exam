import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ArchiveRow } from '@/hooks/useProblemArchive';

const fetchProblemDetail = vi.fn();
vi.mock('@/lib/problem-bank/detail-queries', () => ({
  fetchProblemDetail: (...a: unknown[]) => fetchProblemDetail(...a),
}));
vi.mock('@/hooks/useSignedImageUrls', () => ({ useSignedImageUrls: () => ({ urls: new Map() }) }));
vi.mock('./ProblemDetailActions', () => ({
  default: ({ onAdd, shown, adding }: { onAdd?: (rows: unknown[]) => void; shown: unknown; adding?: boolean }) => (
    <div data-testid="actions">
      {onAdd ? <button type="button" disabled={adding} onClick={() => onAdd([shown])}>담기 있음</button> : '담기 없음'}
    </div>
  ),
}));

const auth = { user: { id: 'u1' } };
vi.mock('@/lib/auth-context', () => ({ useAuth: () => auth }));
vi.mock('./SimilarProblemsPanel', () => ({
  default: ({ problemId, onOpen }: { problemId: string; onOpen: (t: { id: string; vault: boolean }) => void }) => (
    <button type="button" onClick={() => onOpen({ id: 'q9', vault: false })}>{`${problemId} 비슷한 문제`}</button>
  ),
}));

const { default: ProblemDetailDialog } = await import('./ProblemDetailDialog');

const problem = {
  id: 'q1', number: 3, question_type: '객관식', work_titles: [], unit_path: [], area_path: [], stem_html: '<p>물음</p>',
  choices: [], answer: '', explanation_html: '', image_path: null, figure_paths: [], render_mode: 'text', passage_id: 'ps1',
};
const source = { id: 's1', source_type: '내신기출', school_name: '가중', year: '2026', grade: '중2', semester: '1학기', exam_type: '중간', title: '' };
const passageOf = (n: number) => ({
  id: 'ps1', html: '<p>지문</p>', label: '', image_path: null, figure_paths: [], render_mode: 'text',
  works: Array.from({ length: n }, (_, i) => ({ label: '', title: `작품${i}`, author: '' })),
});

beforeEach(() => {
  fetchProblemDetail.mockReset();
});

function draw(
  exclusions: object, onAdd: (rows: ArchiveRow[], stillOpen: () => boolean) => boolean | Promise<boolean> = vi.fn(() => true), onClose = vi.fn(),
) {
  render(<ProblemDetailDialog problemId="q1" onClose={onClose} onAdd={onAdd} exclusions={exclusions} />);
  return { onAdd, onClose };
}

describe('ProblemDetailDialog — 지금 빼기 조건에 걸린 문항은 담지 않는다(정지 게이트)', () => {
  it('⚠️ 복합 지문 빼기가 켜졌는데 지금 지문이 복합이면 담기 단추가 없고 까닭을 알린다', async () => {
    fetchProblemDetail.mockResolvedValue({ problem, source, passage: passageOf(2), siblings: [] });
    draw({ no_composite: true });
    expect(await screen.findByText('담기 없음')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('작품이 2편인 복합 지문');
  });

  it('연 문항 하나만 빼기 조건에 걸렸으면 알리되 담기 단추는 둔다 — 걸리는 형제를 담을 수 있게(코덱스 13R)', async () => {
    fetchProblemDetail.mockResolvedValue({ problem, source, passage: passageOf(1), siblings: [] });
    draw({ answered_only: true });
    expect(await screen.findByRole('button', { name: '담기 있음' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('빼기 조건에 걸려');
  });

  it('작품 한 편인 지문이고 형제에 있으면 그대로 담는다', async () => {
    fetchProblemDetail.mockResolvedValue({ problem, source, passage: passageOf(1), siblings: [problem] });
    draw({ no_composite: true });
    expect(await screen.findByText('담기 있음')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });
  it('⚠️ 담기는 부르는 쪽 함수를 기다린다 — 담겼을 때만 닫고, 안 담겼으면 열어 둔다(다시 확인은 usePaperDetailAdd)', async () => {
    fetchProblemDetail.mockResolvedValue({ problem, source, passage: passageOf(1), siblings: [problem] });
    const onAdd = vi.fn(async () => false);
    const { onClose } = draw({ no_composite: true }, onAdd);
    fireEvent.click(await screen.findByRole('button', { name: '담기 있음' }));
    await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('담겼으면 닫는다 — 창이 열려 있는 동안 stillOpen 은 true', async () => {
    fetchProblemDetail.mockResolvedValue({ problem, source, passage: passageOf(1), siblings: [problem] });
    let seen: (() => boolean) | null = null;
    const onAdd = vi.fn(async (_rows: unknown[], stillOpen: () => boolean) => { seen = stillOpen; return true; });
    const { onClose } = draw({ no_composite: true }, onAdd);
    fireEvent.click(await screen.findByRole('button', { name: '담기 있음' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(seen!()).toBe(true);
  });

  it('⚠️ 기다리는 사이 창을 닫으면 stillOpen 이 false 가 되고 닫기를 다시 부르지 않는다(정지 게이트)', async () => {
    fetchProblemDetail.mockResolvedValue({ problem, source, passage: passageOf(1), siblings: [problem] });
    let seen: (() => boolean) | null = null;
    let release: (v: boolean) => void = () => {};
    const onAdd = vi.fn((_rows: unknown[], stillOpen: () => boolean) => {
      seen = stillOpen;
      return new Promise<boolean>((r) => { release = r; });
    });
    const onClose = vi.fn();
    const onAddCancel = vi.fn();
    const { rerender } = render(<ProblemDetailDialog problemId="q1" onClose={onClose} onAdd={onAdd} onAddCancel={onAddCancel} exclusions={{}} />);
    fireEvent.click(await screen.findByRole('button', { name: '담기 있음' }));
    // 기다리는 동안 담기 단추가 잠긴다(코덱스 16R)
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: '담기 있음' }).disabled).toBe(true));
    rerender(<ProblemDetailDialog problemId={null} onClose={onClose} onAdd={onAdd} onAddCancel={onAddCancel} exclusions={{}} />);
    expect(seen!()).toBe(false);
    // 기다리는 중에 닫았으니 부르는 쪽 잠금을 곧바로 풀게 알린다(코덱스 12R)
    expect(onAddCancel).toHaveBeenCalledTimes(1);
    release(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('⚠️ 연 문항이 걸렸고 걸리는 형제가 하나뿐이어도 그 형제로 옮겨 갈 칩이 있다(정지 게이트)', async () => {
    const other = { ...problem, id: 'q2', number: 4 };
    fetchProblemDetail.mockResolvedValue({ problem, source, passage: passageOf(1), siblings: [other] });
    draw({ answered_only: true });
    fireEvent.click(await screen.findByRole('button', { name: '4번 문항' }));
    expect(await screen.findByRole('heading', { name: '4번 문항' })).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    // 옮겨 간 뒤에도 칩 줄이 남는다 — 누른 칩에 초점이 남게(코덱스 15R)
    expect(screen.getByRole('button', { name: '4번 문항' })).toBeTruthy();
  });

  it("⚠️ '지문 없는 문항만' 인데 지금 지문에 딸려 있으면 담기 단추가 없고 까닭을 알린다(코덱스 18R)", async () => {
    fetchProblemDetail.mockResolvedValue({ problem, source, passage: passageOf(1), siblings: [] });
    draw({ no_passage: true });
    expect(await screen.findByText('담기 없음')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain("'지문 없는 문항만' 에 걸려");
  });

  it('비슷한 문제를 누르면 그 문항으로 넘어가고, 앞에 보던 문항으로 되돌아온다(sql/148)', async () => {
    fetchProblemDetail.mockImplementation(async (id: string) => ({
      problem: { ...problem, id, number: id === 'q9' ? 9 : 3, passage_id: null }, source, passage: null, siblings: [{ ...problem, id, number: id === 'q9' ? 9 : 3 }],
    }));
    draw({});
    expect(await screen.findByRole('heading', { name: '3번 문항' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /앞에 보던 문항으로/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'q1 비슷한 문제' }));
    expect(await screen.findByRole('heading', { name: '9번 문항' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /앞에 보던 문항으로/ }));
    expect(await screen.findByRole('heading', { name: '3번 문항' })).toBeTruthy();
  });

  it('⚠️ 계정이 바뀌면 옮겨 다닌 길을 버리고 처음부터 다시 읽는다', async () => {
    fetchProblemDetail.mockImplementation(async (id: string) => ({
      problem: { ...problem, id, number: id === 'q9' ? 9 : 3 }, source, passage: null, siblings: [],
    }));
    const { rerender } = render(<ProblemDetailDialog problemId="q1" onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'q1 비슷한 문제' }));
    expect(await screen.findByRole('heading', { name: '9번 문항' })).toBeTruthy();
    auth.user = { id: 'u2' };
    rerender(<ProblemDetailDialog problemId="q1" onClose={vi.fn()} />);
    expect(await screen.findByRole('heading', { name: '3번 문항' })).toBeTruthy();
    auth.user = { id: 'u1' };
  });
});
