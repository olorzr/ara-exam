// @vitest-environment node
// 실제 SDK 를 가짜 fetch 로 부른다 — jsdom 에서는 SDK 가 브라우저로 알고 막아 node 환경에서 돈다.
import { describe, expect, it, vi } from 'vitest';
import { callClaude } from './anthropic';

describe('클로드 SDK 호출', () => {
  it('⚠️ 출력 상한이 커도 SDK 가 \'스트리밍 필요\' 로 거절하지 않는다(클라이언트 시한 덕분)', async () => {
    const prev = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = 'test-key';
    let sentMaxTokens: unknown = null;
    const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
      sentMaxTokens = JSON.parse(String(init?.body)).max_tokens;
      return new Response(JSON.stringify({
        model: 'claude-sonnet-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: '{}' }],
        usage: { input_tokens: 1, output_tokens: 1 },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    try {
      const r = await callClaude({
        model: 'claude-sonnet-5-5', prompt: 'p', schemaName: 'passage_quiz', schema: { type: 'object' },
        effort: 'medium', maxOutputTokens: 64_000, timeoutMs: 5_000, fetchImpl,
      });
      expect(r).toMatchObject({ ok: true, text: '{}' });
      expect(sentMaxTokens).toBe(64_000);
    } finally {
      if (prev === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = prev;
    }
  });

  it('다 받은 실패 응답 뒤에 취소가 걸리면 까닭은 취소 — 쓴 토큰은 남긴다', async () => {
    const prev = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = 'test-key';
    const controller = new AbortController();
    const fetchImpl = (async () => {
      const res = new Response(JSON.stringify({
        model: 'claude-sonnet-5-5', stop_reason: 'max_tokens', content: [],
        usage: { input_tokens: 3, output_tokens: 7 },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
      controller.abort();
      return res;
    }) as typeof fetch;
    try {
      const r = await callClaude({
        model: 'claude-sonnet-5-5', prompt: 'p', schemaName: 'passage_quiz', schema: { type: 'object' },
        effort: 'medium', maxOutputTokens: 32_000, timeoutMs: 5_000, fetchImpl, signal: controller.signal,
      });
      expect(r).toMatchObject({ ok: false, code: 'cancelled', usage: { outputTokens: 7 } });
    } finally {
      if (prev === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = prev;
    }
  });

  it('토큰 없는 실패 본문은 어림으로 세고 답한 모델을 지킨다 — 취소 뒤에도(코덱스 7R)', async () => {
    const prev = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = 'test-key';
    const run = async (cancel: boolean) => {
      const controller = new AbortController();
      const fetchImpl = (async () => {
        const res = new Response(JSON.stringify({ model: 'claude-other', stop_reason: 'refusal', content: [] }), {
          status: 200, headers: { 'content-type': 'application/json' },
        });
        if (cancel) controller.abort();
        return res;
      }) as typeof fetch;
      return callClaude({
        model: 'claude-sonnet-5-5', prompt: 'p', schemaName: 'passage_quiz', schema: { type: 'object' },
        effort: 'medium', maxOutputTokens: 32_000, timeoutMs: 5_000, fetchImpl, signal: controller.signal,
      });
    };
    try {
      const cancelled = await run(true);
      expect(cancelled).toMatchObject({ ok: false, code: 'cancelled', answeredModel: 'claude-other' });
      expect(cancelled.usage?.outputTokens).toBeGreaterThan(0);
      const plain = await run(false);
      expect(plain).toMatchObject({ ok: false, answeredModel: 'claude-other' });
      expect(plain.usage?.outputTokens).toBeGreaterThan(0);
    } finally {
      if (prev === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = prev;
    }
  });

  it.each([
    [503, 'api_error', 'cancelled'],
    // 속도 제한도 멈추는 코드(코덱스 30R)
    [429, 'rate_limit_error', 'provider_rate_limited'],
    // 크레딧·권한이면 까닭을 상태로 — 취소로 뭉개면 일괄 읽기가 다음 묶음을 또 부른다(코덱스 5R)
    [402, 'billing_error', 'academy_credit_exhausted'],
    [401, 'authentication_error', 'unauthorized'],
  ])('오류 머리(%i)를 받은 뒤 취소가 걸리면 세지 않는다 — 클로드는 만든 것이 없다(코덱스 4R)', async (status, type, code) => {
    const prev = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = 'test-key';
    const controller = new AbortController();
    const realNow = Date.now.bind(Date);
    let offset = 0;
    const now = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + offset);
    const fetchImpl = (async () => {
      // 오래 기다린 뒤(취소 유예를 넘겨) 오류 머리를 받고 그 순간 취소된 경우
      offset = 600_000;
      controller.abort();
      return new Response(JSON.stringify({ type: 'error', error: { type, message: 'x' } }), {
        status, headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;
    try {
      const r = await callClaude({
        model: 'claude-sonnet-5-5', prompt: 'p', schemaName: 'passage_quiz', schema: { type: 'object' },
        effort: 'medium', maxOutputTokens: 32_000, timeoutMs: 900_000, fetchImpl, signal: controller.signal,
      });
      expect(r).toMatchObject({ ok: false, code, usage: null });
    } finally {
      now.mockRestore();
      if (prev === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = prev;
    }
  });
  it.each([
    ['연결 시한(SDK 가 원인 없이 감싼다)', { code: 'UND_ERR_CONNECT_TIMEOUT' }, null],
    ['인증서 발급자 확인 실패', { code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' }, null],
    ['인증서 만료', { code: 'CERT_HAS_EXPIRED' }, null],
    ['머리 없는 끊김(원인 모름)', undefined, 'counted'],
    // 보낸 뒤에도 날 수 있는 TLS 레코드 오류는 연결 전 실패가 아니다(관리자센터 21R)
    ['TLS 레코드 오류', { code: 'ERR_SSL_SSLV3_ALERT_BAD_RECORD_MAC' }, 'counted'],
  ])('오래 걸린 실패: %s — 연결 전 실패면 세지 않는다(코덱스 관리자센터 20R)', async (_name, cause, expected) => {
    const prev = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = 'test-key';
    const realNow = Date.now.bind(Date);
    let offset = 0;
    const now = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + offset);
    const fetchImpl = (async () => {
      offset = 30_000;
      throw new TypeError('fetch failed', cause ? { cause } : undefined);
    }) as typeof fetch;
    try {
      const r = await callClaude({
        model: 'claude-sonnet-5-5', prompt: 'p', schemaName: 'passage_quiz', schema: { type: 'object' },
        effort: 'medium', maxOutputTokens: 1_000, timeoutMs: 900_000, fetchImpl,
      });
      expect(r).toMatchObject({ ok: false, code: 'provider_unavailable' });
      if (expected === null) expect(r.usage).toBeNull();
      else expect(r.usage?.outputTokens).toBeGreaterThan(0);
    } finally {
      now.mockRestore();
      if (prev === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = prev;
    }
  });

  it('연결 중 취소는 오래 걸렸어도 세지 않는다 — 연결 뒤 취소는 센다(코덱스 11R)', async () => {
    const prev = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = 'test-key';
    const realNow = Date.now.bind(Date);
    let offset = 0;
    const now = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + offset);
    const call = (controller: AbortController, cause?: object) => callClaude({
      model: 'claude-sonnet-5-5', prompt: 'p', schemaName: 'passage_quiz', schema: { type: 'object' },
      effort: 'medium', maxOutputTokens: 1_000, timeoutMs: 900_000, signal: controller.signal,
      fetchImpl: (async () => {
        offset += 30_000;
        controller.abort();
        throw cause ? new TypeError('fetch failed', { cause }) : Object.assign(new Error('aborted'), { name: 'AbortError' });
      }) as typeof fetch,
    });
    try {
      expect(await call(new AbortController(), { code: 'ECONNREFUSED' })).toMatchObject({ code: 'cancelled', usage: null });
      const sent = await call(new AbortController());
      expect(sent).toMatchObject({ code: 'cancelled' });
      expect(sent.usage?.outputTokens).toBeGreaterThan(0);
    } finally {
      now.mockRestore();
      if (prev === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = prev;
    }
  });
  it('합계가 빠지면 시도별 토큰 합이 하한 — 합계가 있으면 그대로(관리자센터 22R)', async () => {
    const prev = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = 'test-key';
    const iterations = [{ type: 'message', input_tokens: 10, output_tokens: 12_000 }];
    const call = (usage: object) => callClaude({
      model: 'claude-sonnet-5-5', prompt: 'p', schemaName: 'passage_quiz', schema: { type: 'object' },
      effort: 'medium', maxOutputTokens: 1_000, timeoutMs: 5_000,
      fetchImpl: (async () => new Response(JSON.stringify({
        model: 'claude-sonnet-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: '{}' }], usage,
      }), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch,
    });
    try {
      expect((await call({ input_tokens: 10, iterations })).usage?.outputTokens).toBe(12_000);
      // 시도별 합으로 복원하면 시도별 캐시 읽기도 캐시로(관리자센터 23R)
      const cachedIt = [{ type: 'message', input_tokens: 100, cache_read_input_tokens: 9_000, output_tokens: 5 }];
      const restored = (await call({ output_tokens: 5, iterations: cachedIt })).usage;
      expect(restored).toMatchObject({ cachedInputTokens: 9_000, outputTokens: 5 });
      expect(restored?.inputTokens).toBeGreaterThanOrEqual(9_100);
      // 맨 위 캐시 칸만 빠지면 시도별(압축 빼고) 캐시로 채운다(관리자센터 24R)
      const its = [{ type: 'message', input_tokens: 10, cache_read_input_tokens: 9_000, output_tokens: 5 }, { type: 'compaction', cache_read_input_tokens: 500 }];
      expect((await call({ input_tokens: 10, output_tokens: 5, iterations: its })).usage)
        // 압축 시도의 캐시 500 은 맨 위 칸에 들지 않아 늘 더한다(SDK 계약, 시험관리 19R)
        .toMatchObject({ inputTokens: 9_510, cachedInputTokens: 9_500, outputTokens: 5 });
      // 입력 합계가 빠지고 시도별 캐시 읽기가 더 크면 맨 위 캐시 만들기 몫을 더해 하한으로(관리자센터 25R)
      const mixed = (await call({ cache_creation_input_tokens: 8_000, cache_read_input_tokens: 1_000, output_tokens: 5,
        iterations: [{ type: 'compaction', cache_read_input_tokens: 9_000 }] })).usage;
      // 압축 단계 캐시는 맨 위 캐시(압축 뺌)에 들지 않아 따로 더한다(관리자센터 29R)
      expect(mixed).toMatchObject({ cachedInputTokens: 10_000 });
      expect(mixed?.inputTokens).toBeGreaterThanOrEqual(18_000);
      const compact = (await call({ cache_read_input_tokens: 8_000, output_tokens: 5,
        iterations: [{ type: 'message', cache_read_input_tokens: 8_000 }, { type: 'compaction', cache_read_input_tokens: 9_000, cache_creation_input_tokens: 300 }] })).usage;
      expect(compact).toMatchObject({ cachedInputTokens: 17_000 });
      expect(compact?.inputTokens).toBeGreaterThanOrEqual(17_300);
      // 맨 위 합계가 다 있어도 압축 시도 몫은 더한다(시험관리 19R)
      expect((await call({ input_tokens: 100, output_tokens: 50,
        iterations: [{ type: 'message', input_tokens: 100, output_tokens: 50 }, { type: 'compaction', input_tokens: 3_000, cache_read_input_tokens: 1_000, output_tokens: 400 }] })).usage)
        .toEqual({ inputTokens: 4_100, cachedInputTokens: 1_000, outputTokens: 450 });
      // 압축 출력을 더한 출력 합도 창구 상한 안(관리자센터 31R)
      expect((await call({ input_tokens: 10, output_tokens: 4_900_000, iterations: [{ type: 'compaction', output_tokens: 200_000 }] })).usage?.outputTokens)
        .toBe(5_000_000);
      // 출력 합계가 빠지면 맨 위 생각 몫 + 압축 출력이 하한(관리자센터 30R)
      const think = (await call({ input_tokens: 10, output_tokens_details: { thinking_tokens: 8_000 },
        iterations: [{ type: 'compaction', output_tokens: 2_000 }] })).usage;
      expect(think?.outputTokens).toBeGreaterThanOrEqual(10_000);
      // 시도별 일반 입력은 맨 위 캐시가 더 커도 캐시로 묻히지 않는다(관리자센터 26R)
      const mixedIt = (await call({ cache_read_input_tokens: 9_000, output_tokens: 5,
        iterations: [{ type: 'message', input_tokens: 8_000, cache_read_input_tokens: 1_000, output_tokens: 5 }] })).usage;
      expect(mixedIt).toMatchObject({ cachedInputTokens: 9_000 });
      expect(mixedIt?.inputTokens).toBeGreaterThanOrEqual(17_000);
      // 캐시 만들기(맨 위)와 시도별 일반 입력은 따로 더한다(코덱스 17R)
      expect((await call({ cache_read_input_tokens: 9_000, cache_creation_input_tokens: 8_000, output_tokens: 5,
        iterations: [{ type: 'message', input_tokens: 3_000, output_tokens: 5 }] })).usage?.inputTokens).toBeGreaterThanOrEqual(20_000);
      // 캐시 만들기 합계가 빠지면 TTL별 내역으로 채운다(코덱스 15R)
      expect((await call({ input_tokens: 100, output_tokens: 5,
        cache_creation: { ephemeral_5m_input_tokens: 6_000, ephemeral_1h_input_tokens: 4_000 } })).usage)
        .toMatchObject({ inputTokens: 10_100, cachedInputTokens: 0, outputTokens: 5 });
      // 맨 위·시도별 캐시 만들기 칸이 다 없으면 시도의 TTL별 내역으로 — 입력 하한에도(관리자센터 28R)
      expect((await call({ output_tokens: 5, iterations: [{ type: 'message', input_tokens: 100, output_tokens: 5,
        cache_creation: { ephemeral_5m_input_tokens: 6_000, ephemeral_1h_input_tokens: 4_000 } }] })).usage?.inputTokens)
        .toBeGreaterThanOrEqual(10_100);
      expect((await call({ input_tokens: 100, output_tokens: 5,
        iterations: [{ type: 'message', cache_creation: { ephemeral_5m_input_tokens: 6_000 } }] })).usage)
        .toMatchObject({ inputTokens: 6_100, cachedInputTokens: 0 });
      // 합계가 TTL별 내역보다 작으면 모순 — 내역을 하한으로(관리자센터 33R, 맨 위·시도별 둘 다)
      expect((await call({ input_tokens: 100, output_tokens: 5, cache_creation_input_tokens: 0,
        cache_creation: { ephemeral_5m_input_tokens: 2_000 } })).usage).toMatchObject({ inputTokens: 2_100 });
      expect((await call({ input_tokens: 100, output_tokens: 5, iterations: [{ type: 'message', cache_creation_input_tokens: 0,
        cache_creation: { ephemeral_5m_input_tokens: 2_000 } }] })).usage).toMatchObject({ inputTokens: 2_100 });
      // 입력 + 캐시 합이 창구 상한을 넘으면 상한으로(시험관리 13R)
      expect((await call({ input_tokens: 3_000_000, cache_read_input_tokens: 3_000_000, output_tokens: 5 })).usage)
        .toMatchObject({ inputTokens: 5_000_000, cachedInputTokens: 3_000_000 });
      expect((await call({ input_tokens: 10, output_tokens: 50, iterations })).usage).toMatchObject({ inputTokens: 10, outputTokens: 50 });
    } finally {
      if (prev === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = prev;
    }
  });
});
