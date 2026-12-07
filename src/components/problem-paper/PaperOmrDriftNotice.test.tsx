import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import PaperOmrDriftNotice from './PaperOmrDriftNotice';
import { OMR_CARD_CHECKING_MESSAGE } from '@/lib/problem-paper/omr-card-settle';
import {
  PAPER_EDIT_FROZEN_MESSAGE, PAPER_SYNC_CHECKING_MESSAGE, PAPER_SYNC_PENDING_PRINT_MESSAGE,
} from '@/lib/problem-paper/paper-edit';

describe('PaperOmrDriftNotice', () => {
  it('반영 대기면 그 안내를, 채점됐으면 원장님께 알리라는 안내를 그린다', () => {
    const { unmount } = render(<PaperOmrDriftNotice drift={null} hold="pending" cardName="객관식 30" />);
    expect(screen.getByRole('alert').textContent).toBe(PAPER_SYNC_PENDING_PRINT_MESSAGE);
    unmount();
    render(<PaperOmrDriftNotice drift={null} hold="frozen" cardName="객관식 30" />);
    expect(screen.getByRole('alert').textContent).toBe(PAPER_EDIT_FROZEN_MESSAGE);
  });

  it('채점 전 반영 대기인데 카드가 없어졌으면 카드 문제를 먼저, 채점됐으면 원장님 안내 그대로(코덱스 98R)', () => {
    const { unmount } = render(<PaperOmrDriftNotice drift={{ kind: 'missing' }} hold="pending" cardName="객관식 30" />);
    expect(screen.getByRole('alert').textContent).toContain("'객관식 30' 카드가 관리자센터에서 없어졌어요");
    expect(screen.getByRole('alert').textContent).not.toContain(PAPER_SYNC_PENDING_PRINT_MESSAGE);
    unmount();
    render(<PaperOmrDriftNotice drift={{ kind: 'missing' }} hold="frozen" cardName="객관식 30" />);
    expect(screen.getByRole('alert').textContent).toBe(PAPER_EDIT_FROZEN_MESSAGE);
  });

  it('처음 확인하는 동안은 확인 중 안내를 그린다(코덱스 26R)', () => {
    render(<PaperOmrDriftNotice drift={null} checking cardName="객관식 30" />);
    expect(screen.getByRole('status').textContent).toBe(PAPER_SYNC_CHECKING_MESSAGE);
  });

  it('카드를 처음 읽는 동안은 카드 확인 중 안내를 그린다(코덱스 27R)', () => {
    render(<PaperOmrDriftNotice drift={null} cardChecking cardName="객관식 30" />);
    expect(screen.getByRole('status').textContent).toBe(OMR_CARD_CHECKING_MESSAGE);
  });

  it('알릴 것이 없으면 아무것도 그리지 않는다', () => {
    const { container } = render(<PaperOmrDriftNotice drift={null} cardName="객관식 30" />);
    expect(container.textContent).toBe('');
  });
});
