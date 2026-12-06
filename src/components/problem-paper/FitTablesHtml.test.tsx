import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isLookFallbackFace } from '@/lib/problem-paper/paper-look';
import FitTablesHtml, { FitTableScope } from './FitTablesHtml';

/** 표 맞추기 횟수만 센다 — 실제 맞추기는 fit-wide-tables.test 가 본다 */
const fits = vi.hoisted(() => ({ count: 0 }));
vi.mock('@/lib/problem-paper/fit-wide-tables', () => ({
  fitWideTables: () => { fits.count += 1; },
  isMeasureCopy: () => true,
}));

const TABLE = '<table><tbody><tr><td>칸</td></tr></tbody></table>';

afterEach(() => {
  Reflect.deleteProperty(document, 'fonts');
  vi.useRealTimers();
  fits.count = 0;
});

describe('FitTablesHtml — 감싼 문서가 고른 글꼴만 보기(코덱스 12R)', () => {
  it('대체 글꼴 답지는 옛한글 글꼴이 오면 다시 맞춘다 — 화면의 Pretendard 가 멈춰 있어도', async () => {
    vi.useFakeTimers();
    const yet = { status: 'loading', family: 'Nanum Myeongjo YetHangul' };
    const faces = [{ status: 'loading', family: 'Pretendard Variable' }, yet];
    const fonts = Object.assign(new EventTarget(), {
      status: 'loading', ready: new Promise<void>(() => {}), forEach: (cb: (f: unknown) => void) => faces.forEach(cb),
    });
    Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });

    const counts = { filtered: 0, all: 0 };
    const filtered = render(<FitTableScope fontFilter={isLookFallbackFace}><FitTablesHtml html={TABLE} /></FitTableScope>);
    counts.filtered = fits.count;
    const all = render(<FitTableScope><FitTablesHtml html={TABLE} /></FitTableScope>);
    counts.all = fits.count - counts.filtered;
    expect(counts).toEqual({ filtered: 1, all: 1 });

    fits.count = 0;
    yet.status = 'loaded';
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    // 고른 글꼴(옛한글)이 와서 대체 글꼴 답지만 다시 맞췄다 — 전부 보는 답지는 Pretendard 를 기다린다
    expect(fits.count).toBe(1);
    filtered.unmount();
    all.unmount();
  });
});
