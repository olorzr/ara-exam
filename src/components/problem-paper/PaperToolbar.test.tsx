import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import PaperToolbar from './PaperToolbar';
import { DEFAULT_PAPER_SETTINGS } from '@/lib/problem-paper/settings';
import type { PaperSettings } from '@/types/problem-bank';

/**
 * 이 테스트가 고정하는 것: 체크박스는 '숨기기' 인데 저장 키는 `showSource`(표시) 라
 * **뜻이 뒤집혀 있다**. 한쪽만 고치면 체크를 켤수록 출처가 찍히는 조용한 반대 동작이 된다.
 */
function renderToolbar(settings: Partial<PaperSettings> = {}, onSettings = vi.fn()) {
  render(
    <PaperToolbar
      title="테스트 문제지"
      settings={{ ...DEFAULT_PAPER_SETTINGS, ...settings }}
      count={3}
      saving={false}
      longestPassageChars={100}
      onTitle={() => {}}
      onSettings={onSettings}
      onShuffle={() => {}}
      onClear={() => {}}
      onSave={() => {}}
    />,
  );
  return { onSettings, checkbox: screen.getByLabelText('출처 숨기기') as HTMLInputElement };
}

describe('PaperToolbar 출처 체크박스', () => {
  it('기본값에서는 출처가 찍히므로 숨기기가 꺼져 있다', () => {
    const { checkbox } = renderToolbar();

    expect(checkbox.checked).toBe(false);
  });

  it('숨기기를 켜면 showSource 를 false 로 보낸다', () => {
    const { checkbox, onSettings } = renderToolbar();

    fireEvent.click(checkbox);

    expect(onSettings).toHaveBeenCalledWith({ showSource: false });
  });

  it('출처를 끈 문제지에서는 체크돼 있고, 풀면 다시 표시로 보낸다', () => {
    const { checkbox, onSettings } = renderToolbar({ showSource: false });
    expect(checkbox.checked).toBe(true);

    fireEvent.click(checkbox);

    expect(onSettings).toHaveBeenCalledWith({ showSource: true });
  });
});

describe('PaperToolbar OMR 채점', () => {
  it('기본은 꺼져 있고, 켜면 omr:true 를 보낸다', () => {
    const { onSettings } = renderToolbar();
    const omr = screen.getByLabelText('OMR 채점') as HTMLInputElement;
    expect(omr.checked).toBe(false);

    fireEvent.click(omr);

    expect(onSettings).toHaveBeenCalledWith({ omr: true });
  });

  it('안내를 받으면 그대로 보여 준다', () => {
    render(
      <PaperToolbar
        title="t" settings={{ ...DEFAULT_PAPER_SETTINGS, omr: true }} count={1} saving={false}
        longestPassageChars={0} omrNotice={{ tone: 'block', text: 'OMR 로 채점할 수 없어요 — 3번 정답 미입력.' }}
        onTitle={() => {}} onSettings={() => {}} onShuffle={() => {}} onClear={() => {}} onSave={() => {}}
      />,
    );
    expect(screen.getByRole('status').textContent).toContain('3번 정답 미입력');
  });

  it('OMR 카드 고르기 자리는 OMR 을 켰을 때만 그린다', () => {
    const props = {
      title: 't', count: 1, saving: false, longestPassageChars: 0, omrSlot: <p>카드 고르기 자리</p>,
      onTitle: () => {}, onSettings: () => {}, onShuffle: () => {}, onClear: () => {}, onSave: () => {},
    };
    const { rerender } = render(<PaperToolbar {...props} settings={{ ...DEFAULT_PAPER_SETTINGS, omr: false }} />);
    expect(screen.queryByText('카드 고르기 자리')).toBeNull();
    rerender(<PaperToolbar {...props} settings={{ ...DEFAULT_PAPER_SETTINGS, omr: true }} />);
    expect(screen.getByText('카드 고르기 자리')).toBeTruthy();
  });

  it('저장이 잠긴 까닭을 단추 설명으로 알린다', () => {
    render(
      <PaperToolbar
        title="t" settings={{ ...DEFAULT_PAPER_SETTINGS, omr: true }} count={1} saving={false}
        longestPassageChars={0} saveBlocked saveBlockedReason="OMR 카드 목록을 읽는 중이에요"
        onTitle={() => {}} onSettings={() => {}} onShuffle={() => {}} onClear={() => {}} onSave={() => {}}
      />,
    );
    const save = screen.getByRole('button', { name: /문제지 만들기/ }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(save.title).toBe('OMR 카드 목록을 읽는 중이에요');
  });
});

describe('PaperToolbar 고치기 화면', () => {
  function renderEdit(dirty: boolean, onReset = vi.fn(), onSave = vi.fn()) {
    render(
      <PaperToolbar
        title="문제지" settings={{ ...DEFAULT_PAPER_SETTINGS, omr: true }} count={3} saving={false}
        longestPassageChars={100} edit={{ dirty, onReset }}
        onTitle={() => {}} onSettings={() => {}} onShuffle={() => {}} onClear={() => {}} onSave={onSave}
      />,
    );
    return { onReset, onSave };
  }

  it('OMR 칸은 잠기고(만들 때만), 저장 단추는 \'수정 저장\' 이며 고친 것이 없으면 잠긴다', () => {
    renderEdit(false);
    expect((screen.getByLabelText('OMR 채점') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: /수정 저장/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: /비우기/ })).toBeNull();
  });

  it('\'처음 상태로\' 는 확인한 뒤에만 되돌린다', () => {
    const confirm = vi.spyOn(window, 'confirm');
    const { onReset } = renderEdit(true);
    confirm.mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: /처음 상태로/ }));
    expect(onReset).not.toHaveBeenCalled();
    confirm.mockReturnValueOnce(true);
    fireEvent.click(screen.getByRole('button', { name: /처음 상태로/ }));
    expect(onReset).toHaveBeenCalledTimes(1);
    expect((screen.getByRole('button', { name: /수정 저장/ }) as HTMLButtonElement).disabled).toBe(false);
    confirm.mockRestore();
  });
});

describe('PaperToolbar 담는 중', () => {
  it('문항을 담는 중이면 저장 단추를 잠근다(끝나기 전 저장하면 그 담기가 사라진다)', () => {
    render(
      <PaperToolbar
        title="문제지" settings={DEFAULT_PAPER_SETTINGS} count={3} saving={false} longestPassageChars={0} saveBlocked
        onTitle={() => {}} onSettings={() => {}} onShuffle={() => {}} onClear={() => {}} onSave={() => {}}
      />,
    );
    expect((screen.getByRole('button', { name: /문제지 만들기/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});


describe('PaperToolbar 출처 숨기기 안내', () => {
  it('숨겨도 교사용에는 보인다는 안내가 체크박스 설명으로 이어진다', () => {
    const { checkbox } = renderToolbar({ showSource: false });

    const hint = document.getElementById(checkbox.getAttribute('aria-describedby') ?? '');
    expect(hint?.textContent).toBe('(교사용에는 늘 보여요)');
  });
});
