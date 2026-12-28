import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const openSignedInNewTab = vi.fn<(path: string) => Promise<'opened'>>();
vi.mock('@/lib/problem-bank/open-signed', () => ({ openSignedInNewTab: (path: string) => openSignedInNewTab(path) }));
const params = { book: 'the-ara-vocab-01' };
vi.mock('next/navigation', () => ({ useParams: () => params }));

const { default: DailyTestBookPage } = await import('@/app/(main)/daily-tests/[book]/page');

describe('데일리 테스트 책 화면', () => {
  beforeEach(() => {
    openSignedInNewTab.mockReset().mockResolvedValue('opened');
    params.book = 'the-ara-vocab-01';
  });

  it('주차마다 테스트지·정답 단추가 있고, 이름만 들어도 몇 주인지 안다', () => {
    render(<DailyTestBookPage />);
    expect(screen.getAllByRole('listitem')).toHaveLength(20);
    expect(screen.getByText('3주 · 모양과 촉감')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^\d+주 테스트지$/ })).toHaveLength(20);
    expect(screen.getAllByRole('button', { name: /^\d+주 정답$/ })).toHaveLength(20);
  });

  it('누른 주차의 파일을 연다', async () => {
    render(<DailyTestBookPage />);
    fireEvent.click(screen.getByRole('button', { name: '3주 정답' }));
    await waitFor(() => expect(openSignedInNewTab).toHaveBeenCalledWith('daily-tests/the-ara-vocab-01/r1/w03-answer.pdf'));
    fireEvent.click(screen.getByRole('button', { name: '전체 테스트지 PDF' }));
    await waitFor(() => expect(openSignedInNewTab).toHaveBeenLastCalledWith('daily-tests/the-ara-vocab-01/r1/all-test.pdf'));
  });

  it('모르는 교재면 안내만 보인다', () => {
    params.book = 'nope';
    render(<DailyTestBookPage />);
    expect(screen.getByText(/없는 교재예요/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
