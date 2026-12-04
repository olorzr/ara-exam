import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createClient } from '@supabase/supabase-js';

/**
 * 패싯이 **RPC 한 번**으로 읽히고, 한 탭 안에서 나눠 쓰이는지 고정한다(sql/66 → 서버 캐시 sql/71).
 *
 * ⚠️ 예전에는 문항 표를 1,000행씩 순서대로 긁었다(열마다 ~29번 왕복, 20,000행에서 잘림).
 *    표를 긁는 요청이 되살아나면 `requests` 가 늘어 이 테스트가 깨진다.
 */

const requests: URL[] = [];
const methods: string[] = [];
let respond: () => Response | Promise<Response> = () => new Response('{}', { status: 200 });

vi.mock('@/lib/supabase', () => {
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = input instanceof Request ? input.url : String(input);
    requests.push(new URL(url));
    methods.push(init?.method ?? 'GET');
    // 끊기(abortSignal)를 따른다 — 진짜 fetch 처럼
    return new Promise<Response>((resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      Promise.resolve(respond()).then(resolve, reject);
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

const facets = await import('./facets');
const { invalidateArchiveFacets } = await import('./facets-cache');

const PAYLOAD = {
  sources: [
    { school_name: '상현중', year: '2026', grade: '중2', textbook: '천재', source_type: '내신기출', semester: '1학기', exam_type: '중간' },
    { school_name: '도선고', year: '2025', grade: '고2', textbook: '', source_type: '내신기출', semester: '1학기', exam_type: '기말' },
    // 평가문제집에만 있는 학년도·학년·교과서 — 숨기는 화면의 칸에 남으면 골랐을 때 0건이다
    { school_name: '', year: '2024', grade: '중3', textbook: '동아', source_type: '평가문제집', semester: '2학기', exam_type: '', title: '동아 책' },
  ],
  area_paths: [['문학', '운문 문학'], ['독서와 작문', '독서']],
  unit_paths: [['3. 역사와 함께 흐르는, 문학', '(3) 조선 시대 문학']],
  grammar_paths: [{ paths: ['단어 > 품사 > 명사'], n: 3 }],
  work_titles: [{ titles: ['사미인곡', '속미인곡'], n: 4 }, { titles: ['사미인곡'], n: 6 }],
  passage_works: [
    { title: '사미인곡', author: '정철', area_path: ['문학', '운문 문학'], n: 9 },
    { title: '속미인곡', author: '정철', area_path: ['문학'], n: 2 },
    { title: '양반전', author: '박지원', area_path: ['문학'], n: 1 },
  ],
  // 평가문제집 몫(sql/85) — 기본 화면에서는 어디에도 안 든다
  area_paths_workbook: [['화법과 언어', '언어']],
  unit_paths_workbook: [['1. 평가 단원', '(1) 소단원']],
  grammar_paths_workbook: [{ paths: ['단어 > 품사 > 명사'], n: 2 }],
  work_titles_workbook: [{ titles: ['사미인곡'], n: 5 }, { titles: ['양반전'], n: 7 }],
};

function ok(): Response {
  return new Response(JSON.stringify(PAYLOAD), { status: 200, headers: { 'content-type': 'application/json' } });
}

beforeEach(() => {
  requests.length = 0;
  methods.length = 0;
  respond = ok;
  invalidateArchiveFacets();
});

describe('아카이브 패싯', () => {
  it('다섯 패싯이 RPC 한 번을 나눠 쓴다', async () => {
    const [source, area, unit, grammar, works] = await Promise.all([
      facets.fetchSourceFacets(), facets.fetchAreaFacets(), facets.fetchUnitFacets(),
      facets.fetchGrammarFacets(), facets.fetchWorkFacets(),
    ]);

    expect(requests).toHaveLength(1);
    expect(requests[0].pathname).toBe('/rest/v1/rpc/archive_facets');
    expect(source.schools).toEqual(['도선고', '상현중']);
    expect(source.schoolsByLevel).toEqual({ 중등: ['상현중'], 고등: ['도선고'] });
    expect(area).toEqual([['독서와 작문', '독서'], ['문학', '운문 문학']]);
    expect(unit).toHaveLength(1);
    expect(grammar.find((g) => g.path === '단어')?.count).toBe(3);
    expect(works).toEqual([
      { title: '사미인곡', author: '정철', count: 10, kind: 'literary' },
      { title: '속미인곡', author: '정철', count: 4, kind: 'literary' },
    ]);
  });

  it('기본은 평가문제집을 뺀다 — 출처 칸·책 가지·건수 어디에도 안 든다', async () => {
    const [source, area, unit, grammar, works] = await Promise.all([
      facets.fetchSourceFacets(), facets.fetchAreaFacets(), facets.fetchUnitFacets(),
      facets.fetchGrammarFacets(), facets.fetchWorkFacets(),
    ]);
    expect(source.years).toEqual(['2026', '2025']);
    expect(source.grades).not.toContain('중3');
    expect(source.textbooks).toEqual(['천재']);
    expect(source.semesters).toEqual(['1학기']);
    expect(source.workbooks).toEqual([]);
    expect(area).toHaveLength(2);
    expect(unit).toHaveLength(1);
    expect(grammar.find((g) => g.path === '단어')?.count).toBe(3);
    expect(works.map((w) => [w.title, w.count])).toEqual([['사미인곡', 10], ['속미인곡', 4]]);
  });

  it('보이는 화면은 평가문제집 몫을 더한다 — 같은 작품은 건수가 합쳐진다', async () => {
    const [source, area, unit, grammar, works] = await Promise.all([
      facets.fetchSourceFacets(true), facets.fetchAreaFacets(true), facets.fetchUnitFacets(true),
      facets.fetchGrammarFacets(true), facets.fetchWorkFacets(true),
    ]);
    expect(source.years).toEqual(['2026', '2025', '2024']);
    expect(source.textbooks).toEqual(['동아', '천재']);
    expect(source.workbooks.map((w) => w.title)).toEqual(['동아 책']);
    expect(area).toHaveLength(3);
    expect(unit).toHaveLength(2);
    expect(grammar.find((g) => g.path === '단어')?.count).toBe(5);
    expect(works.map((w) => [w.title, w.author, w.count])).toEqual([
      ['사미인곡', '정철', 15], ['속미인곡', '정철', 4], ['양반전', '박지원', 7],
    ]);
  });

  it('두 화면이 같은 캐시를 쓴다 — 모드마다 RPC 를 다시 부르지 않는다', async () => {
    await facets.fetchWorkFacets();
    await facets.fetchWorkFacets(true);
    expect(requests).toHaveLength(1);
  });

  it('RPC 는 POST 다 — GET 은 PostgREST 가 읽기 전용 트랜잭션으로 돌려 서버 캐시를 다시 지을 수 없다(sql/71)', async () => {
    await facets.fetchWorkFacets();
    expect(methods).toEqual(['POST']);
  });

  it('다시 열어도 같은 탭 안에서는 다시 묻지 않는다', async () => {
    await facets.fetchWorkFacets();
    await facets.fetchSourceFacets();
    expect(requests).toHaveLength(1);
  });

  it('무효화하면 다음 조회가 새로 읽는다 — 문항을 고친 뒤', async () => {
    await facets.fetchWorkFacets();
    invalidateArchiveFacets();
    await facets.fetchWorkFacets();
    expect(requests).toHaveLength(2);
  });

  it('실패한 조회는 남기지 않는다 — 다음 시도가 다시 묻는다', async () => {
    respond = () => new Response('{"message":"boom"}', { status: 500, headers: { 'content-type': 'application/json' } });
    await expect(facets.fetchWorkFacets()).rejects.toBeTruthy();

    respond = ok;
    const works = await facets.fetchWorkFacets();
    expect(requests).toHaveLength(2);
    expect(works).toHaveLength(2);
  });

  describe('서버 캐시 준비 중(sql/121 의 55000)', () => {
    const notReady = () => new Response(
      JSON.stringify({ code: facets.FACETS_NOT_READY_CODE, message: '필터 목록을 준비하는 중이에요' }),
      { status: 400, headers: { 'content-type': 'application/json' } },
    );

    it('잠시 뒤 다시 묻고, 준비되면 그 값을 쓴다 — 빈 필터로 남지 않는다', async () => {
      vi.useFakeTimers();
      try {
        let calls = 0;
        respond = () => (calls++ < 2 ? notReady() : ok());
        const pending = facets.fetchWorkFacets();
        await vi.advanceTimersByTimeAsync(facets.FACETS_RETRY_DELAY_MS * 2);
        const works = await pending;
        expect(requests).toHaveLength(3);
        expect(works).toHaveLength(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it('2분을 넘겨 준비돼도 받는다 — 느린 간격으로 계속 묻는다', async () => {
      vi.useFakeTimers();
      try {
        let ready = false;
        respond = () => (ready ? ok() : notReady());
        let settled = false;
        const pending = facets.fetchWorkFacets().finally(() => { settled = true; });
        const fastSpan = facets.FACETS_RETRY_DELAY_MS * facets.FACETS_RETRY_FAST;
        await vi.advanceTimersByTimeAsync(fastSpan + facets.FACETS_RETRY_SLOW_MS * 5);
        expect(settled).toBe(false);
        expect(requests).toHaveLength(facets.FACETS_RETRY_FAST + 5 + 1);

        ready = true;
        await vi.advanceTimersByTimeAsync(facets.FACETS_RETRY_SLOW_MS);
        expect(await pending).toHaveLength(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it('10분쯤 기다려도 안 되면 55000 을 돌려주고 고리를 끝낸다 — 다음 읽기가 새로 묻는다', async () => {
      vi.useFakeTimers();
      try {
        respond = notReady;
        const pending = facets.fetchWorkFacets();
        const caught = pending.catch((e: unknown) => e);
        await vi.advanceTimersByTimeAsync(
          facets.FACETS_RETRY_DELAY_MS * facets.FACETS_RETRY_FAST + facets.FACETS_RETRY_SLOW_MS * facets.FACETS_RETRY_SLOW,
        );
        expect(await caught).toMatchObject({ code: facets.FACETS_NOT_READY_CODE });
        expect(requests).toHaveLength(1 + facets.FACETS_RETRY_FAST + facets.FACETS_RETRY_SLOW);

        respond = ok;
        expect(await facets.fetchWorkFacets()).toHaveLength(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it('숨긴 탭에서는 묻지 않고, 보이면 이어서 묻는다', async () => {
      vi.useFakeTimers();
      const setVisibility = (state: 'visible' | 'hidden') => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
        document.dispatchEvent(new Event('visibilitychange'));
      };
      try {
        respond = notReady;
        void facets.fetchWorkFacets().catch(() => undefined);
        await vi.advanceTimersByTimeAsync(0);
        setVisibility('hidden');
        await vi.advanceTimersByTimeAsync(facets.FACETS_RETRY_SLOW_MS * 20);
        expect(requests).toHaveLength(1);

        respond = ok;
        setVisibility('visible');
        await vi.advanceTimersByTimeAsync(0);
        expect(requests).toHaveLength(2);
      } finally {
        setVisibility('visible');
        vi.useRealTimers();
      }
    });

    it('기다리는 동안 무효화하고 다시 읽어도 고리는 하나다 — 쓰기·다시 읽기를 되풀이해도 묻는 횟수가 늘지 않는다', async () => {
      vi.useFakeTimers();
      try {
        let ready = false;
        respond = () => (ready ? ok() : notReady());
        const first = facets.fetchWorkFacets();
        await vi.advanceTimersByTimeAsync(0);
        expect(requests).toHaveLength(1);
        for (let i = 0; i < 3; i += 1) {
          invalidateArchiveFacets();
          void facets.fetchSourceFacets();
        }
        await vi.advanceTimersByTimeAsync(facets.FACETS_RETRY_DELAY_MS);
        // 처음 한 번 + 고리의 한 번 — 무효화 뒤 읽기 셋은 새로 묻지 않고 고리에 합류했다
        expect(requests).toHaveLength(2);

        ready = true;
        await vi.advanceTimersByTimeAsync(facets.FACETS_RETRY_DELAY_MS);
        expect(await first).toHaveLength(2);
        expect(requests).toHaveLength(3);

        // 고리가 끝나면 다음 읽기는 다시 곧바로 묻는다
        invalidateArchiveFacets();
        await facets.fetchWorkFacets();
        expect(requests).toHaveLength(4);
      } finally {
        vi.useRealTimers();
      }
    });

    it('답이 끝내 안 오는 요청은 기한에 끊고, 다음 읽기가 새로 묻는다 — 멈춘 요청 하나가 탭을 묶지 않게', async () => {
      vi.useFakeTimers();
      try {
        respond = () => new Promise<Response>(() => {});
        const caught = facets.fetchWorkFacets().catch((e: unknown) => e);
        await vi.advanceTimersByTimeAsync(facets.FACETS_RPC_TIMEOUT_MS);
        expect(await caught).toBeTruthy();

        respond = ok;
        expect(await facets.fetchWorkFacets()).toHaveLength(2);
        expect(requests).toHaveLength(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it('로그인 세션을 기다리다 멈춰도 기한에 끝낸다 — fetch 전이라 끊기 신호가 닿을 곳이 없을 때', async () => {
      vi.useFakeTimers();
      const { supabase } = await import('@/lib/supabase');
      const stall = vi.spyOn(supabase.auth, 'getSession').mockReturnValue(new Promise(() => {}));
      try {
        const caught = facets.fetchWorkFacets().catch((e: unknown) => e);
        await vi.advanceTimersByTimeAsync(facets.FACETS_RPC_TIMEOUT_MS);
        expect(await caught).toMatchObject({ message: facets.FACETS_TIMEOUT_MESSAGE });
        expect(requests).toHaveLength(0);

        stall.mockRestore();
        expect(await facets.fetchWorkFacets()).toHaveLength(2);
      } finally {
        stall.mockRestore();
        vi.useRealTimers();
      }
    });

    it('다른 오류는 다시 묻지 않는다', async () => {
      respond = () => new Response('{"code":"42501","message":"no"}', { status: 403, headers: { 'content-type': 'application/json' } });
      await expect(facets.fetchWorkFacets()).rejects.toMatchObject({ code: '42501' });
      expect(requests).toHaveLength(1);
    });
  });
});
