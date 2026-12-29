import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const signProblemFile = vi.fn<(path: string) => Promise<string | null>>();
const openPdfSource = vi.fn();
const renderPrintPage = vi.fn();
vi.mock('@/lib/problem-bank/storage', () => ({ signProblemFile: (path: string) => signProblemFile(path) }));
vi.mock('@/lib/pdf/pdfPages', () => ({ openPdfSource: (src: unknown) => openPdfSource(src) }));
vi.mock('@/lib/pdf/pdfPrintImage', () => ({ renderPrintPage: (doc: unknown, page: number) => renderPrintPage(doc, page) }));

const { usePdfPrintPages } = await import('./usePdfPrintPages');

const destroy = vi.fn();
const revoke = vi.fn();
const fetchMock = vi.fn<(url: string, init: { signal: AbortSignal }) => Promise<Response>>();
const originals = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
let made = 0;

describe('인쇄용 PDF 쪽 그리기', () => {
  beforeEach(() => {
    made = 0;
    destroy.mockReset();
    revoke.mockReset();
    signProblemFile.mockReset().mockImplementation(async (path) => `https://x/${path}`);
    openPdfSource.mockReset().mockResolvedValue({ numPages: 2, pdf: { destroy } });
    renderPrintPage.mockReset().mockImplementation(async () => new Blob(['p']));
    fetchMock.mockReset().mockImplementation(async () => new Response('pdf'));
    vi.stubGlobal('fetch', fetchMock);
    URL.createObjectURL = vi.fn(() => `blob:${(made += 1)}`);
    URL.revokeObjectURL = revoke;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    URL.createObjectURL = originals.create;
    URL.revokeObjectURL = originals.revoke;
  });

  it('쪽마다 차례로 내놓고, 다 그려야 끝이다', async () => {
    let finish: (blob: Blob) => void = () => undefined;
    renderPrintPage.mockResolvedValueOnce(new Blob(['1']))
      .mockReturnValueOnce(new Promise<Blob>((resolve) => { finish = resolve; }));
    const { result } = renderHook(() => usePdfPrintPages('a.pdf'));
    await waitFor(() => expect(result.current.pages).toEqual(['blob:1']));
    expect(result.current).toMatchObject({ total: 2, done: false });
    await act(async () => finish(new Blob(['2'])));
    expect(result.current).toMatchObject({ pages: ['blob:1', 'blob:2'], done: true, failed: false });
    expect(fetchMock.mock.calls[0][0]).toBe('https://x/a.pdf');
    expect(openPdfSource.mock.calls[0][0]).toMatchObject({ kind: 'file' });
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('화면을 떠나면 그림 주소를 놓아주고, 그리던 쪽은 버린다', async () => {
    let finish: (blob: Blob) => void = () => undefined;
    renderPrintPage.mockResolvedValueOnce(new Blob(['1']))
      .mockReturnValueOnce(new Promise<Blob>((resolve) => { finish = resolve; }));
    const { result, unmount } = renderHook(() => usePdfPrintPages('a.pdf'));
    await waitFor(() => expect(result.current.pages).toHaveLength(1));
    unmount();
    expect(revoke).toHaveBeenCalledWith('blob:1');
    await act(async () => finish(new Blob(['2'])));
    expect(made).toBe(1);
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('파일을 바꾸면 앞 파일의 쪽을 곧바로 감춘다', async () => {
    const { result, rerender } = renderHook(({ path }) => usePdfPrintPages(path), { initialProps: { path: 'a.pdf' } });
    await waitFor(() => expect(result.current.done).toBe(true));
    rerender({ path: 'b.pdf' });
    expect(result.current).toMatchObject({ pages: [], total: 0, done: false });
    await waitFor(() => expect(result.current.pages).toEqual(['blob:3', 'blob:4']));
    expect(revoke).toHaveBeenCalledWith('blob:2');
  });

  it('서명하지 못하면 실패로 알리고, 다시 불러오면 이어진다', async () => {
    signProblemFile.mockResolvedValueOnce(null);
    const { result } = renderHook(() => usePdfPrintPages('a.pdf'));
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.done).toBe(false);
    act(() => result.current.reload());
    expect(result.current.failed).toBe(false);
    await waitFor(() => expect(result.current.done).toBe(true));
  });

  it('내려받기가 멈추면 끊고 다시 불러올 수 있게 한다', async () => {
    vi.useFakeTimers();
    fetchMock.mockReturnValueOnce(new Promise(() => undefined));
    const { result } = renderHook(() => usePdfPrintPages('a.pdf'));
    await act(() => vi.advanceTimersByTimeAsync(44_000));
    expect(result.current.failed).toBe(false);
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(result.current.failed).toBe(true);
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    vi.useRealTimers();
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.done).toBe(true));
  });

  it('쪽을 그리다 멈춰도 다시 불러올 수 있게 하고 PDF 를 닫는다', async () => {
    vi.useFakeTimers();
    renderPrintPage.mockReturnValueOnce(new Promise(() => undefined));
    const { result } = renderHook(() => usePdfPrintPages('a.pdf'));
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    expect(result.current.failed).toBe(true);
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('여는 사이 화면을 떠나면 내려받기를 끊고, 늦게 열린 문서도 닫는다', async () => {
    let opened: (doc: unknown) => void = () => undefined;
    openPdfSource.mockReturnValue(new Promise((resolve) => { opened = resolve; }));
    const { unmount } = renderHook(() => usePdfPrintPages('a.pdf'));
    await waitFor(() => expect(openPdfSource).toHaveBeenCalled());
    unmount();
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    await act(async () => opened({ numPages: 2, pdf: { destroy } }));
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(renderPrintPage).not.toHaveBeenCalled();
  });

  it('그리다 실패해도 PDF 를 닫는다', async () => {
    renderPrintPage.mockRejectedValue(new Error('x'));
    const { result } = renderHook(() => usePdfPrintPages('a.pdf'));
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});
