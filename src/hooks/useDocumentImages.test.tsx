import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { useDocumentImages } from './useDocumentImages';

let seen: ReturnType<typeof useDocumentImages>;
/** 그림 셋(둘은 같은 주소)을 담은 문서 */
function Doc({ round = 0, active = true }: { round?: number; active?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const result = useDocumentImages(ref, round, active, 1000);
  // eslint-disable-next-line react-hooks/globals
  seen = result;
  // eslint-disable-next-line @next/next/no-img-element
  return <div ref={ref}>{['a', 'a', 'b'].map((s, i) => <img key={i} src={`https://x/${s}.png`} alt="" />)}</div>;
}

/** 그림 하나가 왔다(폭 10) 또는 실패했다(폭 0) */
function finish(img: HTMLImageElement, width: number) {
  Object.defineProperty(img, 'complete', { value: true, configurable: true });
  Object.defineProperty(img, 'naturalWidth', { value: width, configurable: true });
  act(() => { img.dispatchEvent(new Event(width > 0 ? 'load' : 'error')); });
}
const frames = () => act(async () => { await vi.advanceTimersByTimeAsync(50); });

describe('useDocumentImages — 놓인 문서의 그림', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Object.defineProperty(HTMLImageElement.prototype, 'complete', { get: () => false, configurable: true });
  });
  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(HTMLImageElement.prototype, 'complete');
  });

  it('모두 온 뒤 다시 잴 틈을 두고 다 됐다고 한다 — 차례가 바뀌면 처음부터', async () => {
    const { container, rerender } = render(<Doc />);
    const images = [...container.querySelectorAll('img')];
    finish(images[0], 10);
    finish(images[1], 10);
    await frames();
    expect(seen.settled).toBe(false);
    finish(images[2], 10);
    expect(seen.settled).toBe(false);
    await frames();
    expect(seen).toMatchObject({ settled: true, failed: [] });
    expect(seen.settledNow()).toBe(true);
    const asked = seen.settledNow;
    act(() => { // 화면이 다시 그려지기 전에 물어도 닫혀 있다
      const cached = images[0].cloneNode() as HTMLImageElement; // 이미 받은 그림이라도 새 요소면 다시 본다(코덱스 r108)
      Object.defineProperty(cached, 'complete', { value: true });
      Object.defineProperty(cached, 'naturalWidth', { value: 10 });
      images[0].replaceWith(cached);
      expect(asked()).toBe(false);
    });
    container.querySelector('img')?.replaceWith(images[0]);
    await frames();
    expect(asked()).toBe(true);
    act(() => seen.recheck()); // 다시 보기를 청하면 새 결과가 올 때까지 닫는다(코덱스 r106)
    expect(seen.settled).toBe(false);
    await frames();
    expect(seen.settled).toBe(true);
    const moved = document.createElement('img'); // 쪽을 다시 나눠 그림 요소가 새로 생겼다
    await act(async () => { images[0].replaceWith(moved); });
    expect(seen.settled).toBe(false);
    finish(moved, 10);
    await frames();
    expect(seen.settled).toBe(true);
    // 되돌린다 — 이미 받은 그림으로 바뀌어도 다시 잴 때까지는 닫는다
    await act(async () => { moved.replaceWith(images[0]); });
    expect(seen.settled).toBe(false);
    await frames();
    expect(seen.settled).toBe(true);
    rerender(<Doc round={1} />);
    expect(seen.settled).toBe(false);
    await frames();
    expect(seen.settled).toBe(true);
    rerender(<Doc round={1} active={false} />);
    expect(seen.settled).toBe(false);
  });

  it('실패한 그림은 주소로 센다', () => {
    const { container } = render(<Doc />);
    const images = [...container.querySelectorAll('img')];
    finish(images[0], 0);
    finish(images[1], 0);
    expect(seen).toMatchObject({ settled: false, failed: ['https://x/a.png'] });
  });

  it('기한이 지나도 안 온 그림은 실패다 — 늦게라도 다 오면 푼다', async () => {
    const { container } = render(<Doc />);
    await act(async () => { await vi.advanceTimersByTimeAsync(1001); });
    expect(seen).toMatchObject({ settled: false, failed: ['https://x/a.png', 'https://x/b.png'] });
    // 다시 보거나 다른 그림이 늦게 와도 실패가 '기다리는 중' 으로 돌아가지 않는다 — [다시 시도]가 남는다
    act(() => seen.recheck());
    expect(seen.failed).toHaveLength(2);
    const images = [...container.querySelectorAll('img')];
    finish(images[2], 10);
    expect(seen.failed).toEqual(['https://x/a.png']);
    finish(images[0], 10);
    finish(images[1], 10);
    await frames();
    expect(seen).toMatchObject({ settled: true, failed: [] });
  });

  it('다 온 문서는 기한이 지나도 닫히지 않고, 그 뒤에 놓인 그림은 바로 실패로 센다(코덱스 r141)', async () => {
    const { container } = render(<Doc />);
    container.querySelectorAll('img').forEach((img) => finish(img, 10));
    await frames();
    expect(seen.settledNow()).toBe(true);
    act(() => { vi.advanceTimersByTime(950); }); // 기한만 막 지났다 — 새 프레임을 기다리지 않는다
    expect(seen.settled).toBe(true);
    expect(seen.settledNow()).toBe(true);
    const late = document.createElement('img');
    late.setAttribute('src', 'https://x/c.png');
    await act(async () => { container.querySelector('img')?.replaceWith(late); });
    expect(seen).toMatchObject({ settled: false, failed: ['https://x/c.png'] });
  });
});
