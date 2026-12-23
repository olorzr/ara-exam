import { describe, expect, it, vi } from 'vitest';
import type { AiCallResult } from '@/lib/ai/server/callTypes';
import type { UsageCheck } from '@/lib/ai/server/usageIntake';
import { PROOF_RUN, TRANSCRIBE_RUN } from './runs';
import { callStop, callWithUsage, checkStop, toCallRequest, type UsageDeps } from './usage';

const OWNER = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const CALL = { prompt: 'p', schemaName: 's', schema: { type: 'object' }, images: ['data:image/jpeg;base64,AA'] };
const USAGE = { inputTokens: 10, cachedInputTokens: 0, outputTokens: 5 };

function deps(check: UsageCheck, result: AiCallResult, order: string[] = []): UsageDeps {
  return {
    check: vi.fn(async () => { order.push('check'); return check; }),
    record: vi.fn(async () => { order.push('record'); return true; }),
    callers: {
      openai: vi.fn(async () => { order.push('openai'); return result; }),
      claude: vi.fn(async () => { order.push('claude'); return result; }),
    },
  };
}

describe('checkStop · callStop', () => {
  it('크레딧 90%·한도·스위치는 쉼, 직원이 아니면 취소, 창구에 못 닿으면 넘김', () => {
    expect(checkStop('auto_ingest_paused')).toBe('auto_ingest_paused');
    expect(checkStop('usage_limit_exceeded')).toBe('auto_ingest_paused');
    expect(checkStop('feature_disabled')).toBe('auto_ingest_paused');
    expect(checkStop('access_denied')).toBe('owner_left');
    expect(checkStop('provider_unavailable')).toBe('yield');
  });

  it('호출 실패 — 키·크레딧은 쉼, 취소는 넘김, 그 밖은 읽기 실패', () => {
    expect(callStop('academy_credit_exhausted')).toBe('auto_ingest_paused');
    expect(callStop('unauthorized')).toBe('auto_ingest_paused');
    expect(callStop('cancelled')).toBe('yield');
    expect(callStop('timeout')).toBe('read_failed');
    expect(callStop('invalid_output')).toBe('read_failed');
  });
});

describe('toCallRequest', () => {
  it('모델·노력·상한·시한은 실행 설정에서 온다', () => {
    expect(toCallRequest(TRANSCRIBE_RUN, CALL)).toMatchObject({
      model: 'gpt-6.1-terra', effort: 'high', maxOutputTokens: 64_000, timeoutMs: 450_000, prompt: 'p',
    });
  });
});

describe('callWithUsage', () => {
  it('확인 → 호출 → 기록 차례이고, 주인 계정·기능 이름·counted 로 적는다', async () => {
    const order: string[] = [];
    const d = deps({ ok: true, counted: true }, { ok: true, text: '{}', model: 'gpt-6.1-terra', usage: USAGE }, order);
    await expect(callWithUsage(TRANSCRIBE_RUN, OWNER, CALL, d)).resolves.toEqual({ ok: true, text: '{}' });
    expect(order).toEqual(['check', 'openai', 'record']);
    expect(d.check).toHaveBeenCalledWith({ userId: OWNER, provider: 'openai', feature: 'exam_bank_transcribe', model: 'gpt-6.1-terra' });
    expect(d.record).toHaveBeenCalledWith(expect.objectContaining({
      userId: OWNER, feature: 'exam_bank_transcribe', status: 'completed', counted: true, usage: USAGE,
    }));
  });

  it('확인이 막히면 부르지도 적지도 않는다', async () => {
    const d = deps({ ok: false, code: 'auto_ingest_paused', resetsOn: '2027-01-01' }, { ok: true, text: '', model: 'm', usage: USAGE });
    await expect(callWithUsage(PROOF_RUN, OWNER, CALL, d)).resolves.toEqual({ ok: false, stop: 'auto_ingest_paused', code: 'auto_ingest_paused' });
    expect(d.callers.claude).not.toHaveBeenCalled();
    expect(d.record).not.toHaveBeenCalled();
  });

  it('403 이면 owner_left', async () => {
    const d = deps({ ok: false, code: 'access_denied' }, { ok: true, text: '', model: 'm', usage: USAGE });
    await expect(callWithUsage(PROOF_RUN, OWNER, CALL, d)).resolves.toMatchObject({ stop: 'owner_left' });
  });

  it('실패해도 토큰을 썼으면 failed 로 적고, 클로드 단계는 클로드를 부른다', async () => {
    const d = deps({ ok: true }, { ok: false, code: 'timeout', model: 'claude-sonnet-5-5', usage: USAGE });
    await expect(callWithUsage(PROOF_RUN, OWNER, CALL, d)).resolves.toMatchObject({ ok: false, stop: 'read_failed' });
    expect(d.callers.claude).toHaveBeenCalled();
    expect(d.record).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed', feature: 'exam_bank_proof' }));
  });

  it('기록이 확인되지 않으면 결과에 recordFailed 를 단다(다시 보내지 않는다)', async () => {
    const d = deps({ ok: true }, { ok: true, text: 'x', model: 'm', usage: USAGE });
    d.record = vi.fn(async () => false);
    await expect(callWithUsage(TRANSCRIBE_RUN, OWNER, CALL, d)).resolves.toEqual({ ok: true, text: 'x', recordFailed: true });
    expect(d.record).toHaveBeenCalledTimes(1);
    const failed = deps({ ok: true }, { ok: false, code: 'timeout', model: 'm', usage: USAGE });
    failed.record = vi.fn(async () => false);
    await expect(callWithUsage(TRANSCRIBE_RUN, OWNER, CALL, failed)).resolves.toMatchObject({ ok: false, recordFailed: true });
  });

  it('한도 확인을 기다린 뒤 멈춤 표시가 섰으면 제공사를 부르지 않고 yield', async () => {
    const flag = { stop: false };
    const d = deps({ ok: true }, { ok: true, text: 'x', model: 'm', usage: USAGE });
    d.check = vi.fn(async () => { flag.stop = true; return { ok: true as const }; });
    await expect(callWithUsage(TRANSCRIBE_RUN, OWNER, CALL, d, () => flag.stop))
      .resolves.toEqual({ ok: false, stop: 'yield', code: 'cancelled' });
    expect(d.callers.openai).not.toHaveBeenCalled();
    expect(d.record).not.toHaveBeenCalled();
  });

  it('토큰이 없는 실패는 적지 않는다', async () => {
    const d = deps({ ok: true }, { ok: false, code: 'provider_unavailable', model: 'm', usage: null });
    await callWithUsage(TRANSCRIBE_RUN, OWNER, CALL, d);
    expect(d.record).not.toHaveBeenCalled();
  });
});
