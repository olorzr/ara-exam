'use client';

import Link from 'next/link';
import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  isNavBranch,
  isNavBranchActive,
  isNavItemActive,
  resolveOpenBranch,
  type BranchChoice,
  type NavBranch,
  type NavItem,
  type NavSection,
} from './nav-items';

interface NavLinkProps {
  item: NavItem;
  active: boolean;
  onNavigate?: () => void;
}

/**
 * 메뉴 항목 하나(링크). 잡지 목차처럼 글자만 둔다(2026-11-12 민트 잡지 테마 — 아이콘은 빼고,
 * 고른 항목은 옅은 민트 알약 + 굵은 글씨). 색만으로 알리지 않도록 굵기도 함께 바뀐다.
 */
export function NavLink({ item, active, onNavigate }: NavLinkProps) {
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-label={item.ariaLabel}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex items-center rounded-full px-3 py-1.5 text-sm transition-colors',
        active
          ? 'bg-accent-soft font-bold text-ink'
          : 'font-medium text-gray-700 hover:bg-ink/5 hover:text-ink',
      )}
    >
      <span className="truncate">{item.label}</span>
    </Link>
  );
}

interface NavBranchRowProps {
  branch: NavBranch;
  pathname: string;
  open: boolean;
  onToggle: () => void;
  onNavigate?: () => void;
}

/** 그룹 안에서 한 번 더 접히는 줄 — 이름을 누르면 하위 항목이 들여써서 펼쳐진다 */
function NavBranchRow({ branch, pathname, open, onToggle, onNavigate }: NavBranchRowProps) {
  // 데스크톱 사이드바와 모바일 서랍이 함께 떠 있을 수 있어 id 를 자리마다 새로 짓는다
  const listId = useId();
  // 접었을 때도 지금 보는 항목이 어디 있는지 잃지 않게 이름을 칠한다
  const marked = !open && isNavBranchActive(pathname, branch);

  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={listId}
        className={cn(
          'flex w-full items-center gap-2 rounded-full px-3 py-1.5 text-left text-sm transition-colors',
          marked ? 'bg-accent-soft font-bold text-ink' : 'font-medium text-gray-700 hover:bg-ink/5 hover:text-ink',
        )}
      >
        <span className="truncate">{branch.label}</span>
        <ChevronDown
          aria-hidden="true"
          className={cn('ml-auto h-3.5 w-3.5 shrink-0 text-gray-400 transition-transform', !open && '-rotate-90')}
        />
      </button>

      {open && (
        <ul id={listId} aria-label={branch.label} className="mt-0.5 ml-3 space-y-0.5 border-l border-gray-200 pl-2">
          {branch.children.map((item) => (
            <li key={item.href}>
              <NavLink item={item} active={isNavItemActive(pathname, item)} onNavigate={onNavigate} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

interface NavGroupProps {
  section: Extract<NavSection, { kind: 'group' }>;
  pathname: string;
  open: boolean;
  /** 그룹 안에 현재 경로가 있는지 (접었을 때 표시를 잃지 않기 위해) */
  active: boolean;
  onToggle: () => void;
  onNavigate?: () => void;
}

/** 접기/펼치기가 되는 상위 카테고리와 그 하위 항목들 */
export function NavGroup({ section, pathname, open, active, onToggle, onNavigate }: NavGroupProps) {
  const listId = useId();
  const [choice, setChoice] = useState<BranchChoice | null>(null);
  // 화면을 옮기면 손으로 편 것을 버린다 — 남겨 두면 [뒤로]로 돌아왔을 때 되살아난다
  if (choice && choice.at !== pathname) setChoice(null);
  const openBranchId = resolveOpenBranch(pathname, section.items, choice);

  return (
    <li className="pt-3 first:pt-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={listId}
        className={cn(
          'flex w-full items-baseline gap-2 rounded-full px-3 py-1 text-left transition-colors',
          !open && active ? 'bg-accent-soft' : 'hover:bg-ink/5',
        )}
      >
        <span aria-hidden="true" className="font-label text-[10px] font-extrabold tracking-[0.18em] text-ink">
          {section.labelEn}
        </span>
        <span className={cn('truncate font-display text-[13px] text-gray-500', !open && active && 'font-bold text-ink')}>
          {section.label}
        </span>
        <ChevronDown
          className={cn('ml-auto h-3.5 w-3.5 shrink-0 self-center text-gray-400 transition-transform', !open && '-rotate-90')}
        />
      </button>

      {open && (
        <ul id={listId} className="mt-1 space-y-0.5">
          {section.items.map((entry) => (isNavBranch(entry) ? (
            <NavBranchRow
              key={entry.id}
              branch={entry}
              pathname={pathname}
              open={entry.id === openBranchId}
              onToggle={() => setChoice({ id: entry.id === openBranchId ? null : entry.id, at: pathname })}
              onNavigate={onNavigate}
            />
          ) : (
            <li key={entry.href}>
              <NavLink item={entry} active={isNavItemActive(pathname, entry)} onNavigate={onNavigate} />
            </li>
          )))}
        </ul>
      )}
    </li>
  );
}
