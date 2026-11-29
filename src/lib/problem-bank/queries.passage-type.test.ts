import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createClient } from '@supabase/supabase-js';

/**
 * '지문 없는 문항만' · '복합 지문 빼기'(sql/119)가 PostgREST 에 **어떤 요청**을 보내는지 고정한다 — queries.test.ts 가 300줄을
 * 넘어 갈라 냈다(요청 가로채기는 같은 모양).
 *
 * ⚠️ 배열 컬럼 조건(`area_path`·`unit_path`)은 원소를 큰따옴표로 감싼 리터럴이어야 한다. postgrest-js 에
 *    배열을 그대로 넘기면 따옴표 없이 join 해서 「소녀, 두드리다」가 두 원소로 갈려 0건이 됐다(2026-09-27).
 * ⚠️ 작품·문법 축은 GIN 을 타는 함수(sql/72)에서 출발한다 — **POST 본문**에 작품·문법·출처 칸이 실리고
 *    URL 에는 나머지 조건·정렬·쪽만 남는다(archive-rpc.ts). 헬퍼 단위 테스트는 "호출부가 헬퍼를 안 쓴다" 는
 *    회귀를 못 잡으므로 여기서 요청 층을 본다.
 */

interface Captured {
  url: URL;
  method: string;
  body: unknown;
  prefer: string | null;
}

const captured: Captured[] = [];

vi.mock('@/lib/supabase', () => {
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = input instanceof Request ? input.url : String(input);
    const raw = typeof init?.body === 'string' ? init.body : null;
    captured.push({
      url: new URL(url),
      method: init?.method ?? 'GET',
      body: raw ? JSON.parse(raw) : null,
      prefer: new Headers(init?.headers).get('Prefer'),
    });
    return new Response('[]', {
      status: 200,
      headers: { 'content-type': 'application/json', 'content-range': '*/0' },
    });
  };
  return {
    supabase: createClient('http://localhost:54321', 'test-anon-key', {
      db: { schema: 'exam' },
      global: { fetch },
      auth: { persistSession: false, autoRefreshToken: false },
    }),
  };
});

const { fetchProblemPage, fetchProblemsOfPassageForAdd } = await import('./queries');
const { fetchProblemsOfPassage } = await import('./detail-queries');
const { fetchProblemsByIdsForAdd } = await import('./type-mix-queries');

/** 마지막 요청 */
function last(): Captured {
  return captured[captured.length - 1];
}

/** 마지막 요청의 필터 파라미터 값 */
function lastParam(name: string): string | null {
  return last().url.searchParams.get(name);
}

const RPC_PATH = '/rest/v1/rpc/problems_for_archive';
const TABLE_PATH = '/rest/v1/problems';

beforeEach(() => {
  captured.length = 0;
});

describe("'지문 없는 문항만' · '복합 지문 빼기' (sql/119)", () => {
  const EMBED = 'composite_passage:passages!left(id)';

  it('표 경로 — 지문 없는 문항만은 제 칸, 복합 빼기는 지문 반조인(두 번째 작품이 있는 지문을 뺀다)', async () => {
    await fetchProblemPage({ no_passage: true });
    expect(last().url.pathname).toBe(TABLE_PATH);
    expect(lastParam('passage_id')).toBe('is.null');
    expect(lastParam('select')).not.toContain('composite_passage');
    await fetchProblemPage({ no_composite: true });
    expect(lastParam('select')).toContain(EMBED);
    expect(lastParam('composite_passage.works->1')).toBe('not.is.null');
    expect(lastParam('composite_passage')).toBe('is.null');
    expect(lastParam('passage_id')).toBeNull();
  });

  it('⚠️ 함수 경로 — 복합 빼기는 본문 인자다(URL 에 임베드가 남으면 pgrst_call 오류로 목록이 죽는다), 지문 없는 문항만은 URL 의 제 칸', async () => {
    await fetchProblemPage({ grammar_paths: ['음운'], no_passage: true, no_composite: true });
    expect(last().url.pathname).toBe(RPC_PATH);
    expect(last().body).toMatchObject({ p_composite_min_works: 2 });
    expect(last().url.search).not.toContain('composite_passage');
    expect(lastParam('passage_id')).toBe('is.null');
  });

  it('꺼져 있으면 아무 조건도 싣지 않는다 — 함수 인자도 null', async () => {
    await fetchProblemPage({});
    expect(lastParam('passage_id')).toBeNull();
    expect(lastParam('select')).not.toContain('composite_passage');
    await fetchProblemPage({ work_title: '동백꽃' });
    expect(last().body).toMatchObject({ p_composite_min_works: null });
  });

  it('문제지 빼기와 함께 걸어도 두 임베드가 다 실린다', async () => {
    await fetchProblemPage({ no_composite: true, exclude_paper_ids: ['p1'] });
    expect(lastParam('select')).toContain(EMBED);
    expect(lastParam('select')).toContain('problem_paper_items!left(paper_id)');
    expect(lastParam('composite_passage')).toBe('is.null');
    expect(lastParam('problem_paper_items')).toBe('is.null');
  });
});

describe('복합 지문 빼기는 지문 담기·상세 창 형제에도 따라간다(코덱스 7R)', () => {
  it('⚠️ 이 지문 담기 — 목록을 받은 뒤 작품이 더해진 지문이면 아무것도 담기지 않는다(같은 반조인)', async () => {
    await fetchProblemsOfPassageForAdd('passage-1', { no_composite: true });
    expect(lastParam('passage_id')).toBe('eq.passage-1');
    expect(lastParam('select')).toContain('composite_passage:passages!left(id)');
    expect(lastParam('composite_passage.works->1')).toBe('not.is.null');
    expect(lastParam('composite_passage')).toBe('is.null');
  });

  it('상세 창 형제도 같다 · 꺼져 있으면 요청이 예전 그대로다', async () => {
    await fetchProblemsOfPassage('passage-1', { no_composite: true });
    expect(lastParam('composite_passage')).toBe('is.null');
    await fetchProblemsOfPassage('passage-1', {});
    expect(lastParam('select')).toBe('*');
    expect(lastParam('composite_passage')).toBeNull();
  });
});

describe('비율 담기 되읽기도 복합 지문 빼기를 건다(코덱스 9R)', () => {
  it('켜졌으면 같은 반조인, 꺼져 있으면 예전 그대로', async () => {
    await fetchProblemsByIdsForAdd(['a', 'b'], { no_composite: true });
    expect(lastParam('id')).toBe('in.(a,b)');
    expect(lastParam('select')).toContain('composite_passage:passages!left(id)');
    expect(lastParam('composite_passage')).toBe('is.null');
    await fetchProblemsByIdsForAdd(['a']);
    expect(lastParam('select')).not.toContain('composite_passage');
  });
});

describe("'지문 없는 문항만' 도 지문 담기를 따라간다(코덱스 11R)", () => {
  it('켜져 있으면 이 지문 담기에 passage_id is null 이 함께 걸려 아무것도 안 담긴다', async () => {
    await fetchProblemsOfPassageForAdd('passage-1', { no_passage: true });
    expect(last().url.searchParams.getAll('passage_id')).toEqual(['eq.passage-1', 'is.null']);
  });
});
