import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import PaperPickMeta from './PaperPickMeta';

const base = { title: '음운 1주차', total_questions: 112, source_labels: [] as string[], created_at: '2026-11-07T00:00:00Z' };

describe('PaperPickMeta', () => {
  it('출처가 없으면 출처 줄을 그리지 않는다', () => {
    const { container } = render(<PaperPickMeta paper={base} />);
    expect(container.querySelectorAll(':scope > span > span')).toHaveLength(2);
  });

  it('출처가 하나면 그대로, 여럿이면 첫 출처 외 N곳', () => {
    const { unmount } = render(<PaperPickMeta paper={{ ...base, source_labels: ['옥정중 2026 중1'] }} />);
    expect(screen.getByText('옥정중 2026 중1')).toBeTruthy();
    unmount();
    render(<PaperPickMeta paper={{ ...base, source_labels: ['옥정중 2026 중1', '상현중 2026 중1', '광희중 2025 중1'] }} />);
    expect(screen.getByText('옥정중 2026 중1 외 2곳')).toBeTruthy();
  });

  it('만든 선생님은 줄 때만, 제목 꼬리말도 붙인다', () => {
    const { unmount } = render(<PaperPickMeta paper={base} />);
    expect(screen.queryByText(/선생님/)).toBeNull();
    unmount();
    render(<PaperPickMeta paper={base} creator="최지은" titleSuffix=" · 담김" />);
    expect(screen.getByText(/^최지은 선생님 · 112문항 · /)).toBeTruthy();
    expect(screen.getByText('음운 1주차 · 담김')).toBeTruthy();
  });

  it('⚠️ 단추·라벨 안에 들어가므로 단추를 만들지 않고, 말줄임·줄바꿈 금지를 쓰지 않는다', () => {
    const { container } = render(<PaperPickMeta paper={{ ...base, source_labels: ['가', '나'] }} />);
    expect(container.querySelector('button')).toBeNull();
    expect(container.innerHTML).not.toMatch(/truncate|whitespace-nowrap/);
  });
});
