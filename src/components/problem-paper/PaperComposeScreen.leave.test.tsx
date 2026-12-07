// 저장·성적 등록을 기다리는 사이 화면을 떠나면, 늦게 끝난 저장이 새 문제지 화면으로 끌고 가지 않는다(코덱스 75R)
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, render } from '@testing-library/react';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/hooks/usePaperComposer', () => ({ usePaperComposer: () => ({}) }));
let finish: (id: string | null) => void = () => {};
vi.mock('@/hooks/usePaperCreateSave', () => ({
  usePaperCreateSave: () => ({ saving: false, save: () => new Promise<string | null>((r) => { finish = r; }) }),
}));
let onSave: () => Promise<void> = async () => {};
vi.mock('@/components/problem-paper/PaperComposeBody', () => ({
  default: (p: { onSave: () => Promise<void> }) => { onSave = p.onSave; return null; },
}));

const { default: PaperComposeScreen } = await import('./PaperComposeScreen');

describe('PaperComposeScreen — 저장 뒤 이동(코덱스 75R)', () => {
  beforeEach(() => { push.mockReset(); });

  it('기다리는 사이 떠났으면 이동하지 않는다', async () => {
    const view = render(<PaperComposeScreen />);
    const saving = onSave();
    view.unmount();
    await act(async () => { finish('p1'); await saving; });
    expect(push).not.toHaveBeenCalled();
  });

  it('화면에 있으면 새 문제지로 간다(대조)', async () => {
    render(<PaperComposeScreen />);
    const saving = onSave();
    await act(async () => { finish('p1'); await saving; });
    expect(push).toHaveBeenCalledWith('/problems/papers/p1');
  });
});
