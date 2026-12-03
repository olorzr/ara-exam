import { readFileSync } from 'fs';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';

const css = readFileSync(path.join(__dirname, 'print-a4.css'), 'utf8');

describe('print-a4.css', () => {
  it('닫을 때까지 떠 있는 안내가 인쇄물에 찍히지 않는다', () => {
    const print = css.slice(css.indexOf('@media print'));
    expect(print).toMatch(/\[data-sonner-toaster\]\s*\{\s*display:\s*none !important;/);
  });
});

/**
 * 단 경계의 여백 — paginate 가 단 맨 위 블록의 `gapTop`, 단 마지막 블록의 `gapBottom` 을 안 세므로 그리는 쪽도
 * 같은 자리에서 0 이어야 잰 높이와 그린 높이가 맞는다(2026-12-04, 코덱스 1R). 답지 여백 규칙(problem-paper.css)을 이겨야 한다.
 */
describe('print-a4.css — 단 경계 여백', () => {
  const paperCss = readFileSync(path.join(__dirname, 'problem-paper.css'), 'utf8');
  let cleanup: (() => void) | null = null;
  afterEach(() => cleanup?.());

  function mount(html: string) {
    const style = document.createElement('style');
    style.textContent = paperCss + css;
    document.head.appendChild(style);
    const host = document.createElement('div');
    host.innerHTML = html;
    document.body.appendChild(host);
    cleanup = () => { style.remove(); host.remove(); };
    return (id: string) => getComputedStyle(host.querySelector(`#${id}`)!);
  }

  it('단의 첫 블록은 위 여백, 마지막 블록은 아래 여백을 그리지 않는다 — 가운데 블록은 그대로', () => {
    const style = mount(`
      <div class="pb-sheet"><div class="a4-col">
        <div class="a4-block"><div class="pb-key-band--after-grid" data-gap-top id="top-first"></div>
          <div class="pb-key-exp" data-gap-bottom id="bottom-first"></div></div>
        <div class="a4-block"><div class="pb-key-band--after-grid" data-gap-top id="top-mid"></div>
          <div class="pb-key-exp" data-gap-bottom id="bottom-mid"></div></div>
        <div class="a4-block"><div class="pb-key-exp" data-gap-bottom id="bottom-last"></div></div>
      </div></div>`);
    expect(style('top-first').paddingTop).toBe('0px');
    expect(style('top-mid').paddingTop).toBe('18px');
    expect(style('bottom-first').paddingBottom).toBe('16px');
    expect(style('bottom-mid').paddingBottom).toBe('16px');
    expect(style('bottom-last').paddingBottom).toBe('0px');
  });

  it('단 머리글 뒤의 첫 블록도 단 맨 위다', () => {
    const style = mount(`
      <div class="a4-col"><div class="a4-col__header"></div>
        <div class="a4-block"><div class="pb-key-band--after-grid" data-gap-top id="after-header"></div></div>
        <div class="a4-block"></div>
      </div>`);
    expect(style('after-header').paddingTop).toBe('0px');
  });

  it('측정 컨테이너(.a4-col 이 아님)에서는 여백을 그대로 잰다', () => {
    const style = mount(`
      <div class="a4-measure"><div class="a4-block">
        <div class="pb-key-band--after-grid" data-gap-top id="measure-top"></div>
        <div class="pb-key-exp" data-gap-bottom id="measure-bottom"></div></div></div>`);
    expect(style('measure-top').paddingTop).toBe('18px');
    expect(style('measure-bottom').paddingBottom).toBe('16px');
  });
});
