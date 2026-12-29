import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { withVisibleDeadline } from './visible-deadline';
import { DeadlineError } from './with-deadline';

const visibility = vi.spyOn(document, 'visibilityState', 'get');
beforeEach(() => { vi.useFakeTimers(); visibility.mockReturnValue('visible'); });
afterEach(() => vi.useRealTimers());

it('끝난 일의 값을 돌려주고 타이머를 걷는다', async () => {
  await expect(withVisibleDeadline(3_000, Promise.resolve(7))).resolves.toBe(7);
  expect(vi.getTimerCount()).toBe(0);
});

it('가려진 동안은 세지 않고, 보이는 채로 기한을 넘기면 던진다', async () => {
  visibility.mockReturnValue('hidden');
  const failed = vi.fn();
  withVisibleDeadline(3_000, new Promise(() => undefined)).catch(failed);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(failed).not.toHaveBeenCalled();
  visibility.mockReturnValue('visible');
  await vi.advanceTimersByTimeAsync(3_000);
  expect(failed).toHaveBeenCalledWith(expect.any(DeadlineError));
});
