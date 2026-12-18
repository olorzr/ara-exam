import { describe, expect, it, vi } from 'vitest';
import { checkUsage, readUsageStatus, recordUsage } from './usageIntake';

type Send = (body: Record<string, unknown>, timeoutMs: number) => Promise<{ status: number; json: unknown } | null>;
const reply = (status: number, json: unknown) => vi.fn<Send>(async () => ({ status, json }));

const check = (provider: 'openai' | 'claude' = 'openai') =>
  ({ userId: 'u', provider, feature: 'exam_print_ocr', model: 'gpt-6.1-terra' });

describe('checkUsage', () => {
  it('막히지 않았으면 통과 — 기능 이름·모델을 함께 싣는다', async () => {
    const send = reply(200, { ok: true, blocked: false });
    expect(await checkUsage(check(), send)).toEqual({ ok: true });
    expect(send.mock.calls[0][0]).toEqual({
      action: 'check', userId: 'u', provider: 'openai', feature: 'exam_print_ocr', model: 'gpt-6.1-terra',
    });
  });

  it('관리자센터 비상 스위치는 feature_disabled 로 막는다', async () => {
    const send = reply(200, { ok: true, blocked: true, code: 'feature_disabled', message: '학원 AI 가 잠시 꺼져 있어요.' });
    expect(await checkUsage(check(), send)).toEqual({ ok: false, code: 'feature_disabled' });
  });

  it('선생님 몫이 찼으면 안내 문구와 함께 막는다', async () => {
    const send = reply(200, { ok: true, blocked: true, message: '12월 25일에 다시 열려요' });
    expect(await checkUsage(check('claude'), send))
      .toEqual({ ok: false, code: 'usage_limit_exceeded', message: '12월 25일에 다시 열려요' });
  });

  it('⚠️ 답이 없거나 실패하면 막는다(fail-closed)', async () => {
    expect(await checkUsage(check(), vi.fn(async () => null))).toEqual({ ok: false, code: 'provider_unavailable' });
    expect(await checkUsage(check(), reply(503, {}))).toEqual({ ok: false, code: 'provider_unavailable' });
    expect(await checkUsage(check(), reply(403, {}))).toEqual({ ok: false, code: 'access_denied' });
  });
});

describe('recordUsage', () => {
  const input = {
    userId: 'u', provider: 'openai' as const, feature: 'exam_print_ocr', model: 'm',
    usage: { inputTokens: 1, cachedInputTokens: 0, outputTokens: 2 }, status: 'completed' as const,
  };

  it('넣기 전 실패가 분명한 503 이면 한 번 더 보낸다', async () => {
    const send = vi.fn()
      .mockResolvedValueOnce({ status: 503, json: { code: 'provider_unavailable' } })
      .mockResolvedValueOnce({ status: 200, json: { ok: true } });
    expect(await recordUsage(input, send)).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0]).toMatchObject({ action: 'record', feature: 'exam_print_ocr', answeredModel: null });
  });

  it('⚠️ 끊김·시간 초과·다른 5xx 는 다시 보내지 않는다(이미 적혔을 수 있다)', async () => {
    for (const res of [null, { status: 504, json: null }, { status: 503, json: null }, { status: 500, json: {} }]) {
      const send = vi.fn(async () => res);
      expect(await recordUsage(input, send)).toBe(false);
      expect(send).toHaveBeenCalledTimes(1);
    }
  });

  it('본문이 잘못됐으면(400) 다시 보내지 않는다', async () => {
    const send = reply(400, {});
    expect(await recordUsage(input, send)).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('readUsageStatus', () => {
  it('모르는 회사·이상한 값은 버린다', async () => {
    const send = reply(200, {
      ok: true, counted: true,
      providers: [
        { provider: 'openai', percent: 42, blocked: false, resetsOn: '2027-01-02' },
        { provider: 'gemini', percent: 1 },
        { provider: 'claude', percent: 'x' },
      ],
    });
    expect(await readUsageStatus('u', send)).toEqual({
      counted: true, providers: [{ provider: 'openai', percent: 42, blocked: false, resetsOn: '2027-01-02' }],
    });
  });

  it('실패하면 null', async () => {
    expect(await readUsageStatus('u', reply(503, {}))).toBeNull();
  });
});
