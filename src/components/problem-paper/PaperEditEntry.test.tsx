import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { PaperEditState } from '@/lib/problem-paper/paper-edit';

let states = new Map<string, PaperEditState>();
let failed = false;

const { default: PaperEditEntry } = await import('./PaperEditEntry');

beforeEach(() => { failed = false; });

describe('PaperEditEntry', () => {
  it('고칠 수 있으면 문제 은행 쪽 수정 주소, 책에 담겼으면(원장) 책 쪽 주소', () => {
    states = new Map([['p1', { reason: null, inBook: false, pending: false, frozen: false, workbook: false }]]);
    const { unmount } = render(<PaperEditEntry paperId="p1" state={states.get('p1')} failed={failed} omr={false} />);
    expect(screen.getByRole('link', { name: /수정/ }).getAttribute('href')).toBe('/problems/papers/p1/edit');
    unmount();
    states = new Map([['p1', { reason: null, inBook: true, pending: false, frozen: false, workbook: false }]]);
    render(<PaperEditEntry paperId="p1" state={states.get('p1')} failed={failed} omr={false} />);
    expect(screen.getByRole('link', { name: /수정/ }).getAttribute('href')).toBe('/books/papers/p1/edit');
  });

  it('작성자가 아니면 아무것도 없고, 그 밖의 까닭은 잠긴 표시로', () => {
    states = new Map([['p1', { reason: 'not_owner', inBook: false, pending: false, frozen: false, workbook: false }]]);
    const { container, unmount } = render(<PaperEditEntry paperId="p1" state={states.get('p1')} failed={failed} omr={false} />);
    expect(container.textContent).toBe('');
    unmount();
    states = new Map([['p1', { reason: 'graded', inBook: false, pending: false, frozen: false, workbook: false }]]);
    render(<PaperEditEntry paperId="p1" state={states.get('p1')} failed={failed} omr={false} />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('채점이 시작돼 수정 잠김')).toBeTruthy();
  });

  it('성적 반영 대기면 누구에게나 경고한다', () => {
    states = new Map([['p1', { reason: 'not_owner', inBook: false, pending: true, frozen: false, workbook: false }]]);
    render(<PaperEditEntry paperId="p1" state={states.get('p1')} failed={failed} omr />);
    expect(screen.getByRole('alert').textContent).toMatch(/아직 반영되지 않았어요/);
  });

  it('반영 대기가 남은 채 채점됐으면 다시 보내라고 하지 않고 원장님께 알리라고 한다(코덱스 23R)', () => {
    states = new Map([['p1', { reason: 'not_owner', inBook: false, pending: true, frozen: true, workbook: false }]]);
    render(<PaperEditEntry paperId="p1" state={states.get('p1')} failed={failed} omr />);
    const alert = screen.getByRole('alert').textContent ?? '';
    expect(alert).toMatch(/원장님께 알려 주세요/);
    expect(alert).not.toMatch(/다시 보내 주세요/);
  });

  it('채점 전 반영 대기인데 카드가 없어졌으면 다시 보내라 대신 카드를 다시 고르라고 한다 — 채점 뒤는 원장님 안내(코덱스 99R)', () => {
    const pending = { reason: null, inBook: false, pending: true, frozen: false, workbook: false };
    const missing = { drift: { kind: 'missing' as const }, name: '객관식 60' };
    const { rerender } = render(<PaperEditEntry paperId="p1" state={pending} failed={false} omr cardDrift={missing} />);
    const alert = screen.getByRole('alert').textContent ?? '';
    expect(alert).toMatch(/'객관식 60' 카드가 관리자센터에서 없어졌어요/);
    expect(alert).not.toMatch(/다시 보내 주세요/);
    rerender(<PaperEditEntry paperId="p1" state={{ ...pending, frozen: true }} failed={false} omr cardDrift={missing} />);
    expect(screen.getByRole('alert').textContent).toMatch(/원장님께 알려 주세요/);
    rerender(<PaperEditEntry paperId="p1" state={pending} failed={false} omr cardDrift={{ drift: null, name: '객관식 60' }} />);
    expect(screen.getByRole('alert').textContent).toMatch(/다시 보내 주세요/);
  });

  it('스스로 묻지 않고 받은 상태를 그린다 — 반영되면 경고가 사라진다(코덱스 26R)', () => {
    const pending = { reason: null, inBook: false, pending: true, frozen: false, workbook: false };
    const { rerender } = render(<PaperEditEntry paperId="p1" state={pending} failed={false} omr />);
    expect(screen.getByRole('alert')).toBeTruthy();
    rerender(<PaperEditEntry paperId="p1" state={{ ...pending, pending: false }} failed={false} omr />);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('상태를 못 읽었으면 OMR 문제지에만 \'확인하지 못했어요\' 를 띄운다', () => {
    states = new Map();
    failed = true;
    const { container, unmount } = render(<PaperEditEntry paperId="p1" state={states.get('p1')} failed={failed} omr={false} />);
    expect(container.textContent).toBe('');
    unmount();
    render(<PaperEditEntry paperId="p1" state={states.get('p1')} failed={failed} omr />);
    expect(screen.getByRole('status').textContent).toMatch(/확인하지 못했어요/);
  });

  it('평가문제집 문항이 든 문제지는 책 쪽 고치기 화면으로 연다', () => {
    states = new Map([['p1', { reason: null, inBook: false, pending: false, frozen: false, workbook: true }]]);
    render(<PaperEditEntry paperId="p1" state={states.get('p1')} failed={failed} omr={false} />);
    expect(screen.getByRole('link', { name: /수정/ }).getAttribute('href')).toBe('/books/papers/p1/edit');
  });
});

