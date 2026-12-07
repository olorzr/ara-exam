import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const live = vi.fn();
vi.mock('@/lib/problem-paper/omr-cards', () => ({ fetchOmrCardLive: (id: string) => live(id) }));

const { omrCardDriftOf, revisionAfterCardReads, useOmrCardLive } = await import('./useOmrCardLive');

const CARD = { id: '00000000-0000-4000-8000-000000000060', name: '객관식 60', perSheet: 60 };

describe('omrCardDriftOf — 굳힌 카드와 지금 양식', () => {
  it('못 읽었거나 칸 수가 같으면 아무 말도 없다', () => {
    expect(omrCardDriftOf(CARD, null)).toBeNull();
    expect(omrCardDriftOf(CARD, { missing: false, perSheet: 60, fileUrl: null })).toBeNull();
  });

  it('칸 수가 바뀌면 전후 칸 수를, 없어졌거나 못 쓰게 됐으면 그 사실을', () => {
    expect(omrCardDriftOf(CARD, { missing: false, perSheet: 61, fileUrl: null })).toEqual({ kind: 'capacity', from: 60, to: 61 });
    expect(omrCardDriftOf(CARD, { missing: true })).toEqual({ kind: 'missing' });
    expect(omrCardDriftOf(CARD, { missing: false, perSheet: null, fileUrl: null })).toEqual({ kind: 'unusable' });
  });
});

const URL = 'https://x.supabase.co/storage/v1/object/public/omr/c60.pdf';

describe('useOmrCardLive — 열 때 · 인쇄 직전 · PDF 열 때 본다(코덱스 4·5R)', () => {
  it('카드가 없으면 읽지 않고, 다시 봐도 어긋남이 없다', async () => {
    live.mockReset();
    const { result } = renderHook(() => useOmrCardLive(undefined));
    expect(result.current.drift).toBeNull();
    expect(await result.current.recheck()).toBeNull();
    expect(await result.current.read()).toEqual({ drift: null, fileUrl: null });
    expect(live).not.toHaveBeenCalled();
  });

  it('칸 수가 바뀐 카드를 알린다', async () => {
    live.mockReset();
    live.mockResolvedValue({ missing: false, perSheet: 61, fileUrl: URL });
    const { result } = renderHook(() => useOmrCardLive(CARD));
    await waitFor(() => expect(result.current.drift).toEqual({ kind: 'capacity', from: 60, to: 61 }));
    expect(live).toHaveBeenCalledWith(CARD.id);
  });

  it('열 때 맞았어도 인쇄 직전에 바뀌었으면 어긋남을 돌려준다', async () => {
    live.mockReset();
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });
    const { result } = renderHook(() => useOmrCardLive(CARD));
    await waitFor(() => expect(live).toHaveBeenCalledTimes(1));
    expect(result.current.drift).toBeNull();
    live.mockResolvedValueOnce({ missing: false, perSheet: 61, fileUrl: URL });
    let drift: unknown = null;
    await act(async () => { drift = await result.current.recheck(); });
    expect(drift).toEqual({ kind: 'capacity', from: 60, to: 61 });
    expect(result.current.drift).toEqual({ kind: 'capacity', from: 60, to: 61 });
  });

  it('맞으면 null, 이번에 못 읽으면 가장 새로 읽은 결과로', async () => {
    live.mockReset();
    live.mockResolvedValue({ missing: false, perSheet: 60, fileUrl: URL });
    const { result } = renderHook(() => useOmrCardLive(CARD));
    expect(await result.current.recheck()).toBeNull();
    live.mockResolvedValue(null);
    expect(await result.current.recheck()).toBeNull();
    live.mockRejectedValue(new Error('net'));
    expect(await result.current.recheck()).toBeNull();
  });

  it('늦게 도착한 옛 응답이 새 결과를 덮지 않는다 — 다른 값이면 어긋남으로 남기고 다시 읽어 답한다(코덱스 6·72R)', async () => {
    live.mockReset();
    live.mockResolvedValue({ missing: false, perSheet: 61, fileUrl: URL });          // 다시 읽기는 61칸
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });
    const { result } = renderHook(() => useOmrCardLive(CARD));
    await waitFor(() => expect(live).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.pending?.()).toBe(false));
    let releaseOld: (v: unknown) => void = () => {};
    live.mockImplementationOnce(() => new Promise((res) => { releaseOld = res; }));
    live.mockResolvedValueOnce({ missing: false, perSheet: 61, fileUrl: URL });
    let printDrift: unknown = 'pending';
    let pdf: unknown = null;
    await act(async () => {
      const print = result.current.recheck();   // 먼저 시작(옛 응답)
      const reading = result.current.read();    // 나중에 시작해 먼저 끝남(새 응답 61칸)
      await new Promise((res) => { setTimeout(res, 0); });
      expect(result.current.latestDrift()).toEqual({ kind: 'capacity', from: 60, to: 61 });
      // 먼저 시작한 읽기도 기다린다 — 늦게 DB 에 닿아 더 새 값을 봤을 수 있다(72R). 다른 값이면 어긋남 → 한 번 더 읽는다
      releaseOld({ missing: false, perSheet: 60, fileUrl: URL });
      pdf = await reading;
      printDrift = await print;
    });
    expect(pdf).toEqual({ drift: { kind: 'capacity', from: 60, to: 61 }, fileUrl: null });
    expect(printDrift).toEqual({ kind: 'capacity', from: 60, to: 61 });
    expect(result.current.drift).toEqual({ kind: 'capacity', from: 60, to: 61 });
    expect(result.current.pending?.()).toBe(false);
    // 열 때 · 인쇄 · PDF · 어긋남 뒤 다시 읽기 하나(PDF 쪽 — 그것이 풀자 인쇄 쪽은 다시 읽지 않는다)
    expect(live).toHaveBeenCalledTimes(4);
  });

  it('인쇄 확인보다 늦게 시작한 읽기가 돌고 있으면 그것까지 기다려 가장 새 결과로 답한다(코덱스 7R)', async () => {
    live.mockReset();
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });
    const { result } = renderHook(() => useOmrCardLive(CARD));
    await waitFor(() => expect(live).toHaveBeenCalledTimes(1));
    let releaseNew: (v: unknown) => void = () => {};
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });          // 인쇄 확인(먼저 시작·먼저 끝)
    live.mockImplementationOnce(() => new Promise((res) => { releaseNew = res; }));       // 그 뒤 시작한 PDF 읽기
    let printDrift: unknown = 'pending';
    await act(async () => {
      const print = result.current.recheck();
      const pdf = result.current.read();
      await new Promise((res) => { setTimeout(res, 0); });   // 인쇄 확인의 자기 응답(60칸)이 먼저 다 처리된 뒤에
      releaseNew({ missing: false, perSheet: 61, fileUrl: URL });
      printDrift = await print;
      await pdf;
    });
    expect(printDrift).toEqual({ kind: 'capacity', from: 60, to: 61 });
    expect(result.current.latestDrift()).toEqual({ kind: 'capacity', from: 60, to: 61 });
  });

  it('PDF 읽기는 자기 뒤에 시작한 읽기까지 기다려 가장 새 주소를 돌려준다(코덱스 13R — 칸 수가 같은 새 파일)', async () => {
    live.mockReset();
    const NEW_URL = `${URL}?v=2`;
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });
    const { result } = renderHook(() => useOmrCardLive(CARD));
    await waitFor(() => expect(live).toHaveBeenCalledTimes(1));
    let releaseNew: (v: unknown) => void = () => {};
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });          // PDF 읽기(먼저 시작·먼저 끝)
    live.mockImplementationOnce(() => new Promise((res) => { releaseNew = res; }));       // 그 뒤 시작한 창 복귀 읽기
    let got: unknown = 'pending';
    await act(async () => {
      const pdf = result.current.read();
      const later = result.current.recheck();
      await new Promise((res) => { setTimeout(res, 0); });
      releaseNew({ missing: false, perSheet: 60, fileUrl: NEW_URL });
      got = await pdf;
      await later;
    });
    expect(got).toEqual({ drift: null, fileUrl: NEW_URL, ownHadFileUrl: true });
    expect(result.current.latestRead()).toEqual({ drift: null, fileUrl: NEW_URL });
  });

  it('뒤에 시작한 읽기가 여럿이면 전부 기다린다 — 가장 늦은 것이 실패로 먼저 끝나도(코덱스 15R)', async () => {
    live.mockReset();
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });
    const { result } = renderHook(() => useOmrCardLive(CARD));
    await waitFor(() => expect(live).toHaveBeenCalledTimes(1));
    let releaseMiddle: (v: unknown) => void = () => {};
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });          // PDF 읽기(옛 주소, 먼저 끝)
    live.mockImplementationOnce(() => new Promise((res) => { releaseMiddle = res; }));    // 가운데 읽기(아직 돈다)
    let failLast: (e: unknown) => void = () => {};
    live.mockImplementationOnce(() => new Promise((_res, rej) => { failLast = rej; }));    // 가장 늦은 읽기(실패로 먼저 끝)
    let got: unknown = 'pending';
    let settled = false;
    await act(async () => {
      const pdf = result.current.read().then((r) => { settled = true; return r; });
      const middle = result.current.recheck();
      const last = result.current.recheck();
      await new Promise((res) => { setTimeout(res, 0); });   // PDF 읽기가 자기 응답을 받고 뒤 읽기를 기다리기 시작한 뒤에
      failLast(new Error('net'));
      await new Promise((res) => { setTimeout(res, 0); });
      expect(settled).toBe(false);                 // 가운데 읽기가 끝나기 전에는 답하지 않는다
      releaseMiddle({ missing: true });
      got = await pdf;
      await middle;
      await last;                                  // 실패한 읽기도 먼저 시작한 가운데 읽기를 기다렸다(72R)
    });
    // 누를 때의 읽기는 주소를 받았지만 가장 새 결과가 '없어짐' 이라 열 주소가 없다(코덱스 45R)
    expect(got).toEqual({ drift: { kind: 'missing' }, fileUrl: null, ownHadFileUrl: true });
  });

  it('카드가 바뀐 뒤 늦게 온 옛 카드 응답은 새 카드 결과를 덮지 않는다(코덱스 7R)', async () => {
    live.mockReset();
    const B = { id: '00000000-0000-4000-8000-000000000061', name: '객관식 70', perSheet: 70 };
    let releaseA: (v: unknown) => void = () => {};
    live.mockResolvedValue({ missing: false, perSheet: 71, fileUrl: URL });
    live.mockImplementationOnce(() => new Promise((res) => { releaseA = res; }));
    const { result, rerender } = renderHook(({ c }) => useOmrCardLive(c), { initialProps: { c: CARD } });
    rerender({ c: B });
    await waitFor(() => expect(live).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.drift).toEqual({ kind: 'capacity', from: 70, to: 71 }));
    await act(async () => { releaseA({ missing: true }); await new Promise((res) => { setTimeout(res, 0); }); });
    expect(result.current.latestDrift()).toEqual({ kind: 'capacity', from: 70, to: 71 });
    expect(result.current.drift).toEqual({ kind: 'capacity', from: 70, to: 71 });
  });

  it('창으로 돌아오면 다시 읽어 고쳐진 양식이면 막힘이 풀린다(코덱스 8R)', async () => {
    live.mockReset();
    live.mockResolvedValueOnce({ missing: false, perSheet: null, fileUrl: null });
    const { result } = renderHook(() => useOmrCardLive(CARD));
    await waitFor(() => expect(result.current.drift).toEqual({ kind: 'unusable' }));
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(result.current.drift).toBeNull());
    expect(live).toHaveBeenCalledTimes(2);
    live.mockResolvedValueOnce({ missing: true });
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(result.current.drift).toEqual({ kind: 'missing' }));
  });

  it('PDF 를 열 때는 칸 수와 주소를 한 번에 — 어긋났거나 이번에 못 읽으면 주소를 주지 않는다', async () => {
    live.mockReset();
    live.mockResolvedValue({ missing: false, perSheet: 60, fileUrl: URL });
    const { result } = renderHook(() => useOmrCardLive(CARD));
    expect(await result.current.read()).toEqual({ drift: null, fileUrl: URL, ownHadFileUrl: true });
    live.mockResolvedValue(null);
    expect(await result.current.read()).toEqual({ drift: null, fileUrl: null });
    live.mockResolvedValue({ missing: false, perSheet: 61, fileUrl: URL });
    let now = { drift: null as unknown, fileUrl: null as string | null };
    await act(async () => { now = await result.current.read(); });
    expect(now).toEqual({ drift: { kind: 'capacity', from: 60, to: 61 }, fileUrl: null });
    live.mockResolvedValue({ missing: true });
    await act(async () => { now = await result.current.read(); });
    expect(now).toEqual({ drift: { kind: 'missing' }, fileUrl: null });
  });
});

describe('useOmrCardLive — 버린 읽기가 다른 주소를 봤다(코덱스 72R)', () => {
  it('다시 읽어도 못 가리면 어긋남이 남는다 — pending 이 참이고 PDF 읽기는 busy', async () => {
    live.mockReset();
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });
    const { result } = renderHook(() => useOmrCardLive(CARD));
    await waitFor(() => expect(result.current.latestRead()).not.toBeNull());
    let finishOld: (v: unknown) => void = () => {};
    live.mockImplementationOnce(() => new Promise((r) => { finishOld = r; }));   // 창 복귀 ① — 늦게 온다
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });  // 창 복귀 ② — 먼저 반영
    live.mockResolvedValue(null);                                                // 그 뒤 읽기는 전부 실패
    await act(async () => { window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(live).toHaveBeenCalledTimes(3));
    await act(async () => { finishOld({ missing: false, perSheet: 60, fileUrl: `${URL}?v=2` }); });
    await waitFor(() => expect(live).toHaveBeenCalledTimes(4));   // 바탕 읽기가 스스로 한 번 더 읽었다(실패)
    expect(result.current.pending?.()).toBe(true);               // '카드 PDF' 의 마지막 동기 확인이 멈춘다
    let got: unknown;
    await act(async () => { got = await result.current.read(); });
    expect(got).toEqual({ drift: null, fileUrl: null, busy: true });
    expect(await result.current.recheck()).toBe('busy');
  });
});

describe('revisionAfterCardReads — 판 확인 사이의 카드 읽기(코덱스 16R)', () => {
  it('돌고 있는 읽기가 없으면 판 한 번', async () => {
    const check = vi.fn(async () => false);
    expect(await revisionAfterCardReads(async () => false, check)).toBe(false);
    expect(check).toHaveBeenCalledTimes(1);
  });

  it('기다린 읽기가 있으면 판을 다시 보고, 판이 바뀌면 바로 true', async () => {
    let pending = 1;
    const settle = vi.fn(async () => { if (pending === 0) return false; pending -= 1; return true; });
    const check = vi.fn(async () => false);
    expect(await revisionAfterCardReads(settle, check)).toBe(false);
    expect(check).toHaveBeenCalledTimes(2);
    expect(await revisionAfterCardReads(async () => true, async () => true)).toBe(true);
  });

  it('읽기가 끝없이 이어지면 상한에서 busy', async () => {
    const check = vi.fn(async () => false);
    expect(await revisionAfterCardReads(async () => true, check)).toBe('busy');
    expect(check).toHaveBeenCalledTimes(5);
  });

  it('기다리다 기한을 넘기면 busy', async () => {
    const check = vi.fn(async () => false);
    expect(await revisionAfterCardReads(async () => 'timeout' as const, check)).toBe('busy');
    expect(check).toHaveBeenCalledTimes(1);
  });

  it('판을 확인하지 못해도 뒤 카드 읽기를 기다린다 — 없으면 unavailable, 기한이면 busy(코덱스 22R)', async () => {
    const unavailable = async () => 'unavailable' as const;
    expect(await revisionAfterCardReads(async () => false, unavailable)).toBe('unavailable');
    expect(await revisionAfterCardReads(async () => 'timeout' as const, unavailable)).toBe('busy');
    let pending = 1;
    const settle = vi.fn(async () => { if (pending === 0) return false; pending -= 1; return true; });
    const answers: (boolean | 'unavailable')[] = ['unavailable', false];
    const check = vi.fn(async () => answers.shift() ?? false);
    expect(await revisionAfterCardReads(settle, check)).toBe(false);   // 기다린 뒤 판을 다시 봤더니 그대로
    expect(check).toHaveBeenCalledTimes(2);
  });
});

describe('useOmrCardLive.settle — 끊는 신호(코덱스 69R)', () => {
  it('함께 기다리던 쪽이 끊으면 카드 읽기 기다리기도 곧바로 그만둔다(읽기 자체는 돈다)', async () => {
    live.mockReset();
    live.mockResolvedValueOnce({ missing: false, perSheet: 60, fileUrl: URL });
    const { result } = renderHook(() => useOmrCardLive(CARD));
    await waitFor(() => expect(live).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.pending?.()).toBe(false));
    live.mockReturnValueOnce(new Promise(() => {}));      // 창 복귀 읽기가 멈췄다
    act(() => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(result.current.pending?.()).toBe(true));
    const stop = new AbortController();
    const waiting = result.current.settle(0, stop.signal);
    stop.abort();
    const hung = new Promise((r) => { setTimeout(() => r('hung'), 300); });
    await expect(Promise.race([waiting, hung])).resolves.toBe('timeout');
    expect(result.current.pending?.()).toBe(true);
  });
});
