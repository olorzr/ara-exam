// '카드 PDF' 를 누른 뒤 확인을 기다리는 사이 화면을 떠나거나 다른 문제지·판으로 바뀌면 옛 문제지의 PDF 를 열지 않는다(코덱스 75R)
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const toastError = vi.fn();
vi.mock('sonner', () => ({ toast: { error: (m: string) => toastError(m) } }));
const opened: (string | null)[] = [];
let done: Promise<void> = Promise.resolve();
vi.mock('@/lib/problem-bank/open-signed', () => ({
  openSignedInNewTab: (_key: string, sign: () => Promise<string | null>, finalize?: (u: string) => string | null) => {
    const run = (async () => {
      const url = await sign();
      const target = url && finalize ? finalize(url) : url;
      opened.push(target);
      return target ? 'opened' : 'failed';
    })();
    done = run.then(() => {});
    return run;
  },
}));

const { default: PaperOmrCardLink } = await import('./PaperOmrCardLink');
const { PAPER_EDIT_FROZEN_MESSAGE, PAPER_SYNC_PENDING_PRINT_MESSAGE } = await import('@/lib/problem-paper/paper-edit');

const CARD = { id: '00000000-0000-4000-8000-000000000030', name: '객관식 30', perSheet: 30 };
const URL = 'https://x.supabase.co/storage/v1/object/public/omr/c30.pdf';
const LIVE = {
  drift: null, recheck: async () => null, latestDrift: () => null, latestRead: () => null, settle: async () => false, mark: () => 0, checking: false,
  read: async () => ({ drift: null, fileUrl: URL, ownHadFileUrl: true as const }),
};
const REVISION = { stale: false, check: async () => false };

/** 마지막 상태 물음을 손으로 끝내는 반영 대기 묶음 — 두 번째 물음(마지막 물음)에서 멈춘다 */
function slowHold() {
  let calls = 0;
  let finish: () => void = () => {};
  const hold = {
    hold: null, current: () => null, settle: async () => false, mark: () => 0,
    check: () => {
      calls += 1;
      if (calls === 1) return Promise.resolve(null);
      return new Promise<null>((r) => { finish = () => r(null); });
    },
  };
  return { hold, finish: () => finish(), calls: () => calls };
}

describe('PaperOmrCardLink — 누를 때의 범위(코덱스 75R)', () => {
  beforeEach(() => { toastError.mockReset(); opened.length = 0; });

  it('마지막 물음을 기다리는 사이 화면을 떠나면 탭을 닫고 알리지 않는다', async () => {
    const s = slowHold();
    const view = render(<PaperOmrCardLink card={CARD} live={LIVE} revision={REVISION} hold={s.hold} paperId="A" viewedRevision="r1" />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(s.calls()).toBe(2));
    view.unmount();
    s.finish();
    await done;
    expect(opened).toEqual([null]);
    expect(toastError).not.toHaveBeenCalled();
  });

  it('그 사이 다른 문제지로 바뀌면(같은 자리에 다시 그림) 옛 문제지의 PDF 를 열지 않는다', async () => {
    const s = slowHold();
    const view = render(<PaperOmrCardLink card={CARD} live={LIVE} revision={REVISION} hold={s.hold} paperId="A" viewedRevision="r1" />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(s.calls()).toBe(2));
    view.rerender(<PaperOmrCardLink card={CARD} live={LIVE} revision={REVISION} hold={s.hold} paperId="B" viewedRevision="r9" />);
    s.finish();
    await done;
    expect(opened).toEqual([null]);
  });

  it('범위가 그대로면 연다(대조)', async () => {
    const s = slowHold();
    render(<PaperOmrCardLink card={CARD} live={LIVE} revision={REVISION} hold={s.hold} paperId="A" viewedRevision="r1" />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(s.calls()).toBe(2));
    s.finish();
    await done;
    expect(opened).toEqual([URL]);
  });

  it('채점 전 반영 대기인데 카드가 없어졌으면 카드 문제를, 채점됐으면 원장님 안내를 보인다(코덱스 98R)', () => {
    const gone = { ...LIVE, drift: { kind: 'missing' as const } };
    const base = { current: () => null, settle: async () => false, mark: () => 0, check: async () => null };
    const { unmount } = render(<PaperOmrCardLink card={CARD} live={gone} revision={REVISION} hold={{ ...base, hold: 'pending' }} />);
    expect(screen.getByRole('alert').textContent).toContain("'객관식 30' 카드가 관리자센터에서 없어졌어요");
    expect(screen.getByRole('alert').textContent).not.toContain(PAPER_SYNC_PENDING_PRINT_MESSAGE);
    unmount();
    render(<PaperOmrCardLink card={CARD} live={gone} revision={REVISION} hold={{ ...base, hold: 'frozen' }} />);
    expect(screen.getByRole('alert').textContent).toBe(PAPER_EDIT_FROZEN_MESSAGE);
  });
});
