// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiCallResult } from '@/lib/ai/server/callTypes';

const events: string[] = [];
const afterTasks: Array<() => unknown> = [];
let resolveCall: (r: AiCallResult) => void = () => undefined;
let resolveRecord: (ok: boolean) => void = () => undefined;

vi.mock('next/server', async importOriginal => {
  const real = await importOriginal<typeof import('next/server')>();
  return { ...real, after: (task: () => unknown) => { events.push('after'); afterTasks.push(task); } };
});
vi.mock('@/lib/require-session', () => ({
  requireSession: async () => ({ ok: true, user: { id: 'u1' } }),
}));
vi.mock('@/lib/ai/flags', () => ({ isFeatureEnabled: () => true }));
vi.mock('@/lib/ai/server/usageIntake', () => ({
  checkUsage: async () => ({ ok: true, counted: true }),
  recordUsage: (input: { counted?: boolean }) => {
    events.push(`record:${String(input.counted)}`);
    return new Promise<boolean>(resolve => { resolveRecord = resolve; });
  },
}));
const pending = (): Promise<AiCallResult> => {
  events.push('call');
  return new Promise<AiCallResult>(resolve => { resolveCall = resolve; });
};
vi.mock('@/lib/ai/server/anthropic', () => ({ callClaude: pending }));
vi.mock('@/lib/ai/server/openai', () => ({ callOpenAi: pending }));

const { POST } = await import('./route');

const usage = { inputTokens: 1, cachedInputTokens: 0, outputTokens: 2 };
const request = () => new Request('http://x/api/ai/draft', {
  method: 'POST', body: JSON.stringify({ task: 'concept_pick', prompt: 'p' }),
}) as unknown as Parameters<typeof POST>[0];
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('POST /api/ai/draft — 사용량 기록 차례', () => {
  beforeEach(() => { events.length = 0; afterTasks.length = 0; });

  it('기록 작업은 제공사 답을 기다리기 전에 after 에 걸린다(취소로 끊겨도 돈다)', async () => {
    const res = POST(request());
    await flush();
    expect(events).toEqual(['call', 'after']);
    resolveCall({ ok: true, text: '{}', model: 'm', usage });
    await flush();
    resolveRecord(true);
    expect((await res).status).toBe(200);
  });

  it('기록이 끝난 뒤에야 응답한다 — 다음 check 가 그 사용량을 본다', async () => {
    let answered = false;
    const res = POST(request()).then(r => { answered = true; return r; });
    await flush();
    resolveCall({ ok: true, text: '{"a":1}', model: 'm', usage });
    await flush();
    expect(events).toContain('record:true');
    expect(answered).toBe(false);
    resolveRecord(true);
    const done = await res;
    expect(await done.json()).toEqual({ raw: '{"a":1}', model: 'm' });
    // after 에 건 작업은 같은 약속이라 기록을 두 번 보내지 않는다
    await Promise.all(afterTasks.map(task => task()));
    expect(events.filter(e => e.startsWith('record')).length).toBe(1);
  });

  it('쓴 토큰이 없으면 기록하지 않고 바로 실패를 돌려준다', async () => {
    const res = POST(request());
    await flush();
    resolveCall({ ok: false, code: 'provider_unavailable', model: 'm', usage: null });
    expect((await res).status).toBe(503);
    expect(events.some(e => e.startsWith('record'))).toBe(false);
  });
});
