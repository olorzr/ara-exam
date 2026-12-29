import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { buildNavSections, type NavGroupSection } from './nav-items';
import { NavGroup } from './SidebarNav';

const daily = buildNavSections(false).find((s): s is NavGroupSection => s.kind === 'group' && s.id === 'daily')!;

const group = (pathname: string, onNavigate?: () => void) => (
  <ul><NavGroup section={daily} pathname={pathname} open active={false} onToggle={vi.fn()} onNavigate={onNavigate} /></ul>
);
const branch = (name: string) => screen.getByRole('button', { name });
const link = (name: string) => screen.queryByRole('link', { name });

describe('사이드바의 접히는 묶음', () => {
  it('처음에는 종류 이름만 보이고, 누르면 권이 펼쳐지고 다시 누르면 접힌다', () => {
    render(group('/dashboard'));
    expect(screen.getAllByRole('link').map((a) => a.textContent)).toEqual(['미니 모의고사']);
    expect(branch('어휘').getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(branch('어휘'));
    expect(branch('어휘').getAttribute('aria-expanded')).toBe('true');
    expect(link('어휘 16')?.getAttribute('href')).toBe('/daily-tests/vocab-16');
    expect(link('어휘 16')?.textContent).toBe('16');

    fireEvent.click(branch('어휘'));
    expect(link('어휘 16')).toBeNull();
  });

  it('다른 종류를 펴면 앞의 것은 접힌다', () => {
    render(group('/dashboard'));
    fireEvent.click(branch('어휘'));
    fireEvent.click(branch('문학'));
    expect(link('어휘 01')).toBeNull();
    expect(link('문학 01')).not.toBeNull();
  });

  it('보고 있는 책의 종류는 펼쳐져 있고, 접으면 종류 이름을 칠해 둔다', () => {
    render(group('/daily-tests/munbeop-02'));
    expect(link('문법 02')?.getAttribute('aria-current')).toBe('page');
    expect(branch('문법').className).not.toContain('bg-accent-soft');

    fireEvent.click(branch('문법'));
    expect(link('문법 02')).toBeNull();
    expect(branch('문법').className).toContain('bg-accent-soft');
    expect(branch('문학').className).not.toContain('bg-accent-soft');
  });

  it('다른 책으로 옮기면 손으로 편 것 대신 그 책의 종류가 펼쳐진다', () => {
    const { rerender } = render(group('/daily-tests/vocab-01'));
    fireEvent.click(branch('문학'));
    rerender(group('/daily-tests/munbeop-01'));
    expect(link('문학 01')).toBeNull();
    expect(link('문법 01')).not.toBeNull();
  });

  it('옮겼다가 [뒤로]로 돌아와도 전에 손으로 편 것이 되살아나지 않는다', () => {
    const { rerender } = render(group('/daily-tests/vocab-01'));
    fireEvent.click(branch('문학'));
    rerender(group('/daily-tests/munhak-01'));
    rerender(group('/daily-tests/vocab-01'));
    expect(link('문학 01')).toBeNull();
    expect(link('어휘 01')).not.toBeNull();
  });

  it('사이드바가 둘 떠 있어도 단추마다 자기 목록을 가리킨다', () => {
    const { container } = render(<>{group('/daily-tests/munhak-01')}{group('/daily-tests/munhak-01')}</>);
    const ids = [...container.querySelectorAll('ul[id]')].map((ul) => ul.id);
    expect(new Set(ids).size).toBe(4);
  });

  it('펴고 접을 때는 메뉴 서랍을 닫지 않고, 권을 누르면 닫는다', () => {
    const onNavigate = vi.fn();
    render(group('/dashboard', onNavigate));
    fireEvent.click(branch('문학'));
    expect(onNavigate).not.toHaveBeenCalled();
    fireEvent.click(link('문학 01')!);
    expect(onNavigate).toHaveBeenCalledOnce();
  });
});
