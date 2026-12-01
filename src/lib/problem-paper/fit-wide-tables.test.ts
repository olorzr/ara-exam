import { describe, expect, it } from 'vitest';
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
});
