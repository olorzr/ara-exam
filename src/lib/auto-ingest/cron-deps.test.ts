// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { ExamSchemaClient } from '@/lib/supabase';
import { buildCronDeps, notifyEnv } from './cron-deps';

function fakeAdmin() {
  return { admin: { from: () => ({}), storage: { from: () => ({}) } } as unknown as ExamSchemaClient };
}

describe('notifyEnv', () => {
  it('ARA_SYSTEM_URL 이 먼저, 없으면 인테이크 주소', () => {
    expect(notifyEnv({ ARA_SYSTEM_URL: 'a', ARA_SYSTEM_INTAKE_URL: 'b', ARA_SYSTEM_INTAKE_SECRET: 's' }))
      .toEqual({ baseUrl: 'a', secret: 's' });
    expect(notifyEnv({ ARA_SYSTEM_INTAKE_URL: 'b' })).toEqual({ baseUrl: 'b', secret: null });
  });
});

describe('buildCronDeps', () => {
  it('알림 설정이 없으면 notify 가 null(크론이 집지 않는다), 있으면 함수', () => {
    const deps = buildCronDeps(fakeAdmin().admin, { baseUrl: null, secret: null });
    expect(deps.notify).toBeNull();
    expect(buildCronDeps(fakeAdmin().admin, { baseUrl: 'http://a', secret: null }).notify).toBeNull();
    expect(typeof buildCronDeps(fakeAdmin().admin, { baseUrl: 'http://a', secret: 's' }).notify).toBe('function');
    expect(typeof deps.assets.bank.put).toBe('function');
    expect(typeof deps.assets.photos.download).toBe('function');
  });
});
