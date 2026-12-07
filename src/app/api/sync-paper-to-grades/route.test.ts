// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 고친 OMR 문제지의 '정답표 반영 대기' 표시(sql/103)는 성적 시스템이 **새 정답표를 받았을 때만** 지운다.
 * 얼었거나(채점 시작) 등록이 실패하면 남아야 보기 화면이 계속 경고한다.
 */

const PAPER_ID = '11111111-1111-4111-8111-111111111111';
const paper = {
  id: PAPER_ID, title: '문제지', settings: { omr: true }, total_questions: 1,
  created_at: '2026-11-12T00:00:00Z', updated_at: '2026-11-12T03:04:05.123456+00:00', user_id: 'u1',
};
const deletes: { eq: [string, unknown][]; lte: [string, unknown][] }[] = [];
/** 문제지 행을 읽을 때마다 돌려줄 값 — 첫 번째는 처음 읽기, 두 번째는 항목을 읽은 뒤 판 재확인 */
let paperReads: unknown[] = [];

vi.mock('@/lib/require-session', () => ({ requireSession: async () => ({ ok: true }) }));
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    auth: { admin: { getUserById: async () => ({ data: { user: { email: 't@araeducation.co.kr' } } }) } },
    from: (table: string) => {
      if (table === 'problem_paper_sync_pending') {
        const record = { eq: [] as [string, unknown][], lte: [] as [string, unknown][] };
        deletes.push(record);
        const chain = {
          delete: () => chain,
          eq: (c: string, v: unknown) => { record.eq.push([c, v]); return chain; },
          lte: (c: string, v: unknown) => { record.lte.push([c, v]); return Promise.resolve({ error: null }); },
        };
        return chain;
      }
      const chain = {
        select: () => chain,
        eq: () => chain,
        order: () => chain,
        maybeSingle: async () => ({ data: paperReads.length > 0 ? paperReads.shift() : paper }),
        limit: async () => ({
          data: [{ order_index: 0, snapshot: { question_type: '객관식', answer: '2', choices: ['a', 'b', 'c', 'd', 'e'], source: { grade: '중2' } } }],
          error: null,
        }),
      };
      return chain;
    },
  },
}));

/** 양식 대조 결과 — 기본은 맞음 */
let cardCheck: { status: 'ok' } | { status: 'changed'; current: number } | { status: 'unusable' } = { status: 'ok' };
vi.mock('@/lib/problem-paper/omr-card-server', () => ({ checkOmrCardCapacity: async () => cardCheck }));

const { POST } = await import('./route');

function call(extra: Record<string, string> = {}) {
  return POST(new Request('http://x/api/sync-paper-to-grades', {
    method: 'POST', body: JSON.stringify({ paperId: PAPER_ID, ...extra }),
  }) as unknown as Parameters<typeof POST>[0]);
}

beforeEach(() => {
  deletes.length = 0;
  paperReads = [];
  cardCheck = { status: 'ok' };
  vi.stubEnv('ARA_SYSTEM_INTAKE_URL', 'http://intake');
  vi.stubEnv('ARA_SYSTEM_INTAKE_SECRET', 's');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('POST /api/sync-paper-to-grades — 반영 대기 표시', () => {
  it('새 정답표가 들어가면 **읽은 판 이전**의 표시만 지운다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ created: false, answerKeyFrozen: false }))));
    const res = await call();
    expect((await res.json()).ok).toBe(true);
    expect(deletes).toEqual([{ eq: [['paper_id', PAPER_ID]], lte: [['edited_at', paper.updated_at]] }]);
  });

  it('정답표가 얼었으면 지우지 않는다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ answerKeyFrozen: true }))));
    await call();
    expect(deletes).toEqual([]);
  });

  it('등록이 거절되면 지우지 않는다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"code":"x"}', { status: 409 })));
    const res = await call();
    expect((await res.json()).ok).toBe(false);
    expect(deletes).toEqual([]);
  });
});

describe('POST /api/sync-paper-to-grades — 문제지 판', () => {
  it('정답표와 함께 문제지 판(updated_at)을 글자 그대로 싣는다', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ created: false })));
    vi.stubGlobal('fetch', fetchMock);
    await call();
    const sent = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    expect(sent.sourceRevision).toBe(paper.updated_at);
  });

  it('항목을 읽는 사이 문제지가 고쳐졌으면 보내지 않는다(판과 정답표가 어긋난다)', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    paperReads = [paper, { ...paper, updated_at: '2026-11-12T04:00:00+00:00' }];
    const res = await call();
    expect(res.status).toBe(409);
    expect((await res.json()).reason).toBe('paper_changed');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('더 새 판이 이미 들어가 있으면(stale) 반영 대기 표시를 지우지 않는다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ stale: true }))));
    await call();
    expect(deletes).toEqual([]);
  });

  it('보낸 화면의 판이 지금 판이 아니면 등록하지 않는다(옛 화면이 화면에 없는 정답표를 올리지 않게)', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ created: false })));
    vi.stubGlobal('fetch', fetchMock);
    const res = await call({ revision: '2026-11-12T00:00:00+00:00' });
    expect(res.status).toBe(409);
    expect((await res.json()).reason).toBe('paper_changed');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('같은 판이면(표기가 달라도 같은 시각) 보낸다', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ created: false })));
    vi.stubGlobal('fetch', fetchMock);
    await call({ revision: '2026-11-12T12:04:05.123456+09:00' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('같은 밀리초 안의 다른 판도 가른다(마이크로초까지 견준다)', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ created: false })));
    vi.stubGlobal('fetch', fetchMock);
    const res = await call({ revision: '2026-11-12T03:04:05.123000+00:00' }); // 지금 판은 .123456
    expect(res.status).toBe(409);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('성적 시스템 응답을 못 읽으면 반영 대기 표시를 지우지 않고 실패로 알린다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>oops')));
    const res = await call();
    expect((await res.json()).reason).toBe('intake_unreadable');
    expect(deletes).toEqual([]);
  });
});


describe('POST /api/sync-paper-to-grades — OMR 카드(sql/122 · mig639)', () => {
  const CARD = { id: '22222222-2222-4222-8222-222222222222', name: '객관식 30', perSheet: 30 };
  const withCard = { ...paper, settings: { omr: true, omrCard: CARD } };
  const sentBody = (fetchMock: ReturnType<typeof vi.fn>) =>
    JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body);

  it('고른 카드의 양식 id 를 싣는다', async () => {
    paperReads = [withCard, withCard];
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ created: true, omrTemplateId: CARD.id })));
    vi.stubGlobal('fetch', fetchMock);
    const json = await (await call()).json();
    expect(sentBody(fetchMock).omrTemplateId).toBe(CARD.id);
    // 대조한 칸 수도 싣는다 — 성적 시스템이 양식 행 잠금 아래서 다시 견준다(코덱스 6R)
    expect(sentBody(fetchMock).omrTemplatePerSheet).toBe(CARD.perSheet);
    expect(json.omrTemplateMismatch).toBe(false);
  });

  it('카드 없는 옛 문제지는 양식 id 를 싣지 않는다(성적 시스템이 비어 있을 때만 90A)', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ created: false })));
    vi.stubGlobal('fetch', fetchMock);
    await call();
    expect(sentBody(fetchMock)).not.toHaveProperty('omrTemplateId');
    expect(sentBody(fetchMock)).not.toHaveProperty('omrTemplatePerSheet');
  });

  it('붙은 양식이 고른 카드와 다르면 알린다(채점이 시작돼 카드를 안 바꿨다)', async () => {
    paperReads = [withCard, withCard];
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      answerKeyFrozen: true, omrTemplateId: '33333333-3333-4333-8333-333333333333',
    }))));
    expect((await (await call()).json()).omrTemplateMismatch).toBe(true);
  });

  it('붙은 양식이 없어도(null) 다르다고 알린다', async () => {
    paperReads = [withCard, withCard];
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ stale: true, omrTemplateId: null }))));
    expect((await (await call()).json()).omrTemplateMismatch).toBe(true);
  });

  it('카드를 실었는데 응답에 양식이 없으면(배포 전 수신부) 반영 대기 표시를 남기고 실패로 알린다(코덱스 35R)', async () => {
    paperReads = [withCard, withCard];
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ created: false }))));
    const res = await call();
    expect(res.status).toBe(502);
    expect((await res.json()).reason).toBe('intake_template_unconfirmed');
    expect(deletes).toEqual([]);
  });

  it('붙은 양식이 고른 카드면 표시를 지우고, 다르면 남긴다(코덱스 35R)', async () => {
    paperReads = [withCard, withCard];
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ created: false, omrTemplateId: CARD.id }))));
    await call();
    expect(deletes).toHaveLength(1);
    deletes.length = 0;
    paperReads = [withCard, withCard];
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      created: false, omrTemplateId: '33333333-3333-4333-8333-333333333333',
    }))));
    expect((await (await call()).json()).omrTemplateMismatch).toBe(true);
    expect(deletes).toEqual([]);
  });

  it('양식 칸이 UUID 글자가 아니면 확인이 아니다 — 표시를 남기고 실패로 알린다(코덱스 36R)', async () => {
    for (const bad of [false, 0, '', 'not-a-uuid', {}, [CARD.id]]) {
      paperReads = [withCard, withCard];
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ created: false, omrTemplateId: bad }))));
      const res = await call();
      expect(res.status).toBe(502);
      expect((await res.json()).reason).toBe('intake_template_unconfirmed');
    }
    expect(deletes).toEqual([]);
  });

  it('대문자로 돌려준 같은 카드는 확인이고, null 은 경고하며 표시를 남긴다(코덱스 36R)', async () => {
    const lettered = { ...paper, settings: { omr: true, omrCard: { ...CARD, id: 'abcdef12-2222-4222-8222-222222222222' } } };
    paperReads = [lettered, lettered];
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      created: false, omrTemplateId: 'ABCDEF12-2222-4222-8222-222222222222',
    }))));
    expect((await (await call()).json()).omrTemplateMismatch).toBe(false);
    expect(deletes).toHaveLength(1);
    deletes.length = 0;
    paperReads = [withCard, withCard];
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ created: false, omrTemplateId: null }))));
    expect((await (await call()).json()).omrTemplateMismatch).toBe(true);
    expect(deletes).toEqual([]);
  });

  it('카드 없는 옛 문제지는 응답에 양식이 없어도 그대로 지운다(배포 전 수신부와 호환)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ created: false }))));
    expect((await call()).status).toBe(200);
    expect(deletes).toHaveLength(1);
  });

  it('굳힌 카드의 칸 수가 지금 양식과 다르면 보내지 않는다(같은 id 로 다시 보정됨, 코덱스 3R)', async () => {
    paperReads = [withCard, withCard];
    cardCheck = { status: 'changed', current: 61 };
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const res = await call();
    expect(res.status).toBe(409);
    expect((await res.json()).reason).toBe('omr_card_changed');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('굳힌 카드가 스캔에 못 쓰게 됐으면 보내지 않고 반영 대기 표시를 남긴다(코덱스 5R)', async () => {
    paperReads = [withCard, withCard];
    cardCheck = { status: 'unusable' };
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const res = await call();
    expect(res.status).toBe(409);
    expect((await res.json()).reason).toBe('omr_card_unusable');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(deletes).toHaveLength(0);
  });

  it('카드 조회를 기다리는 사이 문제지가 고쳐지면 보내기 바로 앞에서 멈춘다(코덱스 12R)', async () => {
    // 처음 읽기 · 항목 뒤 재확인은 같은 판, 카드·만든 사람 조회 뒤 마지막 확인에서 다른 탭이 고친 판을 본다
    paperReads = [withCard, withCard, { ...withCard, updated_at: '2026-11-12T05:00:00+00:00' }];
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const res = await call();
    expect(res.status).toBe(409);
    expect((await res.json()).reason).toBe('paper_changed');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(deletes).toHaveLength(0);
  });
});
