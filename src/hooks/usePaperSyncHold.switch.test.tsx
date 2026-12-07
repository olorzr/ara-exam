// 문제지를 A → B 로 옮기는 커밋과 그 수동 효과 사이에 끝난 A 의 늦은 상태 답이 B 를 붙들지 않는다(코덱스 97R).
// act 안에서는 수동 효과가 커밋과 함께 몰아서 돌아 이 틈이 생기지 않는다 — 그래서 act 밖에서 진짜 스케줄러로 돌린다
// (printUnmountGap.test.tsx 와 같은 수법).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startTransition, useLayoutEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const editStates = vi.fn();
vi.mock('@/lib/problem-paper/paper-edit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/problem-paper/paper-edit')>()),
  fetchPaperEditStates: (ids: string[], signal?: AbortSignal) => editStates(ids, signal),
}));

const { usePaperSyncHold } = await import('./usePaperSyncHold');
const { PAPER_REVISION_GONE } = await import('./usePaperRevisionWatch');

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const STATE = { reason: null, inBook: false, pending: false, frozen: false, workbook: false, paperRevision: 'vB' };

let root: Root;
const grip: { show: (id: string) => void } = { show: () => {} };
let prevAct: unknown;

/** B 가 커밋되는 **안에서**(레이아웃 효과) onCommit 을 부른다 — 그 뒤 마이크로태스크가 수동 효과보다 먼저 돈다 */
function CommitHook({ id, onCommit }: { id: string; onCommit: (id: string) => void }) {
  useLayoutEffect(() => { onCommit(id); }, [id, onCommit]);
  return null;
}

function Viewer({ id, onRevision }: { id: string; onRevision: (r: string) => void }) {
  usePaperSyncHold(id, true, onRevision);
  return null;
}

beforeEach(() => {
  const g = globalThis as { IS_REACT_ACT_ENVIRONMENT?: unknown };
  prevAct = g.IS_REACT_ACT_ENVIRONMENT;
  g.IS_REACT_ACT_ENVIRONMENT = false;
  root = createRoot(document.createElement('div'));
  editStates.mockReset();
});

afterEach(() => {
  root.unmount();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: unknown }).IS_REACT_ACT_ENVIRONMENT = prevAct;
});

describe('usePaperSyncHold — 문제지를 옮기는 틈(코덱스 97R)', () => {
  it('B 의 커밋 중에 끝난 A 의 \'지워짐\' 답은 판 감시에 알리지 않는다', async () => {
    let finishA: (v: Map<string, unknown>) => void = () => {};
    editStates.mockImplementation((ids: string[]) => (ids[0] === 'pA'
      ? new Promise((r) => { finishA = r; })
      : Promise.resolve(new Map([['pB', STATE]]))));
    const onRevision = vi.fn();
    const onCommit = (id: string) => { if (id === 'pB') finishA(new Map()); };   // A 가 빠진 답 = 지워짐
    function Host() {
      const [id, setId] = useState('pA');
      useLayoutEffect(() => { grip.show = (next) => startTransition(() => setId(next)); });
      return <><Viewer id={id} onRevision={onRevision} /><CommitHook id={id} onCommit={onCommit} /></>;
    }
    root.render(<Host />);
    await tick();
    expect(editStates).toHaveBeenCalledWith(['pA'], expect.anything());
    grip.show('pB');
    await tick(100);
    expect(onRevision).not.toHaveBeenCalledWith(PAPER_REVISION_GONE);
    expect(onRevision).toHaveBeenCalledWith('vB');
  });
});
