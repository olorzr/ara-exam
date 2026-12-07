import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { PaperSyncHoldLink } from '@/hooks/usePaperSyncHold';

// 수정 입구의 상태는 보기 화면이 넘긴다 — 여기서는 툴바 배치만 본다(PaperEditEntry.test 가 입구를 본다).
// 묶음 모양이 바뀌면 여기서 바로 걸리게 `satisfies` 로 묶는다(코덱스 62R)
const EDIT_STATUS = {
  state: undefined, failed: false, checking: false, hold: null,
  current: () => null, unverified: () => false, snapshot: () => undefined, missing: () => false, check: async () => null, refresh: () => {}, mark: () => 0, settle: async () => false,
} satisfies PaperSyncHoldLink;

// 성적 등록 단추는 끝난 방식(기한 안 · 기한 넘김)만 흉내 낸다 — 단추 자체는 PaperGradeSyncButton.test 가 본다
vi.mock('./PaperGradeSyncButton', () => ({
  default: ({ onSynced }: { onSynced?: (settled: boolean) => void }) => (
    <>
      <button type="button" onClick={() => onSynced?.(true)}>기한 안에 끝남</button>
      <button type="button" onClick={() => onSynced?.(false)}>기한 넘김</button>
    </>
  ),
}));

import PaperViewToolbar from './PaperViewToolbar';
import { DEFAULT_SIMPLE_COVER, type PaperCover } from '@/lib/problem-paper/cover';
import type { ProblemPaper } from '@/types/problem-bank';

const PAPER = {
  id: 'paper-1', title: '서시 문제지', total_questions: 3, source_labels: [],
  settings: { columns: 2, showScore: false, showSource: true, omr: false },
} as unknown as ProblemPaper;

function renderToolbar(
  trimWorks?: { checked: boolean; onChange: (on: boolean) => void },
  cover: PaperCover | null = null,
  extra: { paper?: ProblemPaper; editStatus?: PaperSyncHoldLink; onGradeSynced?: () => void } = {},
) {
  return render(
    <PaperViewToolbar
      paper={extra.paper ?? PAPER} onGradeSynced={extra.onGradeSynced} itemCount={3} mode="paper" onModeChange={() => {}}
      printLayout="single" onPrintLayoutChange={() => {}}
      cover={cover} onCoverClick={() => {}}
      printLabel="인쇄" printDisabled={false} onPrint={() => {}}
      trimWorks={trimWorks}
      omrLive={{ drift: null, recheck: async () => null, read: async () => ({ drift: null, fileUrl: null }), latestDrift: () => null, latestRead: () => null, settle: async () => false, mark: () => 0, checking: false }}
      revision={{ stale: false, check: async () => false }}
      editStatus={extra.editStatus ?? EDIT_STATUS}
    />,
  );
}

describe('PaperViewToolbar — 묻는 작품만 인쇄', () => {
  it('뺄 수 있는 지문이 없으면(옛 문제지 포함) 칸을 그리지 않는다', () => {
    renderToolbar();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('켜진 상태를 보이고, 누르면 끈다', () => {
    const onChange = vi.fn();
    renderToolbar({ checked: true, onChange });
    const box = screen.getByRole('checkbox', { name: '복합 지문은 묻는 작품만' }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    expect(onChange).toHaveBeenCalledWith(false);
  });
});

describe('PaperViewToolbar — 표지 단추', () => {
  it('표지 종류와 디자인 이름을 보인다', () => {
    const { unmount } = renderToolbar(undefined, null);
    expect(screen.getByRole('button', { name: '표지' })).toBeTruthy();
    unmount();
    renderToolbar(undefined, { ...DEFAULT_SIMPLE_COVER, layout: 'spines' });
    expect(screen.getByRole('button', { name: '표지 · 책등' })).toBeTruthy();
  });

  it('예전 모양(간단)과 그림 표지는 예전 문구 그대로', () => {
    const { unmount } = renderToolbar(undefined, DEFAULT_SIMPLE_COVER);
    expect(screen.getByRole('button', { name: '표지 · 간단' })).toBeTruthy();
    unmount();
    renderToolbar(undefined, { ...DEFAULT_SIMPLE_COVER, kind: 'image', imagePath: 'x' });
    expect(screen.getByRole('button', { name: '표지 · 그림' })).toBeTruthy();
  });

  it('뒷표지가 있으면 꼬리를 단다', () => {
    renderToolbar(undefined, { ...DEFAULT_SIMPLE_COVER, layout: 'zine', backKind: 'design' });
    expect(screen.getByRole('button', { name: '표지 · 라인드로잉 · 뒷표지' })).toBeTruthy();
  });
});

describe('PaperViewToolbar — 오류 신고는 오른쪽 아래에 떠 있다 (2026-11-22)', () => {
  it('신고 단추는 하나이고, 화면에 고정돼 있고, 인쇄물에 안 찍힌다', () => {
    renderToolbar();
    const buttons = screen.getAllByRole('button', { name: '오류 신고' });
    expect(buttons).toHaveLength(1);
    expect(buttons[0].className).toContain('fixed');
    expect(buttons[0].className).toContain('right-4');
    expect(buttons[0].hasAttribute('data-no-print')).toBe(true);
  });

  it('띄어쓰기 없는 긴 제목도 꺾여 페이지를 넓히지 않는다(코덱스 15R)', () => {
    renderToolbar();
    expect(screen.getByText('서시 문제지').className).toContain('[overflow-wrap:anywhere]');
  });
});

describe('PaperViewToolbar — 다시 보낸 뒤 상태 다시 묻기(코덱스 79R)', () => {
  const OMR_PAPER = { ...PAPER, settings: { ...PAPER.settings, omr: true } } as unknown as ProblemPaper;

  it('기한 안에 끝났으면 끝남 신호가 묻는다 — 툴바는 또 묻지 않는다', () => {
    const refresh = vi.fn();
    const onGradeSynced = vi.fn();
    renderToolbar(undefined, null, { paper: OMR_PAPER, editStatus: { ...EDIT_STATUS, refresh }, onGradeSynced });
    fireEvent.click(screen.getByRole('button', { name: '기한 안에 끝남' }));
    expect(refresh).not.toHaveBeenCalled();
    expect(onGradeSynced).toHaveBeenCalledTimes(1);
  });

  it('기한을 넘겼으면 신호가 아직 없어 툴바가 직접 묻는다', () => {
    const refresh = vi.fn();
    renderToolbar(undefined, null, { paper: OMR_PAPER, editStatus: { ...EDIT_STATUS, refresh } });
    fireEvent.click(screen.getByRole('button', { name: '기한 넘김' }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
