import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const fetchSimilarProblems = vi.fn();
const fetchSimilarMockProblems = vi.fn();
vi.mock('@/lib/problem-bank/similar-queries', async (load) => ({
  ...(await load<typeof import('@/lib/problem-bank/similar-queries')>()),
  fetchSimilarProblems: (...a: unknown[]) => fetchSimilarProblems(...a),
  fetchSimilarMockProblems: (...a: unknown[]) => fetchSimilarMockProblems(...a),
}));

const { default: SimilarProblemsPanel } = await import('./SimilarProblemsPanel');

const row = (n: number, over: object = {}) => ({
  problem_id: `p${n}`, vault: false, axis: 'work', tier: 1, tier_total: 7, kind: '표현상 특징', focus: ['점순이의 감자'], number: n,
  question_type: '객관식', page_no: 1, stem_html: `<p>물음 ${n}</p>`,
  source: { source_type: '내신기출', title: '', school_name: '가중', year: '2026', grade: '중2', semester: '1학기', exam_type: '중간', publisher: '' },
  ...over,
});

beforeEach(() => { fetchSimilarProblems.mockReset(); fetchSimilarMockProblems.mockReset().mockResolvedValue([]); });

describe('SimilarProblemsPanel', () => {
  it('앞의 다섯 줄만 보이고 펼치면 나머지가 나온다', async () => {
    fetchSimilarProblems.mockResolvedValue([1, 2, 3, 4, 5, 6, 7].map((n) => row(n)));
    render(<SimilarProblemsPanel problemId="q" onOpen={vi.fn()} />);
    expect(await screen.findByText('물음 5')).toBeTruthy();
    expect(screen.queryByText('물음 6')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '2개 더 보기' }));
    expect(screen.getByText('물음 7')).toBeTruthy();
    expect(screen.getByText('7문항')).toBeTruthy();
  });

  it('⚠️ 꼴이 같지 않은 줄(옛 2 · 3단)만 오면 아무것도 그리지 않는다', async () => {
    fetchSimilarProblems.mockResolvedValue([row(1, { tier: 2 }), row(2, { tier: 3 })]);
    const { container } = render(<SimilarProblemsPanel problemId="q" onOpen={vi.fn()} />);
    await vi.waitFor(() => expect(fetchSimilarProblems).toHaveBeenCalled());
    await vi.waitFor(() => expect(container.textContent).toBe(''));
  });

  it('줄을 누르면 보관함 문항인지까지 함께 넘긴다', async () => {
    const onOpen = vi.fn();
    fetchSimilarProblems.mockResolvedValue([row(1, { vault: true, source: { ...row(1).source, source_type: '자습서', title: '자습서 1-1' } })]);
    render(<SimilarProblemsPanel problemId="q" onOpen={onOpen} />);
    fireEvent.click(await screen.findByText('물음 1'));
    expect(onOpen).toHaveBeenCalledWith({ id: 'p1', vault: true });
    expect(screen.getByText('자습서 1-1 1번')).toBeTruthy();
  });

  it('꼴 이름은 작품 이름을 떼고 보인다 — 문법 현상은 그대로', async () => {
    fetchSimilarProblems.mockResolvedValue([row(1, { focus: ['동백꽃 > 사건 순서대로 배열'] }), row(2, { focus: ['구개음화'] })]);
    render(<SimilarProblemsPanel problemId="q" onOpen={vi.fn()} />);
    expect(await screen.findByText('· 사건 순서대로 배열')).toBeTruthy();
    expect(screen.getByText('· 구개음화')).toBeTruthy();
    expect(screen.queryByText(/동백꽃 >/)).toBeNull();
  });

  it('이어진 문항이 없으면 아무것도 그리지 않는다', async () => {
    fetchSimilarProblems.mockResolvedValue([]);
    const { container } = render(<SimilarProblemsPanel problemId="q" onOpen={vi.fn()} />);
    await vi.waitFor(() => expect(container.textContent).toBe(''));
  });

  it('못 읽으면 알린다 — 상세 창은 그대로 산다', async () => {
    fetchSimilarProblems.mockRejectedValue(new Error('막힘'));
    render(<SimilarProblemsPanel problemId="q" onOpen={vi.fn()} />);
    expect(await screen.findByText('비슷한 문제를 불러오지 못했어요.')).toBeTruthy();
  });

  it('모의고사 문항은 같은 유형 모의고사 단이 따로 붙고, 유형 이름은 제목 아래에 한 번만 쓴다', async () => {
    const source = { ...row(1).source, source_type: '모의고사', title: '2026학년도 3월 고1 전국연합학력평가', school_name: '' };
    fetchSimilarProblems.mockResolvedValue([]);
    fetchSimilarMockProblems.mockResolvedValue([1, 2].map((n) => row(n, { axis: 'mock', tier: 2, tier_total: 41, kind: '과학 · 추론·적용', focus: [], source })));
    render(<SimilarProblemsPanel problemId="q" onOpen={vi.fn()} />);
    expect(await screen.findByRole('region', { name: '같은 유형 모의고사' })).toBeTruthy();
    expect(screen.getByText('41문항')).toBeTruthy();
    expect(screen.getAllByText(/과학 · 추론·적용/)).toHaveLength(1);
    expect(screen.queryByRole('region', { name: '비슷한 문제' })).toBeNull();
  });

  it('보관함 문항에서는 모의고사 단을 묻지 않는다', async () => {
    fetchSimilarProblems.mockResolvedValue([row(1)]);
    render(<SimilarProblemsPanel problemId="q" vault onOpen={vi.fn()} />);
    await screen.findByText('물음 1');
    expect(fetchSimilarMockProblems).not.toHaveBeenCalled();
  });

  it('⚠️ 한쪽을 못 읽어도 다른 쪽은 보인다', async () => {
    fetchSimilarProblems.mockResolvedValue([row(1)]);
    fetchSimilarMockProblems.mockRejectedValue(new Error('막힘'));
    const { unmount } = render(<SimilarProblemsPanel problemId="q" onOpen={vi.fn()} />);
    expect(await screen.findByText('물음 1')).toBeTruthy();
    expect(screen.getByText('같은 유형 모의고사를 불러오지 못했어요.')).toBeTruthy();
    unmount();
    fetchSimilarProblems.mockRejectedValue(new Error('막힘'));
    fetchSimilarMockProblems.mockResolvedValue([row(2, { axis: 'mock', tier: 2 })]);
    render(<SimilarProblemsPanel problemId="q" onOpen={vi.fn()} />);
    expect(await screen.findByText('물음 2')).toBeTruthy();
    expect(screen.getByText('비슷한 문제를 불러오지 못했어요.')).toBeTruthy();
  });
});
