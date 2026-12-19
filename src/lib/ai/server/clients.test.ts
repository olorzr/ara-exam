import { describe, expect, it, vi } from 'vitest';
import { callClaude, claudeErrorCode, readClaudeMessage, toClaudeSchema } from './anthropic';
import { BodyInterruptedError, RequestNotSentError } from './longFetch';
import { callOpenAi, httpErrorCode, readResponse, requestBody } from './openai';

const REQ = { model: 'm', prompt: 'p', schemaName: 's', schema: {}, effort: 'low' as const, maxOutputTokens: 100, timeoutMs: 5_000 };

describe('지피티 응답 읽기', () => {
  it('완료면 마지막 output_text, 토큰은 캐시 포함', () => {
    const json = {
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: '{"a":1}' }] }],
      usage: { input_tokens: 10, output_tokens: 5, input_tokens_details: { cached_tokens: 3 } },
    };
    expect(readResponse(json, 'm')).toEqual({
      ok: true, text: '{"a":1}', model: 'm', usage: { inputTokens: 10, cachedInputTokens: 3, outputTokens: 5 },
    });
  });

  it('응답 모델이 부른 모델과 다르면 answeredModel(관리자센터 이름 규칙에 안 맞으면 대신 이름)', () => {
    const done = (model: unknown) => readResponse({
      status: 'completed', model,
      output: [{ type: 'message', content: [{ type: 'output_text', text: 'x' }] }],
    }, 'gpt-6.1-terra');
    expect(done('gpt-6.1-terra-2026-11-01')).toMatchObject({ ok: true, answeredModel: 'gpt-6.1-terra-2026-11-01' });
    expect(done('gpt-6.1-terra')).not.toHaveProperty('answeredModel');
    // 규칙에 안 맞는 이름은 버리지 않고 대신 이름으로 — 버리면 부른 모델 값으로 싸게 센다(코덱스 8R)
    expect(done('bad model!')).toMatchObject({ answeredModel: 'unrecognized-model' });
    // 관리자센터 창구와 같은 판정 — 칸이 없을 때만 부른 모델, 글자 아님·앞뒤 공백도 대신 이름(관리자센터 16R)
    expect(done(42)).toMatchObject({ answeredModel: 'unrecognized-model' });
    expect(done(' gpt-6.1-terra ')).toMatchObject({ answeredModel: 'unrecognized-model' });
    expect(done(undefined)).not.toHaveProperty('answeredModel');
  });

  it('토큰 수가 한쪽만 적혔으면 적힌 쪽은 그대로, 캐시 수도 지킨다(코덱스 9R)', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'k');
    const body = { status: 'completed', usage: { output_tokens: 20, input_tokens_details: { cached_tokens: 9_000 } }, output: [{ type: 'message', content: [{ type: 'output_text', text: 'x' }] }] };
    const fetchImpl = (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
    const r = await callOpenAi({ ...REQ, fetchImpl });
    expect(r.usage).toEqual({ inputTokens: 9_000, cachedInputTokens: 9_000, outputTokens: 20 });
    // 입력 합계가 캐시 수보다 작으면 모순 — 빠진 것으로 보고 하한으로 채운다(창구가 통째 버리지 않게, 관리자센터 19R)
    const bad = { ...body, usage: { input_tokens: 0, output_tokens: 7, input_tokens_details: { cached_tokens: 500 } } };
    const r2 = await callOpenAi({ ...REQ, fetchImpl: (async () => new Response(JSON.stringify(bad), { status: 200 })) as unknown as typeof fetch });
    expect(r2.usage).toEqual({ inputTokens: 500, cachedInputTokens: 500, outputTokens: 7 });
  });

  it('출력 합계가 빠지거나 음수·소수면 그 칸만 어림 — 적힌 추론 토큰이 하한(관리자센터 21R)', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'k');
    const res = (usage: object) => (async () => new Response(JSON.stringify({
      status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '{}' }] }], usage,
    }), { status: 200 })) as unknown as typeof fetch;
    const floor = await callOpenAi({ ...REQ, fetchImpl: res({ input_tokens: 40, output_tokens_details: { reasoning_tokens: 90_000 } }) });
    expect(floor.usage).toMatchObject({ inputTokens: 40, outputTokens: 90_000 });
    // 소수 세부 값은 하한에서 뺀다 — 맞게 적힌 합계를 버리지 않게(관리자센터 22R)
    const frac = await callOpenAi({ ...REQ, fetchImpl: res({ input_tokens: 40, output_tokens: 10, output_tokens_details: { reasoning_tokens: 10.6 } }) });
    expect(frac.usage).toMatchObject({ inputTokens: 40, outputTokens: 10 });
    // 창구 상한(5백만)을 넘는 수는 빠진 것 — 기록이 통째로 버려지지 않게 그 칸만 어림(코덱스 13R)
    const huge = await callOpenAi({ ...REQ, fetchImpl: res({ input_tokens: 5_000_001, output_tokens: 7 }) });
    expect(huge.usage?.outputTokens).toBe(7);
    expect(huge.usage?.inputTokens).toBeLessThanOrEqual(5_000_000);
    const neg = await callOpenAi({ ...REQ, fetchImpl: res({ input_tokens: 40, output_tokens: -1 }) });
    expect(neg.usage?.inputTokens).toBe(40);
    expect(neg.usage?.outputTokens).toBeGreaterThan(0);
    // 한쪽만 빠지면 전체 합계에서 되살린다(관리자센터 26R)
    expect((await callOpenAi({ ...REQ, fetchImpl: res({ input_tokens: 900, total_tokens: 1_000 }) })).usage)
      .toMatchObject({ inputTokens: 900, outputTokens: 100 });
    expect((await callOpenAi({ ...REQ, fetchImpl: res({ output_tokens: 100, total_tokens: 1_000 }) })).usage)
      .toMatchObject({ inputTokens: 900, outputTokens: 100 });
    // 빼는 쪽이 캐시 하한보다 작으면(모순) 그 값으로 되살리지 않는다(관리자센터 27R)
    const bad = await callOpenAi({ ...REQ, fetchImpl: res({ input_tokens: 100, total_tokens: 92_000, input_tokens_details: { cached_tokens: 90_000 } }) });
    expect(bad.usage?.outputTokens).not.toBe(91_900);
    // 모순인 쪽도 전체 합계와 확실한 반대쪽으로 되살린다(코덱스 17R)
    expect((await callOpenAi({ ...REQ, fetchImpl: res({ input_tokens: 10, output_tokens: 50, total_tokens: 150, input_tokens_details: { cached_tokens: 100 } }) })).usage)
      .toMatchObject({ inputTokens: 100, cachedInputTokens: 100, outputTokens: 50 });
    // 둘 다 빠져도 전체 합계보다 적게 적지 않는다(관리자센터 30R)
    const totalOnly = (await callOpenAi({ ...REQ, fetchImpl: res({ total_tokens: 100_000 }) })).usage;
    expect((totalOnly?.inputTokens ?? 0) + (totalOnly?.outputTokens ?? 0)).toBeGreaterThanOrEqual(100_000);
    // 전체 합계는 두 칸 상한의 합까지 받아 되살린다(관리자센터 31R)
    expect((await callOpenAi({ ...REQ, fetchImpl: res({ input_tokens: 4_990_000, total_tokens: 5_010_000 }) })).usage)
      .toMatchObject({ inputTokens: 4_990_000, outputTokens: 20_000 });
    // 두 칸이 다 있어도 전체 합계보다 작으면 합계를 하한으로(코덱스 20R)
    const short = (await callOpenAi({ ...REQ, fetchImpl: res({ input_tokens: 100, output_tokens: 50, total_tokens: 1_000 }) })).usage;
    expect((short?.inputTokens ?? 0) + (short?.outputTokens ?? 0)).toBeGreaterThanOrEqual(1_000);
    // 한 칸이 상한에 닿으면 남은 몫은 다른 칸에(관리자센터 32R)
    expect((await callOpenAi({ ...REQ, fetchImpl: res({ total_tokens: 6_000_000 }) })).usage)
      .toMatchObject({ inputTokens: 5_000_000 });
    const big = (await callOpenAi({ ...REQ, fetchImpl: res({ total_tokens: 6_000_000 }) })).usage;
    expect((big?.inputTokens ?? 0) + (big?.outputTokens ?? 0)).toBe(6_000_000);
  });

  it('머리 없이 끊겨도 보낸 지 오래면 어림으로 센다 — 금방 실패면 세지 않는다(코덱스 9R)', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'k');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const drop = (waitMs: number) => (async () => { vi.setSystemTime(Date.now() + waitMs); throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
      const slow = await callOpenAi({ ...REQ, fetchImpl: drop(30_000) });
      expect(slow).toMatchObject({ ok: false, code: 'provider_unavailable' });
      expect(slow.usage?.outputTokens).toBeGreaterThan(0);
      expect(await callOpenAi({ ...REQ, fetchImpl: drop(0) })).toMatchObject({ code: 'provider_unavailable', usage: null });
      // 연결도 못 맺은 것이 확실하면(DNS 등) 오래 걸렸어도 세지 않는다(코덱스 10R)
      const dns = (async () => { vi.setSystemTime(Date.now() + 30_000); throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }); }) as unknown as typeof fetch;
      expect(await callOpenAi({ ...REQ, fetchImpl: dns })).toMatchObject({ code: 'provider_unavailable', usage: null });
      // TCP 연결 단계의 시한만 연결 전 실패(관리자센터 22R)
      const connectTimeout = (async () => { vi.setSystemTime(Date.now() + 30_000); throw new TypeError('fetch failed', { cause: { code: 'ETIMEDOUT', syscall: 'connect' } }); }) as unknown as typeof fetch;
      expect(await callOpenAi({ ...REQ, fetchImpl: connectTimeout })).toMatchObject({ usage: null });
      // 연결 중 취소·시한(longFetch 가 원인에 RequestNotSentError 를 싣는다)도 오래 걸렸어도 세지 않는다(코덱스 11R)
      const ctrl = new AbortController();
      const cutWhileConnecting = (async () => {
        vi.setSystemTime(Date.now() + 30_000);
        ctrl.abort();
        throw Object.assign(new Error('aborted', { cause: new RequestNotSentError() }), { name: 'AbortError' });
      }) as unknown as typeof fetch;
      expect(await callOpenAi({ ...REQ, signal: ctrl.signal, fetchImpl: cutWhileConnecting })).toMatchObject({ code: 'cancelled', usage: null });
    } finally {
      vi.useRealTimers();
    }
  });

  it('200 머리 뒤 본문이 끊기면 어림으로 센다(제공사는 청구했다)', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'k');
    const fail = (status: number) => (async () => { throw new BodyInterruptedError(status, false); }) as unknown as typeof fetch;
    const req = { model: 'm', prompt: 'p', schemaName: 's', schema: {}, effort: 'low' as const, maxOutputTokens: 100, timeoutMs: 5_000 };
    expect(await callOpenAi({ ...req, fetchImpl: fail(200) })).toMatchObject({ ok: false, code: 'invalid_output', usage: expect.any(Object) });
    expect(await callOpenAi({ ...req, fetchImpl: fail(500) })).toMatchObject({ ok: false, code: 'provider_unavailable', usage: null });
    // 오류 머리면 상태로 까닭을 고른다 — 권한 오류를 '잠깐 안 됨' 으로 뭉개지 않는다(코덱스 4R)
    expect(await callOpenAi({ ...req, fetchImpl: fail(401) })).toMatchObject({ ok: false, code: 'unauthorized', usage: null });
    vi.unstubAllEnvs();
  });

  it('머리를 받은 뒤 취소되면 상태가 셀지를 정한다(곧바로 취소해도 2xx 는 센다, 오류 머리는 안 센다)', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'k');
    const req = { model: 'm', prompt: 'p', schemaName: 's', schema: {}, effort: 'low' as const, maxOutputTokens: 100, timeoutMs: 5_000 };
    const cancelAfterHeaders = (status: number, ctrl: AbortController) => (async () => {
      ctrl.abort();
      throw new BodyInterruptedError(status, true);
    }) as unknown as typeof fetch;
    const a = new AbortController();
    expect(await callOpenAi({ ...req, signal: a.signal, fetchImpl: cancelAfterHeaders(200, a) }))
      .toMatchObject({ ok: false, code: 'cancelled', usage: expect.any(Object) });
    const b = new AbortController();
    expect(await callOpenAi({ ...req, signal: b.signal, fetchImpl: cancelAfterHeaders(503, b) }))
      .toMatchObject({ ok: false, code: 'cancelled', usage: null });
    // 본문이 끊긴 429 는 크레딧 소진일 수도 있어 멈추는 코드로(코덱스 30R)
    const b2 = new AbortController();
    expect(await callOpenAi({ ...req, signal: b2.signal, fetchImpl: cancelAfterHeaders(429, b2) }))
      .toMatchObject({ ok: false, code: 'provider_rate_limited', usage: null });
    // 권한 오류 머리 뒤의 취소·시한은 상태로 까닭을 고른다 — 일괄 읽기가 멈추게(코덱스 5R)
    const c = new AbortController();
    expect(await callOpenAi({ ...req, signal: c.signal, fetchImpl: cancelAfterHeaders(401, c) }))
      .toMatchObject({ ok: false, code: 'unauthorized', usage: null });
    // 본문까지 받은 오류 응답 뒤에 취소가 걸려도 같다
    const d = new AbortController();
    const errorThenCancel = (async () => {
      d.abort();
      return new Response(JSON.stringify({ error: { code: 'insufficient_quota' } }), { status: 429 });
    }) as unknown as typeof fetch;
    expect(await callOpenAi({ ...req, signal: d.signal, fetchImpl: errorThenCancel }))
      .toMatchObject({ ok: false, code: 'academy_credit_exhausted', usage: null });
    vi.unstubAllEnvs();
  });

  it('취소 뒤 토큰 없는 미완성 본문이어도 응답 모델을 실어 어림으로 센다', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'k');
    const req = { model: 'gpt-6.1-terra', prompt: 'p', schemaName: 's', schema: {}, effort: 'low' as const, maxOutputTokens: 100, timeoutMs: 5_000 };
    const ctrl = new AbortController();
    const fetchImpl = (async () => {
      ctrl.abort();
      return new Response(JSON.stringify({ status: 'in_progress', model: 'gpt-6.2-astra' }), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await callOpenAi({ ...req, signal: ctrl.signal, fetchImpl }))
      .toMatchObject({ ok: false, code: 'cancelled', answeredModel: 'gpt-6.2-astra', usage: expect.any(Object) });
    vi.unstubAllEnvs();
  });

  it('취소 아닌 2xx 미완성 본문에 토큰이 없어도 응답 모델을 지키며 어림으로 센다', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'k');
    const req = { model: 'gpt-6.1-terra', prompt: 'p', schemaName: 's', schema: {}, effort: 'low' as const, maxOutputTokens: 100, timeoutMs: 5_000 };
    const fetchImpl = (async () => new Response(
      JSON.stringify({ status: 'incomplete', model: 'gpt-6.2-astra', incomplete_details: { reason: 'content_filter' } }),
      { status: 200 },
    )) as unknown as typeof fetch;
    const r = await callOpenAi({ ...req, fetchImpl });
    expect(r).toMatchObject({ ok: false, code: 'invalid_output', answeredModel: 'gpt-6.2-astra' });
    expect(r.usage?.outputTokens).toBeGreaterThan(0);
    vi.unstubAllEnvs();
  });

  it('토큰이 남은 실패에도 응답 모델을 남긴다', () => {
    const r = readResponse({
      status: 'incomplete', model: 'gpt-6.1-terra-2026-11-01', incomplete_details: { reason: 'max_output_tokens' },
      usage: { input_tokens: 1, output_tokens: 9 },
    }, 'gpt-6.1-terra');
    expect(r).toMatchObject({ ok: false, code: 'context_exceeded', answeredModel: 'gpt-6.1-terra-2026-11-01' });
  });

  it('출력 상한에 잘리면 context_exceeded — 그래도 쓴 토큰은 센다', () => {
    const r = readResponse({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, usage: { input_tokens: 1, output_tokens: 9 } }, 'm');
    expect(r).toMatchObject({ ok: false, code: 'context_exceeded', usage: { outputTokens: 9 } });
  });

  it('키가 없으면 잘못된 키와 같은 unauthorized — 일괄 읽기를 멈춘다(코덱스 23R)', async () => {
    vi.stubEnv('OPENAI_API_KEY', ' ');
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    const fetchImpl = vi.fn();
    expect(await callOpenAi({ ...REQ, fetchImpl })).toMatchObject({ ok: false, code: 'unauthorized', usage: null });
    expect(await callClaude({ ...REQ, fetchImpl })).toMatchObject({ ok: false, code: 'unauthorized', usage: null });
    expect(fetchImpl).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it('크레딧 부족은 academy_credit_exhausted, 그 밖의 429(본문을 못 읽은 것도)는 멈추는 provider_rate_limited(코덱스 30R)', () => {
    expect(httpErrorCode(429, { error: { code: 'insufficient_quota' } })).toBe('academy_credit_exhausted');
    expect(httpErrorCode(429, { error: { code: 'rate_limit_exceeded' } })).toBe('provider_rate_limited');
    expect(httpErrorCode(429, null)).toBe('provider_rate_limited');
    expect(httpErrorCode(401, {})).toBe('unauthorized');
    // 학원 키에 모델 권한이 없으면(404 model_not_found) 멈추는 코드(코덱스 22R)
    expect(httpErrorCode(404, { error: { code: 'model_not_found' } })).toBe('unauthorized');
  });

  it('오류 로그에는 상태와 우리 코드만 — 제공사 code·type 글자는 옮기지 않는다(18R)', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    httpErrorCode(429, { error: { code: 'insufficient_quota\nsk-leak', type: 'evil-type' } });
    claudeErrorCode(400, 'evil-type sk-leak', 'credit balance is too low');
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).not.toContain('sk-leak');
    expect(logged).not.toContain('evil-type');
    expect(spy.mock.calls).toEqual([['[ai/openai] HTTP', 429, 'academy_credit_exhausted'], ['[ai/claude] HTTP', 400, 'academy_credit_exhausted']]);
    spy.mockRestore();
  });

  it('요청은 store:false · strict 스키마 · 이미지 high', () => {
    const body = requestBody({
      model: 'm', prompt: 'p', schemaName: 'print_ocr', schema: { type: 'string', maxLength: 3 },
      images: ['data:image/jpeg;base64,AA'], effort: 'high', maxOutputTokens: 10, timeoutMs: 1,
    });
    expect(body).toMatchObject({ store: false, reasoning: { effort: 'high' }, max_output_tokens: 10 });
    expect(JSON.stringify(body)).toContain('"detail":"high"');
    expect(JSON.stringify(body)).not.toContain('maxLength');
  });
});

describe('클로드 응답 읽기', () => {
  it('다른 모델이 답했으면 answeredModel 로 남긴다', () => {
    const r = readClaudeMessage({
      model: 'claude-other', stop_reason: 'end_turn', content: [{ type: 'text', text: '{}' }],
      usage: { input_tokens: 4, cache_read_input_tokens: 2, cache_creation_input_tokens: 1, output_tokens: 3 },
    }, 'claude-sonnet-5-5');
    expect(r).toEqual({
      ok: true, text: '{}', model: 'claude-sonnet-5-5', answeredModel: 'claude-other',
      usage: { inputTokens: 7, cachedInputTokens: 2, outputTokens: 3 },
    });
  });

  it('시도별 기록이 없으면 마지막 fallback 블록의 to.model 이 답한 모델(관리자센터 28R)', () => {
    const r = readClaudeMessage({
      model: 'claude-sonnet-5-5', stop_reason: 'end_turn', usage: { input_tokens: 4, output_tokens: 3 },
      content: [{ type: 'fallback', from: { model: 'claude-sonnet-5-5' }, to: { model: 'claude-sonnet-5' } }, { type: 'text', text: '{}' }],
    }, 'claude-sonnet-5-5');
    expect(r).toMatchObject({ ok: true, answeredModel: 'claude-sonnet-5' });
    // 마지막 블록의 to 를 못 읽으면 앞 단계 모델이 아니라 '모름'(관리자센터 29R)
    const broken = readClaudeMessage({
      model: 'claude-sonnet-5-5', stop_reason: 'end_turn', usage: { input_tokens: 4, output_tokens: 3 },
      content: [
        { type: 'fallback', from: { model: 'claude-sonnet-5-5' }, to: { model: 'claude-haiku-5-5' } },
        { type: 'fallback', from: { model: 'claude-haiku-5-5' } }, { type: 'text', text: '{}' },
      ],
    }, 'claude-sonnet-5-5');
    expect(broken).toMatchObject({ ok: true, answeredModel: 'unrecognized-model' });
    // 시도별 기록이 대체를 확인했는데 모델이 비고 블록도 없으면 부른 모델이 아니라 '모름'(관리자센터 30R)
    const noModel = readClaudeMessage({
      model: 'claude-sonnet-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: '{}' }],
      usage: { input_tokens: 4, output_tokens: 3, iterations: [{ type: 'fallback_message' }] },
    }, 'claude-sonnet-5-5');
    expect(noModel).toMatchObject({ ok: true, answeredModel: 'unrecognized-model' });
  });

  it('거절은 request_rejected, 잘림은 invalid_output', () => {
    expect(readClaudeMessage({ stop_reason: 'refusal', content: [] }, 'm')).toMatchObject({ ok: false, code: 'request_rejected' });
    expect(readClaudeMessage({ stop_reason: 'max_tokens', content: [] }, 'm')).toMatchObject({ ok: false, code: 'context_exceeded' });
  });

  it('크레딧 부족은 400 글로도 온다', () => {
    expect(claudeErrorCode(400, 'invalid_request_error', 'Your credit balance is too low')).toBe('academy_credit_exhausted');
    expect(claudeErrorCode(400, 'invalid_request_error', 'bad')).toBe('request_rejected');
    expect(claudeErrorCode(404, 'not_found_error', 'model: x')).toBe('unauthorized');
  });

  it('입력이 문맥 창을 넘는 400 은 context_exceeded(프로그램 문제가 아니라 줄여서 다시)', () => {
    expect(claudeErrorCode(400, 'invalid_request_error', 'prompt is too long: 1200000 tokens > 1000000 maximum'))
      .toBe('context_exceeded');
  });

  it('스키마의 숫자 제약은 빼고 설명으로 알린다', () => {
    expect(toClaudeSchema({ type: 'array', maxItems: 5, items: { type: 'string', maxLength: 9 } })).toEqual({
      type: 'array', description: '최대 5개', items: { type: 'string', description: '9자 이내' },
    });
  });
});
