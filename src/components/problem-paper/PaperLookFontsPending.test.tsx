import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import PaperLookFontsPending from './PaperLookFontsPending';

describe('PaperLookFontsPending', () => {
  it('받는 중이라고 알리고, 인쇄물에서 빼지 않는다 — Cmd/Ctrl+P 로 뽑아도 빈 종이가 아니다', () => {
    const { getByRole, container } = render(<PaperLookFontsPending />);
    expect(getByRole('status').textContent).toContain('고른 디자인의 글꼴을 받는 중이에요');
    expect(container.querySelector('[data-no-print]')).toBeNull();
  });
});
