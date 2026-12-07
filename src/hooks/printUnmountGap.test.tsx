// 화면 전환(전환 우선순위 커밋)과 그 효과 정리 사이에 끝난 확인·기다림이 떠난 화면에서 인쇄하지 않는다(코덱스 75R).
// act 안에서는 효과 정리가 커밋과 함께 몰아서 돌아 이 틈이 생기지 않는다 — 그래서 act 밖에서 진짜 스케줄러로 돌린다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startTransition, useLayoutEffect, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useCheckedPrint } from './useCheckedPrint';
import { usePaperPrintSoon, type PaperPrintSoon } from './usePaperPrintSoon';

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

/** 떼어지는 커밋 **안에서**(레이아웃 정리) onLeave 를 부른다 — 그 뒤 마이크로태스크가 효과 정리보다 먼저 돈다 */
function LeaveHook({ onLeave }: { onLeave: () => void }) {
  useLayoutEffect(() => () => onLeave(), [onLeave]);
  return null;
}

let root: Root;
/** 바깥에서 부를 손잡이 — 컴포넌트 안에서는 바깥 변수를 다시 대입하지 않고 속성만 바꾼다 */
const grip: {
  hide: () => void;
  run?: (g: (n: number) => void) => Promise<void>;
  soon?: PaperPrintSoon;
} = { hide: () => {} };
let prevAct: unknown;

function Host({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(true);
  useLayoutEffect(() => { grip.hide = () => startTransition(() => setShown(false)); });
  return shown ? <>{children}</> : <p>목록</p>;
}

beforeEach(() => {
  const g = globalThis as { IS_REACT_ACT_ENVIRONMENT?: unknown };
  prevAct = g.IS_REACT_ACT_ENVIRONMENT;
  g.IS_REACT_ACT_ENVIRONMENT = false;
  root = createRoot(document.createElement('div'));
});

afterEach(() => {
  root.unmount();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: unknown }).IS_REACT_ACT_ENVIRONMENT = prevAct;
  vi.restoreAllMocks();
});

describe('떠나는 커밋과 효과 정리 사이(코덱스 75R)', () => {
  it('인쇄 직전 확인이 그 틈에 끝나도 go 를 부르지 않는다', async () => {
    let resolve: (v: boolean) => void = () => {};
    const check = () => new Promise<boolean>((r) => { resolve = r; });
    const go = vi.fn();
    function Printer() {
      const { run } = useCheckedPrint(check, 0, 'p1:r1');
      useLayoutEffect(() => { grip.run = run; });
      return null;
    }
    root.render(<Host><Printer /><LeaveHook onLeave={() => resolve(false)} /></Host>);
    await tick();
    const pending = grip.run!(go);
    grip.hide();
    await tick(100);
    await pending;
    expect(go).not.toHaveBeenCalled();
  });

  it('미뤄진 인쇄가 그 틈에 읽기 기다림을 끝내도 window.print 를 부르지 않는다', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    let resolve: (v: boolean) => void = () => {};
    let busy = true;
    const settler = {
      settle: () => (busy ? new Promise<boolean>((r) => { resolve = (v) => { busy = false; r(v); }; }) : Promise.resolve(false)),
      mark: () => 0,
      pending: () => busy,
    };
    const box = <T,>(current: T) => ({ current });
    const refs = {
      checkGen: box(1), mode: box('problems'), prints: box(true), scope: box('p1:r1'),
      passedGen: box(1), passedMark: box(0), passedMode: box('problems'),
    };
    function Printer() {
      const soon = usePaperPrintSoon(refs, () => false, () => [settler]);
      useLayoutEffect(() => { grip.soon = soon; });
      return null;
    }
    root.render(<Host><Printer /><LeaveHook onLeave={() => resolve(false)} /></Host>);
    await tick();
    grip.soon!.printSoon();
    await tick(); // 타이머가 돌아 읽기를 기다리기 시작한다
    grip.hide();
    await tick(100);
    expect(print).not.toHaveBeenCalled();
  });
});
