import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

const { fetchSimilarProblems, groupSimilar } = await import('./similar-queries');
type Row = Parameters<typeof groupSimilar>[0][number];

const row = (id: string, tier: Row['tier'], type: Row['source']['source_type'], total: number, axis: Row['axis'] = 'work'): Row => ({
  problem_id: id, vault: type !== '내신기출' && type !== '모의고사', axis, tier, tier_total: total, kind: null, focus: [], number: 1,
  question_type: '객관식', page_no: 1, stem_html: '<p>물음</p>',
  source: { source_type: type, title: '', school_name: '', year: '2026', grade: '중2', exam_type: '', publisher: '' },
});

describe('비슷한 문제', () => {
  beforeEach(() => { rpc.mockReset(); });

  it('기준 문항이 보관함인지 함께 보낸다', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    expect(await fetchSimilarProblems('q1', true)).toEqual([]);
    expect(rpc).toHaveBeenCalledWith('similar_problems', { p_problem_id: 'q1', p_from_vault: true });
  });

  it('오류는 던진다', async () => {
    rpc.mockResolvedValue({ data: null, error: new Error('막힘') });
    await expect(fetchSimilarProblems('q1', false)).rejects.toThrow('막힘');
  });

  it('전체 수는 자료 종류마다 한 번만 더하고, 빈 단은 뺀다', () => {
    const groups = groupSimilar([
      row('a', 1, '내신기출', 12), row('b', 1, '내신기출', 12), row('c', 1, '자습서', 3), row('d', 3, '모의고사', 40),
    ]);
    expect(groups.map((g) => [g.tier, g.total, g.rows.length])).toEqual([[1, 15, 3], [3, 40, 1]]);
  });

  it('문법은 이름이 다르다 — 2단이 같은 현상이다', () => {
    expect(groupSimilar([row('a', 2, '내신기출', 1, 'grammar')])[0].title).toBe('같은 문법 현상');
    expect(groupSimilar([row('a', 2, '내신기출', 1)])[0].title).toBe('같은 유형');
  });
});
