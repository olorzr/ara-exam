import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { locationKeyOf, useLeavingPage } from './useLeavingPage';

const onAway = vi.fn();
let root: HTMLDivElement;

/** 링크를 만들어 누른다 — 실제 이동은 막는다 */
function clickLink(href: string, attrs: Record<string, string> = {}, init: MouseEventInit = {}, inside = false) {
  const link = document.createElement('a');
  link.href = href;
  for (const [k, v] of Object.entries(attrs)) link.setAttribute(k, v);
  link.addEventListener('click', (e) => e.preventDefault());
  (inside ? root : document.body).append(link);
  act(() => { link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init })); });
}
const render = () => renderHook(({ key }) => useLeavingPage({ current: root }, onAway, key), { initialProps: { key: 'a' } });

beforeEach(() => {
  onAway.mockClear();
  root = document.createElement('div');
  document.body.append(root);
});
afterEach(() => { document.body.innerHTML = ''; });

describe('locationKeyOf', () => {
  it('빈 값 쿼리와 쿼리 없음을 가르고, 같은 뜻의 다른 글자는 같게 본다(코덱스 r91)', () => {
    expect(locationKeyOf('/a', '?set=')).not.toBe(locationKeyOf('/a', ''));
    expect(locationKeyOf('/a', '?q=%20')).toBe(locationKeyOf('/a', new URLSearchParams('q=+')));
  });
});

describe('useLeavingPage', () => {
  it('다른 화면 링크를 누르면 주소가 바뀔 때까지 떠나는 중이다', () => {
    const { result, rerender } = render();
    clickLink('/problems/papers');
    expect(result.current.away).toBe(true);
    expect(onAway).toHaveBeenCalledTimes(1);
    rerender({ key: 'b' });
    expect(result.current.away).toBe(false);
  });

  it('화면 안의 링크도 같고, 이 화면에서 다시 고르면 풀린다', () => {
    const { result } = render();
    clickLink('/problems/papers/1', {}, {}, true);
    expect(result.current.away).toBe(true);
    act(() => result.current.stay());
    expect(result.current.away).toBe(false);
  });

  it('떠나다가 지금 주소의 링크를 누르면 풀리고, 새 탭 링크로는 풀리지 않는다(코덱스 r90)', () => {
    const { result } = render();
    clickLink('/problems/papers');
    clickLink('/problems/concepts', { target: '_blank' });
    expect(result.current.away).toBe(true);
    clickLink(`${window.location.pathname}${window.location.search}`);
    expect(result.current.away).toBe(false);
    expect(onAway).toHaveBeenCalledTimes(2);
  });

  it('새 탭·내려받기·같은 주소는 떠나는 것이 아니다', () => {
    const { result } = render();
    clickLink('/problems/papers', { target: '_blank' });
    clickLink('/problems/papers', {}, { metaKey: true });
    clickLink('/a.pdf', { download: '' });
    // 화면이 그대로라 뽑은 회차를 여는 일도 막지 않는다(코덱스 r115)
    expect(onAway).not.toHaveBeenCalled();
    clickLink(`${window.location.pathname}${window.location.search}#top`);
    expect(result.current.away).toBe(false);
  });

  it('떠나다가 뒤로·앞으로 가기로 지금 주소에 돌아오면 풀린다(코덱스 r134)', () => {
    const { result, rerender } = render();
    rerender({ key: locationKeyOf(window.location.pathname, window.location.search) });
    clickLink('/problems/papers');
    expect(result.current.away).toBe(true);
    act(() => { window.dispatchEvent(new PopStateEvent('popstate')); });
    expect(result.current.away).toBe(false);
  });

  it('뒤로·앞으로 가면 알린다 — 주소가 처음 값으로 돌아와도(코덱스 r133)', () => {
    const { result, unmount } = render();
    act(() => { window.dispatchEvent(new PopStateEvent('popstate')); });
    expect(onAway).toHaveBeenCalledTimes(1);
    // 적용된 주소와 다르면 떠나는 중이다
    expect(result.current.away).toBe(true);
    unmount();
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(onAway).toHaveBeenCalledTimes(1);
  });

  it('화면 밖 단추는 알리기만 하고, 화면 안 단추는 알리지 않는다', () => {
    const { result } = render();
    const outside = document.createElement('button');
    const inside = document.createElement('button');
    document.body.append(outside);
    root.append(inside);
    act(() => inside.click());
    expect(onAway).not.toHaveBeenCalled();
    act(() => outside.click());
    expect(onAway).toHaveBeenCalledTimes(1);
    expect(result.current.away).toBe(false);
  });
});
