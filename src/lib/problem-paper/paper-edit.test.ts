import { beforeEach, describe, expect, it, vi } from 'vitest';

/** 부른 차례를 적는다 — 문제지 행을 **먼저** 다 읽고 나서 항목을 읽어야 한다(낙관적 잠금의 일부) */
const calls: string[] = [];
let resolvePaper: ((value: unknown) => void) | null = null;
let itemResult: { data: unknown; error: unknown } = { data: [], error: null };
const rpc = vi.fn();

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    from: (table: string) => {
      calls.push(`from:${table}`);
      const chain = {
        select: () => chain,
        eq: () => chain,
        order: () => chain,
        limit: () => { calls.push('items:read'); return Promise.resolve(itemResult); },
        maybeSingle: () => new Promise((resolve) => { resolvePaper = resolve; }),
      };
      return chain;
    },
  },
}));

const {
  fetchPaperForEdit, fetchPaperEditStates, parsePaperEditStates, paperEditError, paperEditHref, updatePaper,
  PaperEditBlockedError, PaperEditConflictError, PaperMissingError, PAPER_EDIT_STATES_MAX,
} = await import('./paper-edit');

const paperRow = {
  id: 'p1', title: '문제지', settings: { columns: 1 }, total_questions: 1, user_id: 'u1',
  created_at: '2026-11-12T00:00:00Z', updated_at: '2026-11-12T03:04:05.123456+00:00',
};

beforeEach(() => {
  calls.length = 0;
  resolvePaper = null;
  itemResult = { data: [{ id: 'i1', order_index: 0, problem_id: 'q1', snapshot: { stem_html: '' } }], error: null };
  rpc.mockReset();
});

describe('fetchPaperForEdit', () => {
  it('문제지 행을 다 읽은 **뒤에** 항목을 읽고, updated_at 은 글자 그대로 둔다', async () => {
    const pending = fetchPaperForEdit('p1');
    await Promise.resolve();
    expect(calls).toEqual(['from:problem_papers']);
    resolvePaper?.({ data: paperRow, error: null });
    const data = await pending;
    expect(calls).toEqual(['from:problem_papers', 'from:problem_paper_items', 'items:read']);
    expect(data?.paper.updated_at).toBe('2026-11-12T03:04:05.123456+00:00');
    expect(data?.paper.settings.columns).toBe(1);
    expect(data?.items).toEqual([{ id: 'i1', orderIndex: 0, problemId: 'q1', snapshot: { stem_html: '' } }]);
  });

  it('문제지가 없으면 null, 문항 수가 안 맞으면(읽는 사이 바뀜) 다시 읽게 한다', async () => {
    const missing = fetchPaperForEdit('p1');
    await Promise.resolve();
    resolvePaper?.({ data: null, error: null });
    expect(await missing).toBeNull();

    itemResult = { data: [], error: null };
    const off = fetchPaperForEdit('p1');
    await Promise.resolve();
    resolvePaper?.({ data: paperRow, error: null });
    await expect(off).rejects.toThrow(/바뀌었어요/);
  });
});

describe('parsePaperEditStates · fetchPaperEditStates', () => {
  it('까닭·반영 대기를 읽고, 모르는 까닭(옛 in_book 포함)은 고칠 수 없음으로 친다 — in_book · workbook 칸은 안 읽는다', () => {
    const states = parsePaperEditStates({
      a: { reason: null, in_book: true, pending: false, workbook: true },
      b: { reason: 'graded', in_book: false, pending: true, frozen: true, card_unverified: true },
      c: { reason: 'weird' },
      d: 'nope',
      e: { reason: 'in_book', in_book: true, pending: false, workbook: false },
    });
    expect(states.get('a')).toEqual({ reason: null, pending: false, frozen: false, cardUnverified: false });
    expect(states.get('b')).toEqual({ reason: 'graded', pending: true, frozen: true, cardUnverified: true });
    expect(states.get('c')?.reason).toBe('grade_check_failed');
    expect(states.get('e')?.reason).toBe('grade_check_failed');
    expect(states.has('d')).toBe(false);
    expect(parsePaperEditStates(null).size).toBe(0);
  });

  it('카드 PDF 주소와 판은 키가 있을 때만 싣고, https 주소만 받는다(코덱스 63R)', () => {
    const states = parsePaperEditStates({
      a: { reason: null, card_file_url: 'https://x.supabase.co/o/c30.pdf', revision: '2026-12-06 02:30:00.123456+00' },
      b: { reason: null, card_file_url: 'http://x.co/c.pdf', revision: 5 },
      c: { reason: null, card_file_url: null, revision: null },
      d: { reason: null },
    });
    expect(states.get('a')).toMatchObject({ cardFileUrl: 'https://x.supabase.co/o/c30.pdf', cardRevision: '2026-12-06 02:30:00.123456+00' });
    expect(states.get('b')).toMatchObject({ cardFileUrl: null, cardRevision: null });
    expect(states.get('c')).toMatchObject({ cardFileUrl: null, cardRevision: null });
    expect(states.get('d')).not.toHaveProperty('cardFileUrl');   // 옛 RPC — 카드 읽기의 주소로 연다
    expect(states.get('d')).not.toHaveProperty('cardRevision');
  });

  it('문제지 판(paper_revision)은 반영 대기와 상관없이 키가 있을 때만 싣는다(코덱스 78R)', () => {
    const states = parsePaperEditStates({
      a: { reason: null, pending: true, revision: null, paper_revision: '2026-12-06 02:31:00.5+00' },
      b: { reason: null, paper_revision: 7 },
      c: { reason: null },
    });
    expect(states.get('a')).toMatchObject({ pending: true, cardRevision: null, paperRevision: '2026-12-06 02:31:00.5+00' });
    expect(states.get('b')).toMatchObject({ paperRevision: null });
    expect(states.get('c')).not.toHaveProperty('paperRevision');   // 옛 RPC
  });

  it(`${PAPER_EDIT_STATES_MAX}개씩 나눠 묻는다`, async () => {
    rpc.mockResolvedValue({ data: {}, error: null });
    const ids = Array.from({ length: PAPER_EDIT_STATES_MAX + 1 }, (_, i) => `p${i}`);
    await fetchPaperEditStates(ids);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls[0][0]).toBe('problem_paper_edit_states');
    expect((rpc.mock.calls[1][1] as { p_paper_ids: string[] }).p_paper_ids).toEqual([`p${PAPER_EDIT_STATES_MAX}`]);
  });

  it('겉모양이 어긋난 응답은 빈 지도(= 지워짐)가 아니라 실패다(코덱스 82R)', async () => {
    for (const data of [null, [], 'x', { p1: null }, { p1: [] }]) {
      rpc.mockResolvedValueOnce({ data, error: null });
      await expect(fetchPaperEditStates(['p1'])).rejects.toThrow('문제지 상태 응답을 읽지 못했어요');
    }
    rpc.mockResolvedValueOnce({ data: {}, error: null });
    expect((await fetchPaperEditStates(['p1'])).has('p1')).toBe(false);   // 올바른 빈 답은 그대로 '없음'
  });

  it('물어보지 않은 키 · 칸 형식이 어긋난 줄도 실패다 — 옛 RPC 의 칸만 있는 줄은 받는다(코덱스 83R)', async () => {
    const row = { reason: null, in_book: false, pending: true, workbook: false };
    const bare = { reason: null, pending: true };   // in_book · workbook 없이 와도 된다(sql/142 뒤 언젠가 빼도)
    const bad: unknown[] = [
      { data: { p1: row } },                       // 한 겹 싼 응답 — p1 이 '지워짐' 으로 읽혔다
      { p1: { ...row, pending: 'true' } },        // 글자 'true' 가 반영 대기 없음으로 읽혔다
      { p1: row, p2: row },                        // 물어보지 않은 문제지
      { p1: { reason: null } },                    // 늘 오는 칸이 빠짐
      { p1: { ...row, reason: 3 } },
      { p1: { ...row, frozen: 'no' } },            // 새 칸이 있으면 형식도 맞아야 한다
      { p1: { ...row, paper_revision: 7 } },
      { p1: { ...row, in_book: 'false' } },        // 남은 옛 칸도 있으면 불리언이어야 한다
      { p1: { ...row, workbook: null } },
      { p1: { in_book: false, workbook: false, reason: null } },   // pending 은 늘 와야 한다
    ];
    for (const data of bad) {
      rpc.mockResolvedValueOnce({ data, error: null });
      await expect(fetchPaperEditStates(['p1'])).rejects.toThrow('문제지 상태 응답을 읽지 못했어요');
    }
    rpc.mockResolvedValueOnce({ data: { p1: row }, error: null });
    expect((await fetchPaperEditStates(['p1'])).get('p1')).toMatchObject({ pending: true, frozen: false });
    rpc.mockResolvedValueOnce({ data: { p1: bare }, error: null });
    expect((await fetchPaperEditStates(['p1'])).get('p1')).toEqual({ reason: null, pending: true, frozen: false, cardUnverified: false });
    rpc.mockResolvedValueOnce({
      data: { p1: { ...row, frozen: true, card_unverified: false, card_file_url: null, revision: null, paper_revision: '2026-12-06 02:31:00+00' } },
      error: null,
    });
    expect((await fetchPaperEditStates(['p1'])).get('p1')).toMatchObject({ frozen: true, paperRevision: '2026-12-06 02:31:00+00' });
  });

  it('대문자 id 로 물어도 소문자 키의 답을 받아 물어본 글자로 돌려준다(코덱스 84R)', async () => {
    const upper = 'A1B2C3D4-0000-4000-8000-00000000000F';
    rpc.mockResolvedValueOnce({ data: { [upper.toLowerCase()]: { reason: null, in_book: false, pending: false, workbook: false } }, error: null });
    const states = await fetchPaperEditStates([upper]);
    expect(states.get(upper)).toMatchObject({ pending: false });
  });
});

describe('paperEditError · updatePaper', () => {
  it('HINT 토큰으로 가른다', () => {
    expect(paperEditError({ hint: 'conflict' })).toBeInstanceOf(PaperEditConflictError);
    expect(paperEditError({ hint: 'missing' })).toBeInstanceOf(PaperMissingError);
    const blocked = paperEditError({ hint: 'not_owner' });
    expect(blocked).toBeInstanceOf(PaperEditBlockedError);
    expect((blocked as InstanceType<typeof PaperEditBlockedError>).reason).toBe('not_owner');
    // 책 만들기를 걷은 뒤 'in_book' 은 막힘 토큰이 아니다 — 서버 글을 그대로 보인다
    const oldBook = paperEditError({ hint: 'in_book', message: '책에 담긴 문제지라 원장님만 고칠 수 있어요' });
    expect(oldBook).not.toBeInstanceOf(PaperEditBlockedError);
    expect(oldBook.message).toMatch(/책에 담긴/);
    expect(paperEditError({ message: '같은 지문의 문항이 떨어져 있습니다', hint: null }).message).toMatch(/떨어져/);
  });

  it('버전 글자·항목·설정 두 칸만 보내고 결과를 읽는다', async () => {
    rpc.mockResolvedValue({ data: { updated_at: 'v2', total_questions: 2, passage_changed: [2] }, error: null });
    const result = await updatePaper({
      paperId: 'p1', expectUpdatedAt: paperRow.updated_at, title: ' 새 제목 ',
      entries: [{ item: 'i1' }, { problem: 'q2' }], settings: { columns: 2, showSource: false },
    });
    expect(rpc).toHaveBeenCalledWith('update_problem_paper', {
      p_paper_id: 'p1', p_expect_updated_at: paperRow.updated_at, p_title: '새 제목',
      p_entries: [{ item: 'i1' }, { problem: 'q2' }], p_settings: { columns: 2, showSource: false },
    });
    expect(result).toEqual({ updatedAt: 'v2', totalQuestions: 2, passageChanged: [2] });
  });

  it('OMR 카드는 실을 때만 보낸다(sql/122 — 없으면 서버가 저장값을 지킨다)', async () => {
    rpc.mockResolvedValue({ data: { updated_at: 'v2', total_questions: 1, passage_changed: [] }, error: null });
    const card = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: '객관식 30', perSheet: 30 };
    await updatePaper({
      paperId: 'p1', expectUpdatedAt: 'v1', title: 't', entries: [{ item: 'i1' }],
      settings: { columns: 2, showSource: true, omrCard: card },
    });
    expect(rpc).toHaveBeenLastCalledWith('update_problem_paper', expect.objectContaining({
      p_settings: { columns: 2, showSource: true, omrCard: card },
    }));
  });

  it('거절이면 갈래 오류를 던진다', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'x', hint: 'conflict', code: 'P0001' } });
    await expect(updatePaper({
      paperId: 'p1', expectUpdatedAt: 'v1', title: 't', entries: [{ item: 'i1' }], settings: { columns: 2, showSource: true },
    })).rejects.toBeInstanceOf(PaperEditConflictError);
  });
});

describe('paperEditHref', () => {
  it('늘 문제 은행 쪽 고치기 화면이다(책 쪽 화면은 걷었다)', () => {
    expect(paperEditHref('p1')).toBe('/problems/papers/p1/edit');
  });
});

