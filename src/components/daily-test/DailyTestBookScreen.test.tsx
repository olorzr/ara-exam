import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { PdfPrintPages } from '@/hooks/usePdfPrintPages';

const reload = vi.fn();
const usePdfPrintPages = vi.fn<(path: string) => PdfPrintPages>();
vi.mock('@/hooks/usePdfPrintPages', () => ({ usePdfPrintPages: (path: string) => usePdfPrintPages(path) }));
const openSignedInNewTab = vi.fn();
vi.mock('@/lib/problem-bank/open-signed', () => ({ openSignedInNewTab: (path: string) => openSignedInNewTab(path) }));
const params = { book: 'the-ara-vocab-01' };
vi.mock('next/navigation', () => ({ useParams: () => params }));

const { default: DailyTestBookPage } = await import('@/app/(main)/daily-tests/[book]/page');

const drawn = (over: Partial<PdfPrintPages> = {}): PdfPrintPages => (
  { pages: ['blob:1'], total: 1, done: true, failed: false, reload, ...over }
);
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const scrollIntoView = vi.fn();
let wide = true;

describe('데일리 테스트 책 화면', () => {
  beforeEach(() => {
    params.book = 'the-ara-vocab-01';
    wide = true;
    reload.mockReset();
    scrollIntoView.mockReset();
    openSignedInNewTab.mockReset().mockResolvedValue('opened');
    usePdfPrintPages.mockReset().mockReturnValue(drawn());
    vi.stubGlobal('print', vi.fn());
    vi.stubGlobal('matchMedia', () => ({ matches: wide }));
    Element.prototype.scrollIntoView = scrollIntoView;
  });
  afterEach(() => vi.unstubAllGlobals());

  it('주차마다 테스트지·정답 단추가 있고, 이름만 들어도 몇 주인지 안다', () => {
    render(<DailyTestBookPage />);
    expect(screen.getAllByRole('listitem')).toHaveLength(20);
    expect(screen.getByText('3주 · 모양과 촉감')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^\d+주 테스트지$/ })).toHaveLength(20);
    expect(screen.getAllByRole('button', { name: /^\d+주 정답$/ })).toHaveLength(20);
    expect(usePdfPrintPages).not.toHaveBeenCalled();
  });

  it('누른 주차가 새 탭이 아니라 같은 화면에 펼쳐진다', () => {
    render(<DailyTestBookPage />);
    fireEvent.click(button('3주 정답'));
    expect(usePdfPrintPages).toHaveBeenLastCalledWith('daily-tests/the-ara-vocab-01/r2/w03-answer.pdf');
    expect(screen.getByRole('img', { name: '3주 정답 · 모양과 촉감' }).getAttribute('src')).toBe('blob:1');
    expect(button('3주 정답').getAttribute('aria-pressed')).toBe('true');
    expect(button('3주 테스트지').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(button('전체 테스트지'));
    expect(usePdfPrintPages).toHaveBeenLastCalledWith('daily-tests/the-ara-vocab-01/r2/all-test.pdf');
    expect(button('3주 정답').getAttribute('aria-pressed')).toBe('false');
    expect(openSignedInNewTab).not.toHaveBeenCalled();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('그림이 다 펼쳐진 뒤에야 인쇄할 수 있고, 그 전에는 종이에 일부만 찍히지 않는다', () => {
    usePdfPrintPages.mockReturnValue(drawn({ pages: ['blob:1', 'blob:2'], total: 2 }));
    const { container } = render(<DailyTestBookPage />);
    fireEvent.click(button('전체 정답'));
    const [first, second] = screen.getAllByRole('img');
    const sheets = container.querySelector('.daily-test-pages');
    fireEvent.load(first);
    expect(button('인쇄').disabled).toBe(true);
    expect(sheets?.hasAttribute('data-no-print')).toBe(true);
    expect(container.querySelector('.daily-test-wait')).toBeTruthy();
    fireEvent.load(second);
    expect(sheets?.hasAttribute('data-no-print')).toBe(false);
    expect(container.querySelector('.daily-test-wait')).toBeNull();
    fireEvent.click(button('인쇄'));
    expect(window.print).toHaveBeenCalledTimes(1);
  });

  it('그리는 동안 몇 쪽째인지 알린다', () => {
    usePdfPrintPages.mockReturnValue(drawn({ pages: ['blob:1'], total: 20, done: false }));
    render(<DailyTestBookPage />);
    fireEvent.click(button('전체 테스트지'));
    fireEvent.load(screen.getByRole('img'));
    expect(screen.getByText('불러오는 중… 1/20쪽')).toBeTruthy();
    expect(button('인쇄').disabled).toBe(true);
  });

  it('못 불러오면 알리고, 다시 불러오거나 새 탭으로 열 수 있다', () => {
    usePdfPrintPages.mockReturnValue(drawn({ pages: [], total: 0, done: false, failed: true }));
    render(<DailyTestBookPage />);
    fireEvent.click(button('1주 테스트지'));
    fireEvent.click(button('다시 불러오기'));
    expect(reload).toHaveBeenCalledTimes(1);
    fireEvent.click(button('새 탭에서 열기'));
    expect(openSignedInNewTab).toHaveBeenCalledWith('daily-tests/the-ara-vocab-01/r2/w01-test.pdf');
  });

  it('좁은 화면에서는 펼친 자리로 데려간다', () => {
    wide = false;
    render(<DailyTestBookPage />);
    fireEvent.click(button('9주 테스트지'));
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('다른 책으로 옮기면 앞 책에서 고른 것이 남지 않는다', () => {
    const { rerender } = render(<DailyTestBookPage />);
    fireEvent.click(button('3주 정답'));
    params.book = 'the-ara-vocab-02';
    rerender(<DailyTestBookPage />);
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('단원마다 보는 책은 주가 아니라 회로 센다', () => {
    params.book = 'munhak-03';
    render(<DailyTestBookPage />);
    expect(screen.getAllByRole('button', { name: /^\d+회 테스트지$/ })).toHaveLength(12);
    fireEvent.click(button('12회 정답'));
    expect(usePdfPrintPages).toHaveBeenLastCalledWith('daily-tests/munhak-03/r1/w12-answer.pdf');
    expect(screen.queryByText(/\d주|주차/)).toBeNull();
  });

  it('모르는 교재면 안내만 보인다', () => {
    params.book = 'nope';
    render(<DailyTestBookPage />);
    expect(screen.getByText(/없는 교재예요/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
