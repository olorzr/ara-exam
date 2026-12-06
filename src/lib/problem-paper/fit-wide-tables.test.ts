import { afterEach, describe, expect, it, vi } from 'vitest';
import { fitWideTables, type MeasuredTable } from './fit-wide-tables';

/**
 * jsdom 은 배치를 못 한다 — 화면 폭을 손으로 준다. 표는 `zoom` 배율에 비례해 그려지되, 비율대로 줄지 않는
 * 몫(`fixed`, 선 같은 것)이 있다고 친다.
 */
function sizedParent(el: Element, width: number, scale = 1) {
  el.getBoundingClientRect = () => ({ width: width * scale } as DOMRect);
  Object.defineProperty(el, 'offsetWidth', { configurable: true, value: width });
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: width });
}
function sizedTable(el: HTMLElement, natural: number, fixed = 0, scale = 1) {
  el.getBoundingClientRect = () => {
    const zoom = Number(el.style.zoom || 1);
    return { width: ((natural - fixed) * zoom + fixed) * scale } as DOMRect;
  };
}

describe('fitWideTables', () => {
  it('자리보다 넓은 표만 줄이고, 들어가는 표는 그대로 둔다', () => {
    const root = document.createElement('div');
    root.innerHTML = '<div id="a"><table id="wide"></table></div><div id="b"><table id="fits"></table></div>';
    sizedParent(root.querySelector('#a')!, 280);
    sizedTable(root.querySelector<HTMLElement>('#wide')!, 560);
    sizedParent(root.querySelector('#b')!, 280);
    sizedTable(root.querySelector<HTMLElement>('#fits')!, 280);
    fitWideTables(root);
    const wide = root.querySelector<HTMLElement>('#wide')!;
    expect(wide.getBoundingClientRect().width).toBeLessThanOrEqual(280);
    expect(Number(wide.style.zoom)).toBeGreaterThan(0.48);
    expect(root.querySelector<HTMLElement>('#fits')!.style.zoom).toBe('');
  });

  /** 선처럼 비율대로 줄지 않는 몫이 있으면 한 번 계산한 배율로는 모자란다 — 다시 재어 더 좁힌다(9R 실측) */
  it('비율대로 줄지 않는 몫이 있어도 다시 재어 들어가게 한다', () => {
    const root = document.createElement('div');
    root.innerHTML = '<div id="a"><table id="t"></table></div>';
    sizedParent(root.querySelector('#a')!, 280);
    const table = root.querySelector<HTMLElement>('#t')!;
    sizedTable(table, 600, 120);
    fitWideTables(root);
    expect(table.getBoundingClientRect().width).toBeLessThanOrEqual(280.5);
  });

  /** 중철 미리보기는 낱장을 반으로 줄여 보인다 — 측정용 사본(배율 없음)과 같은 배율이 나와야 한다(코덱스 10R) */
  it('조상 배율이 걸려도 같은 배율을 얻는다', () => {
    const zoomOf = (scale: number) => {
      const root = document.createElement('div');
      root.innerHTML = '<blockquote id="a"><table id="t"></table></blockquote>';
      const box = root.querySelector<HTMLElement>('#a')!;
      box.style.padding = '0 10px';
      sizedParent(box, 300, scale);
      sizedTable(root.querySelector<HTMLElement>('#t')!, 560, 0, scale);
      fitWideTables(root);
      return Number(root.querySelector<HTMLElement>('#t')!.style.zoom);
    };
    expect(zoomOf(0.5)).toBeCloseTo(zoomOf(1), 6);
    expect(zoomOf(1)).toBeGreaterThan(0);
  });

  /** 중철 미리보기는 선의 픽셀 반올림이 달라 따로 재면 배율이 달라진다 — 낱장은 측정용 사본의 배율을 쓴다(코덱스 11R) */
  it('낱장은 측정용 사본이 구한 배율을 그대로 쓴다', () => {
    const measure = document.createElement('div');
    measure.className = 'a4-measure';
    measure.innerHTML = '<div id="a"><table id="t"></table></div>';
    sizedParent(measure.querySelector('#a')!, 280);
    sizedTable(measure.querySelector<HTMLElement>('#t')!, 560);
    const store = new Map<string, MeasuredTable[]>();
    fitWideTables(measure, '<table>열쇠-1</table>', store);
    const measured = measure.querySelector<HTMLElement>('#t')!.style.zoom;

    const sheet = document.createElement('div');
    sheet.innerHTML = '<div id="a"><table id="t"></table></div>';
    sizedParent(sheet.querySelector('#a')!, 280, 0.5);
    sizedTable(sheet.querySelector<HTMLElement>('#t')!, 560, 60, 0.5);
    fitWideTables(sheet, '<table>열쇠-1</table>', store);
    expect(sheet.querySelector<HTMLElement>('#t')!.style.zoom).toBe(measured);
    // 다른 문서(기억이 다름)는 그 배율을 물려받지 않고 스스로 잰다 — 줄여 보이는 낱장이라 값이 다르다
    const other = document.createElement('div');
    other.innerHTML = '<div id="a"><table id="t"></table></div>';
    sizedParent(other.querySelector('#a')!, 280, 0.5);
    sizedTable(other.querySelector<HTMLElement>('#t')!, 560, 60, 0.5);
    fitWideTables(other, '<table>열쇠-1</table>', new Map());
    expect(other.querySelector<HTMLElement>('#t')!.style.zoom).not.toBe(measured);
  });

  /** 줄여도 넘침 비율이 그대로인 표(나란히 표 격자의 말머리 등)는 끝없이 줄이지 않는다(코덱스 15R) */
  it('줄여도 나아지지 않으면 더 줄이지 않는다', () => {
    const root = document.createElement('div');
    root.innerHTML = '<div id="a"><table id="t"></table></div>';
    sizedParent(root.querySelector('#a')!, 280);
    const table = root.querySelector<HTMLElement>('#t')!;
    // 배율과 상관없이 늘 자리의 1.5배로 그려지는 표
    table.getBoundingClientRect = () => ({ width: 420 } as DOMRect);
    fitWideTables(root);
    expect(Number(table.style.zoom || 1)).toBeGreaterThan(0.6);
  });

  it('안쪽 표는 따로 줄이지 않는다 — 바깥 표와 함께 줄어 배율이 겹친다', () => {
    const root = document.createElement('div');
    root.innerHTML = '<div id="a"><table id="outer"><tbody><tr><td><table id="inner"></table></td></tr></tbody></table></div>';
    sizedParent(root.querySelector('#a')!, 100);
    sizedTable(root.querySelector<HTMLElement>('#outer')!, 200);
    sizedTable(root.querySelector<HTMLElement>('#inner')!, 180);
    fitWideTables(root);
    expect(root.querySelector<HTMLElement>('#outer')!.style.zoom).not.toBe('');
    expect(root.querySelector<HTMLElement>('#inner')!.style.zoom).toBe('');
  });

  it('다시 부르면 처음 폭으로 다시 잰다 — 이제 들어가면 배율을 걷는다', () => {
    const root = document.createElement('div');
    root.innerHTML = '<div id="a"><table id="t"></table></div>';
    sizedParent(root.querySelector('#a')!, 280);
    const table = root.querySelector<HTMLElement>('#t')!;
    sizedTable(table, 400);
    fitWideTables(root);
    sizedTable(table, 270);
    fitWideTables(root);
    expect(table.style.zoom).toBe('');
  });

  describe('칸 안 상자 말머리 몫', () => {
    afterEach(() => { vi.restoreAllMocks(); });

    /** 칸 안 〈보기〉 상자 하나 — 말머리의 계산된 모양을 손으로 준다(jsdom 은 `::before` 를 계산하지 않는다) */
    function boxedTable(label: Partial<CSSStyleDeclaration>, styleBox?: (box: HTMLElement) => void): HTMLElement {
      const root = document.createElement('div');
      root.innerHTML = '<div id="a"><table id="t"><tr><td><blockquote data-box="보기">글</blockquote></td></tr></table></div>';
      sizedParent(root.querySelector('#a')!, 280);
      sizedTable(root.querySelector<HTMLElement>('#t')!, 200);
      const box = root.querySelector<HTMLElement>('blockquote')!;
      sizedParent(box, 200);
      styleBox?.(box);
      const real = window.getComputedStyle.bind(window);
      vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
        if (el !== box || pseudo !== '::before') return real(el, pseudo);
        return { content: '"보기"', fontSize: '13px', fontWeight: '500', padding: '0px', fontFamily: '', ...label } as CSSStyleDeclaration;
      });
      // 잰 글자 폭 — 글자 사이를 벌렸으면 그만큼 넓다
      vi.spyOn(HTMLSpanElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLSpanElement) {
        return { width: this.style.letterSpacing === '6px' ? 90 : 60 } as DOMRect;
      });
      fitWideTables(root);
      return box;
    }

    it('왼쪽에 붙은 말머리는 그 거리를 양옆에 둔다 — 기본 디자인 그대로', () => {
      const box = boxedTable({ position: 'absolute', left: '8px', transform: 'matrix(1, 0, 0, 1, 0, -10)' });
      expect(box.style.minWidth).toBe('76px');
    });

    it('가운데 둔 말머리(수능형)는 상자 폭의 반인 left 를 더하지 않고, 벌린 글자 사이까지 잰다(코덱스 5R)', () => {
      const box = boxedTable({
        position: 'absolute', left: '100px', transform: 'matrix(1, 0, 0, 1, -45, -10)', letterSpacing: '6px',
      });
      expect(box.style.minWidth).toBe('90px');
    });

    it('상자 안 흐름에 둔 말머리(수능형 표 칸)는 상자 안쪽 여백·테두리까지 잡는다 — 최소 폭 상자에서 꺾이지 않게(코덱스 12·13R)', () => {
      const box = boxedTable({ position: 'static', left: 'auto', transform: 'none', letterSpacing: '6px' }, (el) => {
        el.style.setProperty('--pb-box-label-flow', '1');
        el.style.padding = '6px 14px 10px';
        el.style.borderLeft = '1.5px solid';
        el.style.borderRight = '1.5px solid';
      });
      expect(box.style.minWidth).toBe(`${90 + 14 * 2 + 3}px`);
    });

    it('흐름 안 말머리의 가로 여백도 센다 — 내신형은 왼쪽으로 5px 당긴다(코덱스 20R)', () => {
      const box = boxedTable({ position: 'static', left: '8px', transform: 'none', marginLeft: '-5px', letterSpacing: '6px' }, (el) => {
        el.style.setProperty('--pb-box-label-flow', '1');
        el.style.padding = '5px 12px 8px';
        el.style.borderLeft = '1px solid';
        el.style.borderRight = '1px solid';
      });
      expect(box.style.minWidth).toBe(`${90 + 12 * 2 + 2 - 5}px`);
    });

    it('흐름 표시를 물려받은 안쪽 상자도 말머리가 떠 있으면 예전처럼 잰다 — 〈보기〉 안 [A](코덱스 14R)', () => {
      const box = boxedTable({ position: 'absolute', left: '8px', transform: 'matrix(1, 0, 0, 1, 0, -10)' }, (el) => {
        el.style.setProperty('--pb-box-label-flow', '1');
        el.style.padding = '6px 14px 10px';
      });
      expect(box.style.minWidth).toBe('76px');
    });

    it('놓임새가 static 이어도 남은 left 는 예전처럼 양옆에 둔다 — 기본 (가) 말머리(코덱스 6R)', () => {
      const box = boxedTable({ position: 'static', left: '8px', transform: 'none' });
      expect(box.style.minWidth).toBe('76px');
    });
  });
});
