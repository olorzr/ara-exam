import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import PaperBrokenImagesNotice from './PaperBrokenImagesNotice';

/** 문제지 보기 화면 — 이미지를 못 받았을 때의 안내(보기 화면 쪽에서 떼어 낸 부품) */
describe('PaperBrokenImagesNotice', () => {
  it('못 받은 수와 인쇄하면 어떻게 되는지를 글로 알린다', () => {
    render(<PaperBrokenImagesNotice count={3} onRetry={() => {}} />);
    expect(screen.getByText('이미지 3개를 불러오지 못했어요. 지금 인쇄하면 그 문항이 빈칸으로 나갑니다.')).toBeTruthy();
  });

  it("'다시 시도' 를 누르면 다시 받는다", () => {
    const onRetry = vi.fn();
    render(<PaperBrokenImagesNotice count={1} onRetry={onRetry} />);
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('인쇄물에는 찍히지 않는다', () => {
    const { container } = render(<PaperBrokenImagesNotice count={1} onRetry={() => {}} />);
    expect(container.firstElementChild?.hasAttribute('data-no-print')).toBe(true);
  });
});
