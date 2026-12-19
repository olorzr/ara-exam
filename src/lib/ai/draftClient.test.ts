import { beforeEach, describe, expect, it, vi } from 'vitest';

const authFetch = vi.fn();
vi.mock('@/lib/auth-fetch', () => ({ authFetch: (...args: unknown[]) => authFetch(...args) }));

const { requestDraft, requestDraftWithModel } = await import('./draftClient');
const { AiError } = await import('./types');

const json = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

describe('requestDraft', () => {
  beforeEach(() => { authFetch.mockReset(); });

  it('작업·프롬프트·이미지만 보내고 원문과 모델을 받는다', async () => {
    authFetch.mockResolvedValue(json(200, { raw: '{"a":1}', model: 'gpt-6.1-terra' }));
    expect(await requestDraftWithModel({ task: 'print_ocr', prompt: 'p', images: ['data:image/jpeg;base64,AA'] }))
      .toEqual({ raw: '{"a":1}', model: 'gpt-6.1-terra' });
    const [url, init] = authFetch.mock.calls[0];
    expect(url).toBe('/api/ai/draft');
    expect(JSON.parse(init.body)).toEqual({ task: 'print_ocr', prompt: 'p', images: ['data:image/jpeg;base64,AA'] });
  });

  it('서버의 오류 코드·한도 안내를 그대로 올린다', async () => {
    authFetch.mockResolvedValue(json(429, { error: 'usage_limit_exceeded', message: '1월 1일에 다시 열려요' }));
    const err = await requestDraft({ task: 'passage_quiz', prompt: 'p' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiError);
    expect(err).toMatchObject({ code: 'usage_limit_exceeded', message: '1월 1일에 다시 열려요' });
  });

  it('우리 코드가 없는 오류 응답은 기록을 마쳤는지 몰라 no_response, 로그인 만료는 login_expired', async () => {
    authFetch.mockResolvedValue(json(500, { error: 'boom' }));
    await expect(requestDraft({ task: 'concept_pick', prompt: 'p' })).rejects.toMatchObject({ code: 'no_response' });
    authFetch.mockResolvedValue(json(503, { error: 'provider_unavailable' }));
    await expect(requestDraft({ task: 'concept_pick', prompt: 'p' })).rejects.toMatchObject({ code: 'provider_unavailable' });
    authFetch.mockResolvedValue(json(401, {}));
    await expect(requestDraft({ task: 'concept_pick', prompt: 'p' })).rejects.toMatchObject({ code: 'login_expired' });
  });

  it('Vercel 이 직접 답한 413 은 너무 큼, 504(함수·게이트웨이 시한 — 기록을 마쳤는지 모름)는 no_response(코덱스 30R)', async () => {
    const text = (status: number) => ({ ok: false, status, json: async () => { throw new SyntaxError('not json'); } });
    authFetch.mockResolvedValue(text(413));
    await expect(requestDraft({ task: 'print_ocr', prompt: 'p' })).rejects.toMatchObject({ code: 'context_exceeded' });
    authFetch.mockResolvedValue(text(504));
    await expect(requestDraft({ task: 'print_ocr', prompt: 'p' })).rejects.toMatchObject({ code: 'no_response' });
    // 라우트가 보낸 504(본문에 timeout)는 기록을 마친 뒤라 다시 보내도 된다
    authFetch.mockResolvedValue(json(504, { error: 'timeout' }));
    await expect(requestDraft({ task: 'print_ocr', prompt: 'p' })).rejects.toMatchObject({ code: 'timeout' });
  });

  it('본문을 읽다 시한이 지나면 provider_unavailable 이 아니라 timeout', async () => {
    // 머리는 받았고(서버가 기록까지 마쳤다) 본문을 읽는 사이 시한이 지난다
    const clock = new AbortController();
    const spy = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(clock.signal);
    authFetch.mockResolvedValue({ ok: true, status: 200, json: async () => { clock.abort(); throw new DOMException('aborted', 'AbortError'); } });
    await expect(requestDraft({ task: 'print_ocr', prompt: 'p' })).rejects.toMatchObject({ code: 'timeout' });
    spy.mockRestore();
  });

  it('응답 머리를 못 받으면(화면 시한·연결 끊김) 서버의 시간 초과와 갈라 no_response(코덱스 28R)', async () => {
    authFetch.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(requestDraft({ task: 'print_ocr', prompt: 'p' })).rejects.toMatchObject({ code: 'no_response' });
    const spy = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort());
    authFetch.mockReturnValue(new Promise(() => undefined));
    await expect(requestDraft({ task: 'print_ocr', prompt: 'p' })).rejects.toMatchObject({ code: 'no_response' });
    spy.mockRestore();
  });

  it('멈춰야 하는 상태의 머리를 받은 뒤 본문을 잃어도 그 까닭으로 읽는다(코덱스 29R)', async () => {
    const cut = (status: number) => ({ ok: false, status, json: async () => { throw new TypeError('network'); } });
    for (const [status, code] of [[402, 'academy_credit_exhausted'], [403, 'access_denied'], [422, 'sensitive_input_rejected'],
      [424, 'unauthorized'], [425, 'provider_rate_limited'], [429, 'usage_limit_exceeded']] as const) {
      authFetch.mockResolvedValue(cut(status));
      await expect(requestDraft({ task: 'print_ocr', prompt: 'p' })).rejects.toMatchObject({ code });
    }
    // 본문을 읽다 시한이 지나도
    const clock = new AbortController();
    const spy = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(clock.signal);
    authFetch.mockResolvedValue({ ok: false, status: 429, json: async () => { clock.abort(); throw new DOMException('aborted', 'AbortError'); } });
    await expect(requestDraft({ task: 'print_ocr', prompt: 'p' })).rejects.toMatchObject({ code: 'usage_limit_exceeded' });
    spy.mockRestore();
  });

  it('이미 취소됐으면 보내지 않는다', async () => {
    const c = new AbortController();
    c.abort();
    await expect(requestDraft({ task: 'concept_pick', prompt: 'p', signal: c.signal })).rejects.toMatchObject({ code: 'cancelled' });
    expect(authFetch).not.toHaveBeenCalled();
  });

  it('세션 확인에서 멈춰도 취소하면 곧바로 cancelled 로 끝난다(코덱스 7R)', async () => {
    authFetch.mockReturnValue(new Promise(() => undefined));
    const c = new AbortController();
    const pending = requestDraft({ task: 'concept_pick', prompt: 'p', signal: c.signal });
    c.abort();
    await expect(pending).rejects.toMatchObject({ code: 'cancelled' });
  });
});
