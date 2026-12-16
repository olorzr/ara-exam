import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeadlineError, withDeadline } from './with-deadline';

describe('withDeadline', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('기한 안에 끝나면 그 값·그 오류를 그대로 준다', async () => {
    await expect(withDeadline(100, async () => 7)).resolves.toBe(7);
    await expect(withDeadline(100, async () => { throw new Error('x'); })).rejects.toThrow('x');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('신호를 무시하고 멈춘 일도 기한에 끝내고 요청을 끊는다', async () => {
    let signal: AbortSignal | undefined;
    const waiting = withDeadline(100, (s) => { signal = s; return new Promise<never>(() => {}); });
    const done = expect(waiting).rejects.toBeInstanceOf(DeadlineError);
    await vi.advanceTimersByTimeAsync(100);
    await done;
    expect(signal?.aborted).toBe(true);
  });
});
