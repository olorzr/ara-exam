import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { PaperSyncHoldLink } from '@/hooks/usePaperSyncHold';

// 수정 입구는 RPC 로 상태를 묻는다 — 여기서는 툴바 배치만 본다
vi.mock('@/hooks/usePaperEditStates', () => ({ usePaperEditStates: () => ({ states: new Map(), failed: false }) }));

import type { PaperDesign } from '@/lib/problem-paper/paper-look';
import type { ProblemPaper } from '@/types/problem-bank';
import PaperViewToolbar from './PaperViewToolbar';

/**
 * 보기 화면 툴바의 시험지 디자인 고르기 — 기본 / 수능형 / 내신형.
 * 만들 때가 아니라 보는 곳에서 고른다(2026-12-05 원장 결정 — "바꾸는 게 아니라 선택").
 */

/** OMR 카드 감시·고치기 상태 — 이 테스트는 디자인 단추만 본다 */
const EDIT_STATUS = {
  state: undefined, failed: false, checking: false, hold: null,
  current: () => null, unverified: () => false, snapshot: () => undefined, missing: () => false, check: async () => null, refresh: () => {}, mark: () => 0, settle: async () => false,
} satisfies PaperSyncHoldLink;

const PAPER = {
  id: 'paper-1', title: '소리의 길이', total_questions: 3, source_labels: [],
  settings: { columns: 2, showScore: false, showSource: true, omr: false },
} as unknown as ProblemPaper;

function renderToolbar(design?: { value: PaperDesign; onChange: (next: PaperDesign) => void }) {
  return render(
    <PaperViewToolbar
      paper={PAPER} itemCount={3} mode="paper" onModeChange={() => {}}
      printLayout="single" onPrintLayoutChange={() => {}}
      cover={null} onCoverClick={() => {}}
      printLabel="인쇄" printDisabled={false} onPrint={() => {}}
      design={design}
      omrLive={{ drift: null, recheck: async () => null, read: async () => ({ drift: null, fileUrl: null }), latestDrift: () => null, latestRead: () => null, settle: async () => false, mark: () => 0, checking: false }}
      revision={{ stale: false, check: async () => false }}
      editStatus={EDIT_STATUS}
    />,
  );
}

describe('PaperViewToolbar — 시험지 디자인', () => {
  it('단추 셋(기본 · 수능형 · 내신형)을 차례대로 그리고, 고른 쪽을 aria-pressed 로 알린다', () => {
    renderToolbar({ value: 'exam', onChange: () => {} });
    const group = screen.getByRole('group', { name: '시험지 디자인' });
    const buttons = within(group).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(['기본', '수능형', '내신형']);
    expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
  });

  it('누르면 그 디자인으로 바꾼다', () => {
    const onChange = vi.fn();
    renderToolbar({ value: 'classic', onChange });
    fireEvent.click(screen.getByRole('button', { name: '내신형' }));
    expect(onChange).toHaveBeenCalledWith('school');
    fireEvent.click(screen.getByRole('button', { name: '수능형' }));
    expect(onChange).toHaveBeenCalledWith('exam');
  });

  it('인쇄물에 안 찍히는 툴바 줄 안에 있다', () => {
    renderToolbar({ value: 'classic', onChange: () => {} });
    expect(screen.getByRole('group', { name: '시험지 디자인' }).closest('[data-no-print]')).not.toBeNull();
  });

  it('안 넘기면 단추를 그리지 않는다', () => {
    renderToolbar();
    expect(screen.queryByRole('group', { name: '시험지 디자인' })).toBeNull();
  });
});
