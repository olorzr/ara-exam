import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PENDING_TTL_MS, clearPending, hasPending, loadPending, prunePending, savePending } from './pending-store';

const mem = new Map<string, string>();
const fake = {
  get length() { return mem.size; },
  key: (i: number) => [...mem.keys()][i] ?? null,
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => { mem.set(k, v); },
  removeItem: (k: string) => { mem.delete(k); },
};
let original: PropertyDescriptor | undefined;
beforeEach(() => {
  mem.clear();
  original = Object.getOwnPropertyDescriptor(window, 'localStorage');
  Object.defineProperty(window, 'localStorage', { configurable: true, value: fake });
});
afterEach(() => {
  vi.useRealTimers();
  if (original) Object.defineProperty(window, 'localStorage', original);
});

const entry = (requestId: string, note: string) => ({ input: { category: 'answer' as const, note, requestId }, userId: 'u1' });

describe('pending-store', () => {
  it('요청 번호마다 한 칸 — 두 탭이 같은 대상에 남겨도 덮지 않고, 확정된 것만 지운다', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    savePending('u1:p:a', entry('r1', '첫 탭'));
    vi.setSystemTime(2_000);
    savePending('u1:p:a', entry('r2', '둘째 탭'));
    expect(loadPending('u1:p:a')?.input.requestId).toBe('r1'); // 먼저 끊긴 것부터
    clearPending('u1:p:a', 'r1');
    expect(loadPending('u1:p:a')?.input.requestId).toBe('r2');
    expect(hasPending('u1:p:a', 'r2')).toBe(true);
    expect(loadPending('u2:p:a')).toBeNull(); // 다른 계정은 못 본다
  });

  it('기한 지난 칸은 읽지 않고, 정리하면 지운다(다른 대상의 칸까지)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    savePending('u1:p:old', entry('r-old', '오래된'));
    vi.setSystemTime(PENDING_TTL_MS + 1);
    savePending('u1:p:new', entry('r-new', '새것'));
    expect(loadPending('u1:p:old')).toBeNull();
    prunePending();
    expect([...mem.keys()]).toEqual(['ara-report-pending:u1:p:new:r-new']);
  });
});
