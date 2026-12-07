import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useState } from 'react';
import type { OmrCardOption } from '@/lib/problem-paper/omr-card-advice';
import type { OmrKeyPlan } from '@/lib/problem-paper/omr-payload';
import type { PaperSettings } from '@/types/problem-bank';

const fetchOmrCardOptions = vi.fn();
vi.mock('@/lib/problem-paper/omr-cards', () => ({ fetchOmrCardOptions: () => fetchOmrCardOptions() }));

const { useOmrCardChoice, OMR_CARD_BLOCK_LOADING, OMR_CARD_BLOCK_STALE } = await import('./useOmrCardChoice');
const { requestOmrCardListReload } = await import('@/lib/problem-paper/omr-card-refresh');

const opt = (n: number, advisable = true): OmrCardOption => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, name: advisable ? `객관식 ${n}` : '객관식 90 (A)', perSheet: n, advisable,
});
const C20 = opt(20);
const C30 = opt(30);
const C45 = opt(45);
const LEGACY = { ...opt(90, false), id: '00000000-0000-4000-8000-0000000000a0' };
const OPTIONS = [C20, C30, C45, LEGACY];

const planOf = (last: number): OmrKeyPlan => ({
  items: [], blockers: [], subjectiveNos: [], multiNos: [], objectiveCount: last, lastObjectiveNo: last,
});

const BASE: PaperSettings = { columns: 2, showScore: false, showSource: true, omr: true };

function setup(initial: PaperSettings, last: number, editing = false, saved: PaperSettings['omrCard'] = initial.omrCard) {
  return renderHook(({ lastNo }) => {
    const [settings, setSettings] = useState(initial);
    const choice = useOmrCardChoice({ settings, setSettings, plan: planOf(lastNo), editing, saved });
    return { settings, choice };
  }, { initialProps: { lastNo: last } });
}

beforeEach(() => {
  fetchOmrCardOptions.mockReset();
  fetchOmrCardOptions.mockResolvedValue({ options: OPTIONS, failed: false });
});

describe('useOmrCardChoice — 만들기', () => {
  it('목록을 읽는 동안 저장을 잠그고, 받으면 추천 카드가 저절로 골라진다', async () => {
    const { result } = setup(BASE, 28);
    expect(result.current.choice.blocksSave).toBe(true);
    expect(result.current.choice.blockReason).toBe(OMR_CARD_BLOCK_LOADING);
    await waitFor(() => expect(result.current.settings.omrCard?.id).toBe(C30.id));
    expect(result.current.choice.blocksSave).toBe(false);
    expect(result.current.choice.blockReason).toBeNull();
    expect(result.current.settings.omrCard).toEqual({ id: C30.id, name: '객관식 30', perSheet: 30 });
  });

  it('문항을 담고 빼면 추천을 따라간다', async () => {
    const { result, rerender } = setup(BASE, 28);
    await waitFor(() => expect(result.current.settings.omrCard?.id).toBe(C30.id));
    rerender({ lastNo: 40 });
    await waitFor(() => expect(result.current.settings.omrCard?.id).toBe(C45.id));
  });

  it('추천이 아직 설정에 안 들어간 렌더에서는 저장이 잠겨 있다(코덱스 1R)', async () => {
    const seen: { blocks: boolean; card?: string; advised?: string }[] = [];
    const { result, rerender } = renderHook(({ lastNo }) => {
      const [settings, setSettings] = useState(BASE);
      const choice = useOmrCardChoice({ settings, setSettings, plan: planOf(lastNo), editing: false });
      seen.push({ blocks: choice.blocksSave, card: settings.omrCard?.id, advised: choice.advice?.card.id });
      return { settings, choice };
    }, { initialProps: { lastNo: 28 } });
    await waitFor(() => expect(result.current.settings.omrCard?.id).toBe(C30.id));
    rerender({ lastNo: 40 });
    await waitFor(() => expect(result.current.settings.omrCard?.id).toBe(C45.id));
    const unlocked = seen.filter((s) => !s.blocks);
    expect(unlocked.length).toBeGreaterThan(0);
    expect(unlocked.every((s) => s.card === s.advised)).toBe(true);
    expect(seen.some((s) => s.blocks && s.card === C30.id && s.advised === C45.id)).toBe(true);
  });

  it('직접 고르면 그 카드를 지키고, \'추천으로\' 를 누르면 다시 따라간다', async () => {
    const { result, rerender } = setup(BASE, 28);
    await waitFor(() => expect(result.current.settings.omrCard?.id).toBe(C30.id));
    act(() => result.current.choice.pick(LEGACY.id));
    expect(result.current.settings.omrCard?.id).toBe(LEGACY.id);
    rerender({ lastNo: 15 });
    expect(result.current.settings.omrCard?.id).toBe(LEGACY.id);
    act(() => result.current.choice.followAdvice());
    await waitFor(() => expect(result.current.settings.omrCard?.id).toBe(C20.id));
  });

  it('객관식이 없으면 카드를 비운다(성적 시스템이 90A 를 붙인다)', async () => {
    const { result, rerender } = setup(BASE, 28);
    await waitFor(() => expect(result.current.settings.omrCard).toBeDefined());
    rerender({ lastNo: 0 });
    await waitFor(() => expect(result.current.settings).not.toHaveProperty('omrCard'));
  });

  it('목록을 못 읽으면 잠금을 풀고 카드 없이 둔다', async () => {
    fetchOmrCardOptions.mockResolvedValue({ options: [], failed: true });
    const { result } = setup(BASE, 28);
    await waitFor(() => expect(result.current.choice.loading).toBe(false));
    expect(result.current.choice.failed).toBe(true);
    expect(result.current.choice.blocksSave).toBe(false);
    expect(result.current.settings).not.toHaveProperty('omrCard');
  });

  it('OMR 을 안 켰으면 읽지도 잠그지도 않는다', () => {
    const { result } = setup({ ...BASE, omr: false }, 28);
    expect(fetchOmrCardOptions).not.toHaveBeenCalled();
    expect(result.current.choice.blocksSave).toBe(false);
  });
});

describe('useOmrCardChoice — 고치기', () => {
  it('저절로 바꾸지 않는다(이미 뽑았을 수 있다) — 추천만 알리고 고르면 바뀐다', async () => {
    const saved = { id: LEGACY.id, name: LEGACY.name, perSheet: 90 };
    const { result } = setup({ ...BASE, omrCard: saved }, 28, true);
    expect(result.current.choice.blocksSave).toBe(false);
    await waitFor(() => expect(result.current.choice.advice?.card.id).toBe(C30.id));
    expect(result.current.settings.omrCard).toEqual(saved);
    act(() => result.current.choice.pick(C30.id));
    expect(result.current.settings.omrCard?.id).toBe(C30.id);
  });

  it('카드 없는 옛 문제지도 그대로 둔다', async () => {
    const { result } = setup(BASE, 28, true);
    await waitFor(() => expect(result.current.choice.loading).toBe(false));
    expect(result.current.settings).not.toHaveProperty('omrCard');
  });
});

describe('useOmrCardChoice — 저장이 카드를 거절하면(코덱스 14R)', () => {
  it('목록을 다시 읽어 없어진 카드를 빼고, 만들기는 직접 고른 것을 풀고 새 추천을 따른다', async () => {
    const { result } = setup(BASE, 28);
    await waitFor(() => expect(result.current.settings.omrCard?.id).toBe(C30.id));
    act(() => result.current.choice.pick(C45.id));
    expect(result.current.choice.manual).toBe(true);

    // 관리자센터에서 '객관식 30'·'객관식 45' 가 지워졌다
    fetchOmrCardOptions.mockResolvedValue({ options: [C20, LEGACY, opt(40)], failed: false });
    act(() => requestOmrCardListReload());
    expect(result.current.choice.blocksSave).toBe(true);
    await waitFor(() => expect(result.current.settings.omrCard?.perSheet).toBe(40));
    expect(fetchOmrCardOptions).toHaveBeenCalledTimes(2);
    expect(result.current.choice.manual).toBe(false);
    expect(result.current.choice.options.map((o) => o.perSheet)).toEqual([20, 90, 40]);
    expect(result.current.choice.blocksSave).toBe(false);
  });

  it('직접 고른 카드가 이름만 바뀌어 남아 있으면 지키고, 다시 고를 때까지 저장을 잠근다(코덱스 31R)', async () => {
    const { result } = setup(BASE, 28);
    await waitFor(() => expect(result.current.settings.omrCard?.id).toBe(C30.id));
    act(() => result.current.choice.pick(LEGACY.id));
    const renamed = { ...LEGACY, name: 'MC90A 새 이름' };
    fetchOmrCardOptions.mockResolvedValue({ options: [C20, C30, C45, renamed], failed: false });
    act(() => requestOmrCardListReload());
    await waitFor(() => expect(result.current.choice.loading).toBe(false));
    expect(result.current.choice.manual).toBe(true);
    expect(result.current.settings.omrCard?.id).toBe(LEGACY.id);         // 추천(객관식 30)으로 바뀌지 않는다
    expect(result.current.choice.blocksSave).toBe(true);
    // 목록은 다 읽었다 — '읽는 중' 이 아니라 다시 고르라고 알린다(코덱스 37R)
    expect(result.current.choice.blockReason).toBe(OMR_CARD_BLOCK_STALE);
    act(() => result.current.choice.pick(LEGACY.id));                   // '바뀐 이름으로 다시 고르기'
    expect(result.current.settings.omrCard).toEqual({ id: LEGACY.id, name: 'MC90A 새 이름', perSheet: 90 });
    expect(result.current.choice.blocksSave).toBe(false);
  });

  it('다시 읽기가 실패하면 90A 로 저장되게 비우되 고른 카드를 기억했다가, 다시 읽으면 되살려 다시 고르게 한다(코덱스 32R)', async () => {
    const { result } = setup(BASE, 28);
    await waitFor(() => expect(result.current.settings.omrCard?.id).toBe(C30.id));
    act(() => result.current.choice.pick(LEGACY.id));
    fetchOmrCardOptions.mockResolvedValueOnce({ options: [], failed: true });
    act(() => requestOmrCardListReload());
    await waitFor(() => expect(result.current.choice.failed).toBe(true));
    await waitFor(() => expect(result.current.settings).not.toHaveProperty('omrCard'));   // 90A 로 저장하는 길
    expect(result.current.choice.blocksSave).toBe(false);
    const renamed = { ...LEGACY, name: 'MC90A 새 이름' };
    fetchOmrCardOptions.mockResolvedValue({ options: [C20, C30, C45, renamed], failed: false });
    act(() => result.current.choice.retry());
    await waitFor(() => expect(result.current.settings.omrCard?.id).toBe(LEGACY.id));   // 추천(객관식 30)이 아니다
    expect(result.current.choice.manual).toBe(true);
    expect(result.current.choice.blocksSave).toBe(true);
    act(() => result.current.choice.pick(LEGACY.id));
    expect(result.current.choice.blocksSave).toBe(false);
  });

  it('고치기는 카드를 저절로 바꾸지 않고 목록만 새로 읽는다', async () => {
    const gone = { id: C30.id, name: C30.name, perSheet: 30 };
    const { result } = setup({ ...BASE, omrCard: gone }, 28, true);
    await waitFor(() => expect(result.current.choice.loading).toBe(false));
    fetchOmrCardOptions.mockResolvedValue({ options: [C20, C45, LEGACY], failed: false });
    act(() => requestOmrCardListReload());
    await waitFor(() => expect(result.current.choice.advice?.card.id).toBe(C45.id));
    expect(result.current.settings.omrCard).toEqual(gone);
    expect(result.current.choice.options.some((o) => o.id === C30.id)).toBe(false);
  });

  it('화면을 떠난 고르기 칸은 신호를 듣지 않는다', async () => {
    const { result, unmount } = setup(BASE, 28);
    await waitFor(() => expect(result.current.choice.loading).toBe(false));
    unmount();
    requestOmrCardListReload();
    expect(fetchOmrCardOptions).toHaveBeenCalledTimes(1);
  });
});

describe('useOmrCardChoice — 고치기에서 저장된 카드로 되돌리기(코덱스 15R)', () => {
  it('카드 없는 옛 문제지에서 고른 카드를 되돌리면 키가 빠진다(기본 90A)', async () => {
    const { result } = setup(BASE, 28, true, undefined);
    await waitFor(() => expect(result.current.choice.loading).toBe(false));
    expect(result.current.choice.cardChanged).toBe(false);
    act(() => result.current.choice.pick(C30.id));
    expect(result.current.choice.cardChanged).toBe(true);
    act(() => result.current.choice.keepSaved());
    expect(result.current.settings).not.toHaveProperty('omrCard');
    expect(result.current.choice.cardChanged).toBe(false);
  });

  it('저장된 카드가 있으면 그 스냅샷 그대로 되돌린다', async () => {
    const saved = { id: LEGACY.id, name: LEGACY.name, perSheet: 90 };
    const { result } = setup({ ...BASE, omrCard: saved }, 28, true);
    await waitFor(() => expect(result.current.choice.loading).toBe(false));
    act(() => result.current.choice.pick(C45.id));
    act(() => result.current.choice.keepSaved());
    expect(result.current.settings.omrCard).toEqual(saved);
  });

  it('만들기에서는 바뀜으로 치지 않는다', async () => {
    const { result } = setup(BASE, 28);
    await waitFor(() => expect(result.current.settings.omrCard?.id).toBe(C30.id));
    expect(result.current.choice.cardChanged).toBe(false);
  });
});
