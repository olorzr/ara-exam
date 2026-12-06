import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import A4Document from './A4Document';
import { A4_HEIGHT_PX, CAPACITY_SAFETY_PX, PAGE_PAD_BOTTOM, PAGE_PAD_TOP } from '@/lib/print/constants';

const DEFAULT_FOOTER_H = 20;
const CUSTOM_FOOTER_H = 220;
const HEADER_H = 40;
const BLOCK_H = 200;

/** jsdom 은 레이아웃을 하지 않는다 — 요소 자신이나 자손의 data-h 를 높이로 돌려준다 */
beforeAll(() => {
  Object.defineProperty(Element.prototype, 'getBoundingClientRect', {
    configurable: true,
    value(this: Element) {
      const own = (this as HTMLElement).dataset?.h;
      const nested = this.querySelector<HTMLElement>('[data-h]')?.dataset.h;
      // 기본 바닥글은 컴포넌트가 직접 그려 data-h 를 심을 수 없다
      const fallback = this.matches?.('[data-measure="footer"]') ? String(DEFAULT_FOOTER_H) : undefined;
      const height = Number(own ?? nested ?? fallback ?? 0);
      return { height, width: 0, top: 0, left: 0, right: 0, bottom: height, x: 0, y: 0, toJSON: () => ({}) };
    },
  });
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

function blocks(count: number) {
  return Array.from({ length: count }, (_, i) => <div key={i} data-h={BLOCK_H}>문항 {i + 1}</div>);
}

const header = <div data-h={HEADER_H}>머리</div>;

function sheets(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>('.a4-stack .a4-sheet'));
}

/** 한 쪽에 드는 블록 수 — 바닥글 높이가 용량을 정한다 */
function perPage(footerHeight: number): number {
  const body = A4_HEIGHT_PX - PAGE_PAD_TOP - PAGE_PAD_BOTTOM - footerHeight - HEADER_H;
  return Math.floor((body - CAPACITY_SAFETY_PX) / BLOCK_H);
}

describe('A4Document — 갈아 끼우는 바닥글(footer)', () => {
  const footer = (page: number, total: number) => (
    <div className="my-footer" data-h={CUSTOM_FOOTER_H}>{total}쪽 중 {page}쪽</div>
  );

  it('안 주면 예전 바닥글 그대로다', () => {
    const { container } = render(
      <A4Document blocks={blocks(2)} firstPageHeader={header} laterPageHeader={header} />,
    );
    const [sheet] = sheets(container);
    expect(sheet.querySelector('.a4-footer')).not.toBeNull();
    expect(sheet.querySelector('.a4-footer__page')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('1 / 1');
    expect(container.querySelector('[data-measure="footer"] .a4-footer')).not.toBeNull();
  });

  it('주면 낱장마다 그 쪽 번호로 그리고 기본 바닥글은 그리지 않는다', () => {
    const count = perPage(CUSTOM_FOOTER_H) * 2 + 1;
    const { container } = render(
      <A4Document blocks={blocks(count)} firstPageHeader={header} laterPageHeader={header} footer={footer} />,
    );
    const all = sheets(container);
    expect(all).toHaveLength(3);
    expect(all.map((sheet) => sheet.querySelector('.my-footer')?.textContent)).toEqual([
      '3쪽 중 1쪽', '3쪽 중 2쪽', '3쪽 중 3쪽',
    ]);
    expect(container.querySelector('.a4-stack .a4-footer')).toBeNull();
  });

  it('측정 사본도 같은 바닥글을 (1, 1) 로 그린다 — 잰 높이가 본문 용량을 정한다', () => {
    const spy = vi.fn(footer);
    const count = perPage(DEFAULT_FOOTER_H);
    // 기본 바닥글(20px)이면 한 쪽에 드는 수 — 큰 바닥글(220px)이면 한 블록이 다음 쪽으로 넘어가야 한다
    expect(perPage(CUSTOM_FOOTER_H)).toBeLessThan(count);
    const { container } = render(
      <A4Document blocks={blocks(count)} firstPageHeader={header} laterPageHeader={header} footer={spy} />,
    );
    expect(container.querySelector('[data-measure="footer"] .my-footer')?.textContent).toBe('1쪽 중 1쪽');
    expect(container.querySelector('[data-measure="footer"] .a4-footer')).toBeNull();
    expect(spy).toHaveBeenCalledWith(1, 1);
    expect(sheets(container)).toHaveLength(2);
  });

  it('바닥글은 낱장의 본문 뒤, 낱장의 직계 자식이다 — 측정 사본과 같은 마크업', () => {
    const { container } = render(
      <A4Document blocks={blocks(1)} firstPageHeader={header} footer={footer} />,
    );
    const [sheet] = sheets(container);
    const last = sheet.lastElementChild as HTMLElement;
    expect(last.className).toBe('my-footer');
    expect(last.previousElementSibling?.className).toBe('a4-sheet__body');
    const measured = container.querySelector('[data-measure="footer"]')!.innerHTML;
    expect(measured).toBe(last.outerHTML);
  });
});
