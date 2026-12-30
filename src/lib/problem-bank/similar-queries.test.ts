import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

const { fetchSimilarMockProblems, fetchSimilarProblems, listSimilar, listSimilarMock } = await import('./similar-queries');
type Row = Parameters<typeof listSimilar>[0][number];

const row = (id: string, tier: number, type: Row['source']['source_type'], total: number, axis: Row['axis'] = 'work'): Row => ({
  problem_id: id, vault: type !== '내신기출' && type !== '모의고사', axis, tier: tier as Row['tier'], tier_total: total, kind: null, focus: [], number: 1,
  question_type: '객관식', page_no: 1, stem_html: '<p>물음</p>',
  source: { source_type: type, title: '', school_name: '', year: '2026', grade: '중2', exam_type: '', publisher: '' },
});

describe('비슷한 문제', () => {
  beforeEach(() => { rpc.mockReset(); });

  it('기준 문항이 보관함인지 함께 보낸다', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    expect(await fetchSimilarProblems('q1', true)).toEqual([]);
    expect(rpc).toHaveBeenCalledWith('similar_problems', { p_problem_id: 'q1', p_from_vault: true, p_limit: 20 });
  });

  it('오류는 던진다', async () => {
    rpc.mockResolvedValue({ data: null, error: new Error('막힘') });
    await expect(fetchSimilarProblems('q1', false)).rejects.toThrow('막힘');
  });

  it('전체 수는 자료 종류마다 한 번만 더한다', () => {
    const list = listSimilar([row('a', 1, '내신기출', 12), row('b', 1, '내신기출', 12), row('c', 1, '자습서', 3)]);
    expect([list.total, list.rows.map((r) => r.problem_id)]).toEqual([15, ['a', 'b', 'c']]);
  });

  it('⚠️ 꼴이 같은 줄만 남긴다 — 옛 함수가 주던 같은 유형 · 같은 작품 단은 버린다', () => {
    const list = listSimilar([row('a', 1, '내신기출', 2), row('d', 2, '내신기출', 9), row('e', 3, '모의고사', 40)]);
    expect([list.total, list.rows.map((r) => r.problem_id)]).toEqual([2, ['a']]);
    expect(listSimilar([row('e', 3, '모의고사', 40)])).toEqual({ total: 0, rows: [] });
  });

  it('모의고사 단은 다른 함수에 묻고, 못 읽으면 던진다', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    expect(await fetchSimilarMockProblems('q1')).toEqual([]);
    expect(rpc).toHaveBeenCalledWith('similar_mock_problems', { p_problem_id: 'q1', p_limit: 20 });
    rpc.mockResolvedValue({ data: null, error: new Error('막힘') });
    await expect(fetchSimilarMockProblems('q1')).rejects.toThrow('막힘');
  });

  it('모의고사 단의 전체 수와 이름은 첫 줄에서 읽는다', () => {
    const list = listSimilarMock([{ ...row('a', 2, '모의고사', 41, 'mock'), kind: '과학 · 추론·적용' }]);
    expect([list.total, list.label, list.rows.length]).toEqual([41, '과학 · 추론·적용', 1]);
    expect(listSimilarMock([])).toEqual({ total: 0, rows: [], label: '' });
  });
});
